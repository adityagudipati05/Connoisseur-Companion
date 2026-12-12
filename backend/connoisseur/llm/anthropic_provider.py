"""Anthropic provider (the M4L2 client used Claude for MCP *sampling*; here it can also power extraction/captioning/agent)."""
from __future__ import annotations

import base64
import json
from typing import Any

from ..config import Settings
from .base import AssistantTurn, LLMNotConfigured, LLMProvider, ToolCall


class AnthropicProvider(LLMProvider):
    name = "anthropic"

    def __init__(self, settings: Settings):
        self.s = settings
        self.text_model = self.vision_model = settings.anthropic_model
        self._client = None

    def _c(self):
        if self._client is None:
            if not self.s.anthropic_api_key:
                raise LLMNotConfigured("ANTHROPIC_API_KEY is not set")
            try:
                import anthropic
            except ImportError as e:
                raise LLMNotConfigured("anthropic SDK not installed (pip install -r backend/requirements-llm.txt)") from e
            self._client = anthropic.Anthropic(api_key=self.s.anthropic_api_key)
        return self._client

    @staticmethod
    def _text(resp) -> str:
        return "".join(b.text for b in resp.content if getattr(b, "type", "") == "text")

    def chat(self, system, prompt, *, max_tokens=800, temperature=0.0):
        resp = self._c().messages.create(
            model=self.text_model, max_tokens=max_tokens, temperature=temperature, system=system,
            messages=[{"role": "user", "content": prompt}])
        return self._text(resp)

    def vision(self, system, prompt, image, media_type="image/jpeg", *, max_tokens=300):
        resp = self._c().messages.create(
            model=self.vision_model, max_tokens=max_tokens, system=system,
            messages=[{"role": "user", "content": [
                {"type": "image", "source": {"type": "base64", "media_type": media_type,
                                             "data": base64.b64encode(image).decode()}},
                {"type": "text", "text": prompt}]}])
        return self._text(resp)

    # -- OpenAI-style history -> Anthropic blocks
    @staticmethod
    def _convert(messages: list[dict]) -> list[dict]:
        out: list[dict] = []
        for m in messages:
            role = m["role"]
            if role == "assistant":
                blocks: list[dict] = []
                if m.get("content"):
                    blocks.append({"type": "text", "text": m["content"]})
                for tc in m.get("tool_calls") or []:
                    fn = tc["function"]
                    args = fn["arguments"]
                    blocks.append({"type": "tool_use", "id": tc["id"], "name": fn["name"],
                                   "input": json.loads(args) if isinstance(args, str) else args})
                out.append({"role": "assistant", "content": blocks or [{"type": "text", "text": "(no content)"}]})
            elif role == "tool":
                block = {"type": "tool_result", "tool_use_id": m["tool_call_id"], "content": m.get("content", "")}
                if out and out[-1]["role"] == "user" and isinstance(out[-1]["content"], list) \
                        and out[-1]["content"] and out[-1]["content"][0].get("type") == "tool_result":
                    out[-1]["content"].append(block)       # merge parallel tool results into one user turn
                else:
                    out.append({"role": "user", "content": [block]})
            else:
                out.append({"role": "user", "content": m.get("content", "")})
        return out

    def chat_with_tools(self, messages, tools, *, system=None, max_tokens=1024, temperature=0.2):
        a_tools = [{"name": t["function"]["name"], "description": t["function"].get("description", ""),
                    "input_schema": t["function"].get("parameters") or {"type": "object", "properties": {}}}
                   for t in tools]
        kwargs: dict[str, Any] = dict(model=self.text_model, max_tokens=max_tokens, temperature=temperature,
                                      messages=self._convert(messages), tools=a_tools)
        if system:
            kwargs["system"] = system
        resp = self._c().messages.create(**kwargs)
        calls = [ToolCall(id=b.id, name=b.name, args=dict(b.input)) for b in resp.content
                 if getattr(b, "type", "") == "tool_use"]
        return AssistantTurn(content=self._text(resp), tool_calls=calls)
