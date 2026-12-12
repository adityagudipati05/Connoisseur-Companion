import asyncio
import json
import time

from fastapi.testclient import TestClient

from connoisseur.api.main import create_app
from connoisseur.llm import build_provider
from connoisseur.mcpkit.client import server_transport
from connoisseur.mcpkit.host import McpHost


def _host(settings):
    return McpHost(settings, lambda: build_provider(settings), transport=server_transport(keep_alive=False), keep_alive=False)


async def test_plan_execute_emits_plan_steps_and_final(settings):
    h = _host(settings)
    await h.start()
    try:
        evs = [e async for e in h.chat("Find me a moody restaurant", mode="plan_execute")]
        t = [e["type"] for e in evs]
        assert t[t.index("mode")] == "mode" and "plan" in t and t.count("step_start") == 2 == t.count("step_done")
        assert any(e["type"] == "tool_call" and e["agent"].startswith("executor") for e in evs)
        assert t[-1] == "final" and evs[-1]["mode"] == "plan_execute" and evs[-1]["content"]
    finally:
        await h.stop()


async def test_multi_agent_handoffs(settings):
    h = _host(settings)
    await h.start()
    try:
        evs = [e async for e in h.chat("Tell me about Sakura Garden", mode="multi_agent")]
        started = [e["agent"] for e in evs if e["type"] == "agent_start"]
        assert started == ["researcher", "critic", "writer"]
        assert evs[-1]["type"] == "final" and "Sakura" in evs[-1]["content"]
    finally:
        await h.stop()


async def test_write_tool_denied_without_approval_and_allowed_when_permitted(settings):
    h = _host(settings)
    await h.start()
    try:
        evs = [e async for e in h.chat("Save Sakura Garden to my favorites", approval="deny")]
        res = next(e for e in evs if e["type"] == "tool_result")
        assert res["denied"] and not res["ok"]
        from connoisseur.store.repository import FavoritesRepository
        assert FavoritesRepository(settings.favorites_path).all() == []
        evs = [e async for e in h.chat("Save Sakura Garden to my favorites", approval="allow")]
        assert next(e for e in evs if e["type"] == "tool_result")["ok"]
        assert FavoritesRepository(settings.favorites_path).all()[0]["restaurant_name"] == "Sakura Garden"
    finally:
        await h.stop()


def test_api_approval_flow_over_sse(settings):
    app = create_app(settings, host_transport=server_transport(keep_alive=False))
    with TestClient(app) as c:
        assert {m["id"] for m in c.get("/api/agent/modes").json()["items"]} == {"react", "plan_execute", "multi_agent"}
        # approve from a second request while the stream is open
        import threading
        out = {}

        def stream():
            with c.stream("POST", "/api/chat/stream", json={"message": "Save Iron & Embers to my favorites"}) as s:
                out["body"] = "".join(s.iter_text())
        th = threading.Thread(target=stream)
        th.start()
        for _ in range(100):                      # wait for the pending approval, then approve it
            pend = list(app.state.c.host._approvals)
            if pend:
                assert c.post(f"/api/chat/approvals/{pend[0]}", json={"approved": True}).status_code == 200
                break
            time.sleep(0.1)
        th.join(timeout=30)
        evs = [l[7:] for l in out["body"].splitlines() if l.startswith("event: ")]
        assert "approval_request" in evs and "tool_result" in evs and evs[-2:] == ["final", "done"]
        favs = c.get("/api/favorites").json()["items"]
        assert favs and favs[0]["restaurant_name"] == "Iron & Embers"
        assert c.post("/api/chat/approvals/nope", json={"approved": True}).json()["error"]["code"] == "approval_not_found"
        # non-streaming chat never writes without approval
        j = c.post("/api/chat", json={"message": "Save Sakura Garden to my favorites"}).json()
        assert not any(e.get("ok") for e in j["tool_calls"] if e["type"] == "tool_result")
        assert len(c.get("/api/favorites").json()["items"]) == 1
        assert c.delete(f"/api/favorites/{favs[0]['id']}").status_code == 204
        # plan mode through the API
        j = c.post("/api/chat", json={"message": "something romantic", "mode": "plan_execute"}).json()
        assert any(e["type"] == "plan" for e in j["events"]) and j["reply"]
