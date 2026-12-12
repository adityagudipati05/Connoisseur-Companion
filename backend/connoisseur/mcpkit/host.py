"""M4L3 — the MCP *host*: discovers tools from the server at runtime and runs the ReAct agent loop.

The Gradio `chat_with_agent` is now an async generator of structured events that the FastAPI layer streams (SSE) to the
React UI, so the UI can render tool calls / results live instead of a single "Thinking..." placeholder.
"""
from __future__ import annotations

import asyncio
import json
import time
from typing import Any, AsyncIterator, Callable, Optional

from fastmcp import Client

from ..config import Settings
from ..llm import LLMNotConfigured, LLMProvider, safe_json_text
from .client import build_client

SYSTEM_PROMPT = """You are Connoisseur Companion, an AI guide to California's restaurant scene.
You have access to a database of California restaurants and can help users discover great dining experiences.

You have the following tools available:
- Use `get_restaurant_info` to look up specific restaurants by name and retrieve details such as cuisine, location, price range, and rating.
- Use `recommend_by_vibe` to find restaurants matching a mood or atmosphere (e.g., romantic, moody, lively, zen, casual).
- Use `get_review` to retrieve detailed reviews of restaurants, including what diners loved or disliked.
- Use `save_favorite` / `list_favorites` to remember the user's favourite restaurants (saving requires the user's approval).
- Use `semantic_search` for fuzzy, natural-language requests (e.g. "cozy noodles with warm atmosphere"); it fuses text and food-image similarity.

Always use the appropriate tool to answer user questions accurately. When recommending restaurants, be enthusiastic, descriptive, and helpful. If the user asks follow-up questions, use tools to gather additional details before responding."""

MAX_RESULT_CHARS = 20_000
APPROVAL_TOOLS = {"save_favorite"}          # tools that WRITE data -> human-in-the-loop
APPROVAL_TIMEOUT_S = 120

MODES = {
    "react": {"label": "ReAct", "description": "Single agent: reason, call tools, observe, repeat until it can answer."},
    "plan_execute": {"label": "Plan & Execute",
                     "description": "A planner drafts a step list, an executor runs each step with tools, then a synthesiser answers."},
    "multi_agent": {"label": "Multi-agent crew",
                    "description": "Researcher (tools) -> Critic (reviews findings) -> Writer (final answer), supervised hand-offs."},
}

PLANNER_SYSTEM = ("You are a planning agent for a restaurant-discovery assistant. Break the user's request into 1-4 short, "
                  "concrete steps that can each be done with the available tools. Return ONLY JSON: {\"steps\": [\"...\"]}.")
SYNTH_SYSTEM = ("You write the final answer for the user from the findings gathered by other agents. Be accurate, concise and "
                "enthusiastic; use only facts present in the findings. Use markdown.")
CRITIC_SYSTEM = ("You are a critic agent. Review the researcher's findings against the user's request: point out missing "
                  "information, contradictions or unsupported claims in <=5 short bullets. If fine, say what to emphasise.")
WRITER_SYSTEM = SYNTH_SYSTEM


class McpHost:
    def __init__(self, settings: Settings, provider_factory: Callable[[], LLMProvider], transport=None,
                 keep_alive: bool = True):
        self.settings = settings
        self.provider_factory = provider_factory
        self._client: Optional[Client] = None
        self._transport = transport
        self._keep_alive = keep_alive
        self._lock = asyncio.Lock()
        self._approvals: dict[str, asyncio.Future] = {}

    # ---- lifecycle
    @property
    def connected(self) -> bool:
        return self._client is not None and self._client.is_connected()

    async def start(self) -> None:
        async with self._lock:
            if self.connected:
                return
            self._client = build_client(self.settings, self.provider_factory, self._transport, self._keep_alive)
            await self._client.__aenter__()

    async def stop(self) -> None:
        async with self._lock:
            if self._client is not None:
                try:
                    await self._client.__aexit__(None, None, None)
                finally:
                    self._client = None

    async def _c(self) -> Client:
        if not self.connected:
            await self.start()
        assert self._client is not None
        return self._client

    # ---- discovery (M4L2 verify_connection)
    async def list_tools(self) -> list[dict]:
        tools = await (await self._c()).list_tools()
        return [{"name": t.name, "description": t.description or "", "input_schema": t.inputSchema} for t in tools]

    async def list_resources(self) -> list[dict]:
        res = await (await self._c()).list_resources()
        return [{"uri": str(r.uri), "name": r.name, "description": r.description or ""} for r in res]

    async def read_resource(self, uri: str) -> str:
        parts = await (await self._c()).read_resource(uri)
        return "\n".join(getattr(p, "text", "") or "" for p in parts)

    def roots(self) -> list[dict]:
        return [{"name": self.settings.data_dir.name, "uri": f"file://{self.settings.data_dir}"}]

    async def call_tool(self, name: str, args: dict) -> tuple[Any, str, bool]:
        """-> (parsed_json_or_text, raw_text, is_error)"""
        res = await (await self._c()).call_tool(name, args or {}, raise_on_error=False)
        raw = " ".join(getattr(c, "text", str(c)) for c in res.content) if res.content else "(no result)"
        try:
            parsed: Any = json.loads(raw)
        except (json.JSONDecodeError, TypeError):
            parsed = raw
        return parsed, raw, bool(res.is_error)

    # ---- approvals (human-in-the-loop)
    def resolve_approval(self, call_id: str, approved: bool) -> bool:
        fut = self._approvals.get(call_id)
        if fut is None or fut.done():
            return False
        fut.set_result(approved)
        return True

    async def _await_approval(self, call_id: str) -> bool:
        fut = asyncio.get_running_loop().create_future()
        self._approvals[call_id] = fut
        try:
            return await asyncio.wait_for(fut, APPROVAL_TIMEOUT_S)
        except asyncio.TimeoutError:
            return False
        finally:
            self._approvals.pop(call_id, None)

    # ---- shared tool-use loop (one "agent")
    async def _tool_loop(self, provider, messages, oa_tools, system, max_steps, agent, approval) -> AsyncIterator[dict]:
        """Yields UI events tagged with `agent`; ends with an internal {"type": "_done", "content", "truncated"}."""
        for step in range(1, max_steps + 1):
            yield {"type": "status", "message": "Thinking", "step": step, "agent": agent}
            turn = await asyncio.to_thread(provider.chat_with_tools, messages, oa_tools, system=system)
            messages.append(turn.as_message())
            if not turn.tool_calls:
                yield {"type": "_done", "content": turn.content, "truncated": False, "steps": step}
                return
            for call in turn.tool_calls:
                needs = call.name in APPROVAL_TOOLS
                yield {"type": "tool_call", "id": call.id, "name": call.name, "args": call.args, "agent": agent,
                       "requires_approval": needs}
                t0 = time.perf_counter()
                if needs and approval != "allow":
                    ok = False
                    if approval == "ask":
                        yield {"type": "approval_request", "id": call.id, "tool": call.name, "args": call.args,
                               "agent": agent, "timeout_s": APPROVAL_TIMEOUT_S}
                        ok = await self._await_approval(call.id)
                    if not ok:
                        raw = json.dumps({"status": "denied", "message": "The user did not approve this action."})
                        messages.append({"role": "tool", "tool_call_id": call.id, "content": raw})
                        yield {"type": "tool_result", "id": call.id, "name": call.name, "ok": False, "agent": agent,
                               "duration_ms": 0, "preview": raw, "result": json.loads(raw), "truncated": False,
                               "denied": True}
                        continue
                try:
                    parsed, raw, is_err = await self.call_tool(call.name, call.args)
                except Exception as e:  # noqa: BLE001
                    parsed, raw, is_err = {"error": str(e)}, json.dumps({"error": str(e)}), True
                messages.append({"role": "tool", "tool_call_id": call.id, "content": raw})
                big = len(raw) > MAX_RESULT_CHARS
                yield {"type": "tool_result", "id": call.id, "name": call.name, "ok": not is_err, "agent": agent,
                       "duration_ms": int((time.perf_counter() - t0) * 1000), "preview": raw[:400],
                       "result": None if big else parsed, "truncated": big}
        yield {"type": "_done", "content": "", "truncated": True, "steps": max_steps}

    @staticmethod
    def _context(history: Optional[list[dict]]) -> str:
        turns = [f"{m['role']}: {m['content']}" for m in (history or [])[-6:] if m.get("content")]
        return ("Conversation so far:\n" + "\n".join(turns) + "\n\n") if turns else ""

    async def _llm(self, provider, system: str, prompt: str, max_tokens: int = 700) -> str:
        return await asyncio.to_thread(provider.chat, system, prompt, max_tokens=max_tokens, temperature=0.2)

    # ---- orchestrator
    async def chat(self, message: str, history: Optional[list[dict]] = None, max_steps: int = 10,
                   mode: str = "react", approval: str = "ask") -> AsyncIterator[dict]:
        """mode: react | plan_execute | multi_agent.  approval: ask (stream, wait for UI) | deny | allow."""
        try:
            yield {"type": "status", "message": "Discovering tools"}
            tools = await self.list_tools()
            oa_tools = [{"type": "function", "function": {"name": t["name"], "description": t["description"],
                                                          "parameters": t["input_schema"]}} for t in tools]
            provider = self.provider_factory()
            ctx = self._context(history)
            yield {"type": "mode", "mode": mode, **MODES.get(mode, {})}

            if mode == "react":
                messages = [{"role": m["role"], "content": m["content"]} for m in (history or [])
                            if m.get("role") in ("user", "assistant") and m.get("content")]
                messages.append({"role": "user", "content": message})
                async for ev in self._tool_loop(provider, messages, oa_tools, SYSTEM_PROMPT, max_steps, "assistant", approval):
                    if ev["type"] != "_done":
                        yield ev
                        continue
                    content = ev["content"] or ("I wasn't able to complete that request. Please try again."
                                                if ev["truncated"] else "")
                    yield {"type": "final", "content": content, "steps": ev["steps"], "provider": provider.name,
                           "truncated": ev["truncated"], "mode": mode}
                return

            if mode == "plan_execute":
                yield {"type": "agent_start", "agent": "planner", "role": "Drafts a step-by-step plan"}
                tool_list = "\n".join(f"- {t['name']}: {t['description'][:90]}" for t in tools)
                raw = await self._llm(provider, PLANNER_SYSTEM, f"{ctx}Request: {message}\n\nTools:\n{tool_list}", 500)
                try:
                    steps = [str(x) for x in json.loads(safe_json_text(raw)).get("steps", [])][:4]
                except Exception:  # noqa: BLE001
                    steps = []
                steps = steps or [message]
                yield {"type": "plan", "steps": steps}
                yield {"type": "agent_done", "agent": "planner", "output": "\n".join(f"{i}. {s}" for i, s in enumerate(steps, 1))}
                findings: list[str] = []
                for i, step in enumerate(steps, 1):
                    yield {"type": "step_start", "index": i, "total": len(steps), "step": step}
                    prior = "\n".join(findings) or "(none yet)"
                    msgs = [{"role": "user", "content": f"{ctx}Overall request: {message}\nCurrent step ({i}/{len(steps)}): {step}\n"
                                                      f"Findings so far:\n{prior}\nUse tools if needed, then report this step's result briefly."}]
                    out = ""
                    async for ev in self._tool_loop(provider, msgs, oa_tools, SYSTEM_PROMPT, 4, f"executor-{i}", approval):
                        if ev["type"] == "_done":
                            out = ev["content"]
                        else:
                            yield ev
                    findings.append(f"Step {i} ({step}): {out}")
                    yield {"type": "step_done", "index": i, "summary": out[:600]}
                yield {"type": "agent_start", "agent": "synthesiser", "role": "Writes the final answer"}
                final = await self._llm(provider, SYNTH_SYSTEM, f"{ctx}Request: {message}\n\nFindings:\n" + "\n".join(findings), 900)
                yield {"type": "agent_done", "agent": "synthesiser", "output": final[:300]}
                yield {"type": "final", "content": final, "steps": len(steps), "provider": provider.name, "mode": mode}
                return

            # multi_agent: researcher -> critic -> writer
            yield {"type": "agent_start", "agent": "researcher", "role": "Gathers facts with tools"}
            msgs = [{"role": "user", "content": f"{ctx}Overall request: {message}\nResearch this thoroughly with the tools, then "
                                              "report the key facts (names, ratings, prices, vibes, reviews)."}]
            findings = ""
            async for ev in self._tool_loop(provider, msgs, oa_tools, SYSTEM_PROMPT, max_steps, "researcher", approval):
                if ev["type"] == "_done":
                    findings = ev["content"]
                else:
                    yield ev
            yield {"type": "agent_done", "agent": "researcher", "output": findings[:600]}
            yield {"type": "agent_start", "agent": "critic", "role": "Reviews the findings"}
            critique = await self._llm(provider, CRITIC_SYSTEM, f"Request: {message}\n\nFindings:\n{findings}", 400)
            yield {"type": "agent_done", "agent": "critic", "output": critique[:600]}
            yield {"type": "agent_start", "agent": "writer", "role": "Writes the final answer"}
            final = await self._llm(provider, WRITER_SYSTEM,
                                    f"{ctx}Request: {message}\n\nFindings:\n{findings}\n\nCritic notes:\n{critique}", 900)
            yield {"type": "agent_done", "agent": "writer", "output": final[:300]}
            yield {"type": "final", "content": final, "steps": 3, "provider": provider.name, "mode": mode}
        except LLMNotConfigured as e:
            yield {"type": "error", "code": "llm_not_configured", "message": str(e)}
        except Exception as e:  # noqa: BLE001
            yield {"type": "error", "code": "agent_error", "message": f"{type(e).__name__}: {e}"}
