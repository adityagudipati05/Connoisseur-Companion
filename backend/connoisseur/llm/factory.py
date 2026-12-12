from __future__ import annotations

from ..config import Settings, get_settings
from .base import LLMNotConfigured, LLMProvider


def build_provider(settings: Settings | None = None, override: str | None = None) -> LLMProvider:
    s = settings or get_settings()
    kind = (override or s.llm_provider).lower()
    if kind == "watsonx":
        from .watsonx import WatsonxProvider
        return WatsonxProvider(s)
    if kind == "anthropic":
        from .anthropic_provider import AnthropicProvider
        return AnthropicProvider(s)
    if kind == "mock":
        from .mock import MockProvider
        return MockProvider()
    raise LLMNotConfigured(f"Unknown LLM_PROVIDER '{kind}' (use watsonx | anthropic | mock)")


def provider_configured(s: Settings) -> bool:
    if s.llm_provider == "mock":
        return True
    if s.llm_provider == "watsonx":
        return bool(s.watsonx_apikey and s.watsonx_project_id)
    if s.llm_provider == "anthropic":
        return bool(s.anthropic_api_key)
    return False
