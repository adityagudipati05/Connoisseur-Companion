"""M4L2 — MCP client plumbing: stdio transport to our server, roots + sampling callbacks.

Unified on `fastmcp.Client` (M4L3 style); the M4L2 low-level `mcp.ClientSession` is no longer needed.
Sampling is routed through the configured LLMProvider (the lab hard-wired Anthropic).
"""
from __future__ import annotations

import asyncio
import os
import sys
from typing import Callable

from fastmcp import Client
from fastmcp.client.transports import StdioTransport

from ..config import BACKEND_DIR, Settings
from ..llm import LLMProvider


def server_transport(keep_alive: bool = True) -> StdioTransport:
    """Spawns `python -m connoisseur.mcpkit.server`. Env is passed explicitly because the MCP stdio client only
    forwards a tiny safe subset of the parent environment by default (DATA_DIR etc. would be lost)."""
    env = dict(os.environ)
    env["PYTHONPATH"] = str(BACKEND_DIR) + os.pathsep + env.get("PYTHONPATH", "")
    return StdioTransport(command=sys.executable, args=["-m", "connoisseur.mcpkit.server"], env=env,
                          cwd=str(BACKEND_DIR), keep_alive=keep_alive)


def make_sampling_handler(provider_factory: Callable[[], LLMProvider]):
    async def handler(messages, params, context):
        """Server asked the *client* to run an LLM completion (MCP sampling)."""
        prompt = "\n".join(getattr(getattr(m, "content", None), "text", "") or "" for m in messages)
        system = getattr(params, "systemPrompt", None) or "You are a helpful assistant."
        max_tokens = getattr(params, "maxTokens", None) or 200
        return await asyncio.to_thread(provider_factory().chat, system, prompt, max_tokens=max_tokens, temperature=0.2)
    return handler


def build_client(settings: Settings, provider_factory: Callable[[], LLMProvider], transport=None,
                 keep_alive: bool = True) -> Client:
    return Client(
        transport or server_transport(keep_alive),
        roots=[f"file://{settings.data_dir}"],          # M4L2: tell the server which directory it may touch
        sampling_handler=make_sampling_handler(provider_factory),
    )
