import json

import pytest
from fastapi.testclient import TestClient

from connoisseur.api.main import create_app
from connoisseur.llm import build_provider
from connoisseur.mcpkit.host import McpHost
from connoisseur.mcpkit.client import server_transport


async def test_host_discovers_tools_and_agent_loop(settings):
    host = McpHost(settings, lambda: build_provider(settings), transport=server_transport(keep_alive=False), keep_alive=False)
    await host.start()
    try:
        names = {t["name"] for t in await host.list_tools()}
        assert names == {"get_restaurant_info", "recommend_by_vibe", "get_review", "semantic_search", "save_favorite", "list_favorites"}
        assert "culinary-map://california" in [r["uri"] for r in await host.list_resources()]
        parsed, _, err = await host.call_tool("get_restaurant_info", {"restaurant_name": "Iron"})
        assert not err and parsed["status"] == "found"
        parsed, _, _ = await host.call_tool("get_review", {"restaurant_name": "Iron & Embers"})
        assert parsed["reviewer"] == "SteakConnoisseur_22"
        evs = [e async for e in host.chat("Find me a moody restaurant", [])]
        types = [e["type"] for e in evs]
        assert "tool_call" in types and "tool_result" in types and types[-1] == "final"
        assert next(e for e in evs if e["type"] == "tool_call")["name"] == "recommend_by_vibe"
        evs = [e async for e in host.chat("Tell me about Sakura Garden", [{"role": "user", "content": "hi"}])]
        assert evs[-1]["type"] == "final" and "Sakura" in evs[-1]["content"]
    finally:
        await host.stop()


def test_api_end_to_end(settings):
    app = create_app(settings, host_transport=server_transport(keep_alive=False))
    with TestClient(app) as c:
        h = c.get("/api/health").json()
        assert h["llm"]["demo_mode"] and h["mcp"]["connected"] and len(h["mcp"]["tools"]) == 6

        lst = c.get("/api/restaurants?limit=3&sort=rating").json()
        assert lst["total"] > 80 and len(lst["items"]) == 3
        rid = next(r["id"] for r in c.get("/api/restaurants?q=Iron").json()["items"] if r["name"] == "Iron & Embers")
        assert c.get(f"/api/restaurants/{rid}").json()["reviews"]
        assert c.get("/api/restaurants/facets").json()["cuisines"]
        assert c.get("/api/restaurants/424242").json()["error"]["code"] == "not_found"

        # CRUD + validation envelope
        r = c.post("/api/restaurants", json={"name": "Api Test Diner", "rating": 4.4, "price_range": 2})
        assert r.status_code == 201
        nid = r.json()["id"]
        assert c.post("/api/restaurants", json={"name": "api test diner"}).json()["error"]["code"] == "duplicate_name"
        assert c.post("/api/restaurants", json={"name": "x", "rating": 9}).json()["error"]["code"] == "validation_error"
        assert c.patch(f"/api/restaurants/{nid}", json={"rating": 3.0}).json()["rating"] == 3.0
        assert c.delete(f"/api/restaurants/{nid}").status_code == 204

        ex = c.post("/api/restaurants/extract", json={"paragraph": "Down in **Venice**, **Salt Hut** is a **breezy** **cafe** **seafood** **4.0/5** Price range: $$"})
        assert ex.json()["draft"]["name"]

        # search before index -> 409, after build job -> 200
        assert c.post("/api/search/fusion", json={"query": "noodles"}).json()["error"]["code"] == "index_not_built"
        job = c.post("/api/index/build").json()
        import time
        for _ in range(100):
            job = c.get(f"/api/jobs/{job['id']}").json()
            if job["status"] in ("succeeded", "failed"):
                break
            time.sleep(0.1)
        assert job["status"] == "succeeded", job
        f = c.post("/api/search/fusion", json={"query": "cozy noodles", "top_n": 4, "where_text": {"source": "restaurant"}}).json()
        assert len(f["results"]) == 4 and {"modality", "fused", "name"} <= set(f["results"][0])
        assert c.get("/api/index/status").json()["built"]
        assert c.get("/media/recipes/recipe1.png").status_code == 200
        up = c.post("/api/search/images/by-upload", files={"file": ("a.png", open(settings.images_dir / "recipe2.png", "rb"), "image/png")})
        assert up.status_code == 200

        # chat: JSON + SSE
        j = c.post("/api/chat", json={"message": "reviews for Iron & Embers"}).json()
        assert j["tool_calls"][0]["name"] == "get_review" and "SteakConnoisseur" in j["reply"]
        with c.stream("POST", "/api/chat/stream", json={"message": "something romantic"}) as s:
            body = "".join(s.iter_text())
        evs = [l[7:] for l in body.splitlines() if l.startswith("event: ")]
        assert evs[0] == "status" and "tool_call" in evs and "final" in evs and evs[-1] == "done"

        # MCP inspector
        info = c.get("/api/mcp/info").json()
        assert len(info["tools"]) == 6 and info["roots"]
        assert c.post("/api/mcp/tools/recommend_by_vibe/call", json={"arguments": {"vibe": "moody"}}).json()["ok"]
        assert c.get("/api/mcp/resources/read", params={"uri": "culinary-map://california"}).json()["length"] > 1000
        assert c.get("/api/recipes?limit=2").json()["items"][0]["image_url"] == "/media/recipes/recipe1.png"
        assert c.get("/api/recipes/5").json()["image_url"] is None          # file not on disk in this fixture
