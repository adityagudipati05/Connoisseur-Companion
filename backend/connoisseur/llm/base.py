"""Provider-neutral LLM interface.

The notebooks called `ModelInference(...).chat(...)` (watsonx) directly in every lab, plus Anthropic in the MCP-client
lab and LangChain's ChatWatsonx in the MCP-host lab. Everything now goes through `LLMProvider`.

Message format for `chat_with_tools` is OpenAI-style (what watsonx expects):
    {"role": "user"|"assistant"|"tool", "content": str,
     "tool_calls": [{"id", "type": "function", "function": {"name", "arguments": "<json str>"}}],   # assistant only
     "tool_call_id": str}                                                                            # tool only
"""
from __future__ import annotations

import json
import re
from abc import ABC, abstractmethod
from dataclasses import dataclass, field


class LLMNotConfigured(RuntimeError):
    """Raised when a provider is selected but credentials / SDK are missing."""


@dataclass
class ToolCall:
    id: str
    name: str
    args: dict


@dataclass
class AssistantTurn:
    content: str = ""
    tool_calls: list[ToolCall] = field(default_factory=list)

    def as_message(self) -> dict:
        msg: dict = {"role": "assistant", "content": self.content or ""}
        if self.tool_calls:
            msg["tool_calls"] = [
                {"id": c.id, "type": "function", "function": {"name": c.name, "arguments": json.dumps(c.args)}}
                for c in self.tool_calls
            ]
        return msg


class LLMProvider(ABC):
    name: str = "base"
    text_model: str = ""
    vision_model: str = ""

    @abstractmethod
    def chat(self, system: str, prompt: str, *, max_tokens: int = 800, temperature: float = 0.0) -> str: ...

    @abstractmethod
    def vision(self, system: str, prompt: str, image: bytes, media_type: str = "image/jpeg",
               *, max_tokens: int = 300) -> str: ...

    @abstractmethod
    def chat_with_tools(self, messages: list[dict], tools: list[dict], *, system: str | None = None,
                        max_tokens: int = 1024, temperature: float = 0.2) -> AssistantTurn: ...

    def describe(self) -> dict:
        return {"provider": self.name, "text_model": self.text_model, "vision_model": self.vision_model}


def safe_json_text(text: str) -> str:
    """Strip ``` fences / chatter and return the outermost {...} (ported from M1L3 `_safe_json_text`)."""
    text = (text or "").strip()
    if text.startswith("```"):
        text = re.sub(r"^```[a-zA-Z]*\n?", "", text)
        text = text.rstrip("`").strip()
    start, end = text.find("{"), text.rfind("}")
    if start != -1 and end > start:
        return text[start: end + 1]
    return text
