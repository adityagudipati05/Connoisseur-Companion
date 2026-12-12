"""IBM watsonx.ai provider (granite text model + llama-4 vision model, as in M1L1/M1L2/M1L3/M4L3)."""
from __future__ import annotations

import base64
import json
import threading
from typing import Any

from ..config import Settings
from .base import AssistantTurn, LLMNotConfigured, LLMProvider, ToolCall


def _extract_text(response: Any) -> str:
    """Ported from M1L3 `_extract_response_text` (handles chat + generate response shapes)."""
    if isinstance(response, dict):
        if response.get("error"):
            raise RuntimeError(str(response["error"]))
        if response.get("choices"):
            msg = response["choices"][0].get("message", {})
            return (msg.get("content") or "") if isinstance(msg, dict) else ""
        if response.get("results"):
            first = response["results"][0]
            if isinstance(first, dict):
                return first.get("generated_text") or first.get("output_text") or ""
    return str(response)


class WatsonxProvider(LLMProvider):
    name = "watsonx"

    def __init__(self, settings: Settings):
        self.s = settings
        self.text_model = settings.watsonx_text_model
        self.vision_model = settings.watsonx_vision_model
        self._models: dict[tuple, Any] = {}
        self._lock = threading.Lock()
        self._creds = None

    # -- internals
    def _credentials(self):
        if self._creds is None:
            try:
                from ibm_watsonx_ai import Credentials
            except ImportError as e:
                raise LLMNotConfigured("ibm-watsonx-ai is not installed (pip install -r backend/requirements-llm.txt)") from e
            if self.s.watsonx_apikey:
                self._creds = Credentials(url=self.s.watsonx_url, api_key=self.s.watsonx_apikey)
            else:
                # Works only inside the Skills Network lab sandbox (what the notebooks relied on).
                self._creds = Credentials(url=self.s.watsonx_url)
        return self._creds

    def _project(self) -> str:
        pid = self.s.watsonx_project_id or ("" if self.s.watsonx_apikey else "skills-network")
        if not pid:
            raise LLMNotConfigured("WATSONX_PROJECT_ID is not set")
        return pid

    def _model(self, model_id: str, params: dict):
        key = (model_id, json.dumps(params, sort_keys=True))
        with self._lock:
            if key not in self._models:
                from ibm_watsonx_ai.foundation_models import ModelInference
                self._models[key] = ModelInference(
                    model_id=model_id, credentials=self._credentials(), project_id=self._project(), params=params)
            return self._models[key]

    # -- API
    def chat(self, system, prompt, *, max_tokens=800, temperature=0.0):
        model = self._model(self.text_model, {"max_tokens": max_tokens, "temperature": temperature})
        resp = model.chat(messages=[{"role": "system", "content": system}, {"role": "user", "content": prompt}])
        return _extract_text(resp)

    def vision(self, system, prompt, image, media_type="image/jpeg", *, max_tokens=300):
        b64 = base64.b64encode(image).decode()
        model = self._model(self.vision_model, {"max_tokens": max_tokens})
        resp = model.chat(messages=[
            {"role": "system", "content": system},
            {"role": "user", "content": [
                {"type": "image_url", "image_url": {"url": f"data:{media_type};base64,{b64}"}},
                {"type": "text", "text": prompt},
            ]},
        ])
        return _extract_text(resp)

    def chat_with_tools(self, messages, tools, *, system=None, max_tokens=1024, temperature=0.2):
        model = self._model(self.text_model, {"max_tokens": max_tokens, "temperature": temperature})
        msgs = ([{"role": "system", "content": system}] if system else []) + messages
        resp = model.chat(messages=msgs, tools=tools)
        msg = resp["choices"][0]["message"]
        calls = []
        for i, tc in enumerate(msg.get("tool_calls") or []):
            fn = tc.get("function", {})
            raw = fn.get("arguments") or "{}"
            try:
                args = json.loads(raw) if isinstance(raw, str) else dict(raw)
            except json.JSONDecodeError:
                args = {}
            calls.append(ToolCall(id=tc.get("id") or f"call_{i}", name=fn.get("name", ""), args=args))
        return AssistantTurn(content=msg.get("content") or "", tool_calls=calls)
