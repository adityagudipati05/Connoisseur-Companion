"""FastAPI application — replaces the Gradio UI (M4L3 `demo.launch`) with a JSON/SSE API for a React front-end.

Run:  cd backend && uvicorn connoisseur.api.main:app --reload --port 8000
"""
from __future__ import annotations

import json
import logging
from contextlib import asynccontextmanager
from typing import AsyncIterator, Optional

from fastapi import FastAPI, File, Form, Query, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles

from .. import __version__
from ..config import Settings, get_settings
from ..ingestion import assets as assets_mod
from ..ingestion import recipes as recipes_mod
from ..ingestion import restaurants as restaurants_mod
from ..ingestion import reviews as reviews_mod
from ..llm import LLMNotConfigured
from ..retrieval import IndexNotBuilt, build_index, get_embedder
from ..retrieval.embeddings import MLDependencyError
from ..schemas import RestaurantDraft, RestaurantPatch
from ..store.normalize import normalize_review
from . import models as m
from .errors import ApiError, install_handlers
from .state import AppState

log = logging.getLogger("connoisseur.api")
MAX_UPLOAD = 8 * 1024 * 1024


def create_app(settings: Optional[Settings] = None, host_transport=None, enable_mcp: bool = True) -> FastAPI:
    settings = settings or get_settings()
    state = AppState(settings, host_transport=host_transport, enable_mcp=enable_mcp)

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        if state.enable_mcp:
            try:
                await state.host.start()
            except Exception as e:  # noqa: BLE001 — API still serves CRUD/search if MCP can't start
                log.warning("MCP host failed to start: %s", e)
        yield
        await state.host.stop()

    app = FastAPI(title="Connoisseur Companion API", version=__version__, lifespan=lifespan)
    app.state.c = state
    install_handlers(app)
    app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_methods=["*"], allow_headers=["*"])
    settings.images_dir.mkdir(parents=True, exist_ok=True)
    app.mount("/media/recipes", StaticFiles(directory=str(settings.images_dir)), name="recipe-images")

    # ---- error translation helpers -------------------------------------------------------------
    def llm_call(fn):
        try:
            return fn()
        except LLMNotConfigured as e:
            raise ApiError(503, "llm_not_configured", str(e))
        except restaurants_mod.ExtractionError as e:
            raise ApiError(422, "extraction_failed", str(e), {"raw": e.raw[:1500]})
        except ApiError:
            raise
        except Exception as e:  # noqa: BLE001
            raise ApiError(502, "llm_error", f"{type(e).__name__}: {e}")

    def retrieval_call(fn):
        try:
            return fn()
        except IndexNotBuilt as e:
            raise ApiError(409, "index_not_built", str(e))
        except MLDependencyError as e:
            raise ApiError(503, "ml_unavailable", str(e))
        except KeyError as e:
            raise ApiError(404, "not_found", str(e.args[0]) if e.args else "not found")

    # ---- health ---------------------------------------------------------------------------------
    @app.get("/api/health")
    async def health():
        rec = state.recipes.all()
        img = assets_mod.images_status(settings, [r.id for r in rec])
        idx = state.retrieval.status()
        llm_info = {"provider": settings.llm_provider, "configured": state.llm_configured(),
                    "demo_mode": settings.llm_provider == "mock"}
        try:
            llm_info.update({k: v for k, v in state.llm().describe().items() if k != "provider"})
        except LLMNotConfigured:
            pass
        tools: list[str] = []
        if state.host.connected:
            try:
                tools = [t["name"] for t in await state.host.list_tools()]
            except Exception:  # noqa: BLE001
                pass
        return {
            "status": "ok", "version": __version__, "llm": llm_info,
            "embedder": {"mode": settings.embedder, "demo_mode": settings.embedder == "hash"},
            "index": {"built": idx["built"], "articles": idx["articles"], "images": idx["images"]},
            "data": {"restaurants": len(state.restaurants.all()), "recipes": len(rec),
                     "reviews": len(state.reviews.all()), "images_present": img["present"],
                     "images_expected": img["expected"]},
            "mcp": {"connected": state.host.connected, "tools": tools},
        }

    # ---- restaurants (M1L3 CLI -> REST) ----------------------------------------------------------
    @app.get("/api/restaurants")
    def list_restaurants(
        q: Optional[str] = None, cuisine: Optional[str] = None, location: Optional[str] = None,
        min_rating: Optional[float] = Query(None, ge=0, le=5), max_price: Optional[int] = Query(None, ge=1, le=4),
        sort: str = Query("name", pattern="^(name|rating|price)$"),
        limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0),
    ):
        items, total = state.restaurants.list(q, cuisine, location, min_rating, max_price, sort, limit, offset)
        return {"items": [r.public() for r in items], "total": total, "limit": limit, "offset": offset}

    @app.get("/api/restaurants/facets")
    def restaurant_facets():
        return state.restaurants.facets()

    @app.post("/api/restaurants/extract")
    def extract_restaurant(body: m.ExtractRequest):
        """LLM turns a free-text paragraph into a *draft* (not saved). Client reviews it, then POSTs /api/restaurants."""
        draft = llm_call(lambda: restaurants_mod.extract_draft(body.paragraph, state.llm()))
        return {"draft": draft.model_dump(), "provider": settings.llm_provider}

    @app.get("/api/restaurants/{rid}")
    def get_restaurant(rid: int):
        r = state.restaurants.get(rid)
        if not r:
            raise ApiError(404, "not_found", f"Restaurant {rid} not found")
        revs = state.reviews.for_restaurant(restaurant_id=rid, name=r.name)
        return {**r.public(), "reviews": [x.model_dump() for x in revs]}

    @app.get("/api/restaurants/{rid}/reviews")
    def restaurant_reviews(rid: int):
        r = state.restaurants.get(rid)
        if not r:
            raise ApiError(404, "not_found", f"Restaurant {rid} not found")
        return {"items": [x.model_dump() for x in state.reviews.for_restaurant(restaurant_id=rid, name=r.name)]}

    @app.post("/api/restaurants", status_code=201)
    def create_restaurant(draft: RestaurantDraft):
        if any(x.name.lower() == draft.name.lower() for x in state.restaurants.all()):
            raise ApiError(409, "duplicate_name", f"A restaurant named '{draft.name}' already exists")
        return state.restaurants.add(draft, source="user").public()

    @app.patch("/api/restaurants/{rid}")
    def patch_restaurant(rid: int, patch: RestaurantPatch):
        r = state.restaurants.update(rid, patch)
        if not r:
            raise ApiError(404, "not_found", f"Restaurant {rid} not found")
        return r.public()

    @app.delete("/api/restaurants/{rid}", status_code=204)
    def delete_restaurant(rid: int):
        if not state.restaurants.delete(rid):
            raise ApiError(404, "not_found", f"Restaurant {rid} not found")
        return Response(status_code=204)

    # ---- recipes ----------------------------------------------------------------------------------
    @app.get("/api/recipes")
    def list_recipes(q: Optional[str] = None, cuisine: Optional[str] = None,
                     limit: int = Query(50, ge=1, le=200), offset: int = Query(0, ge=0)):
        items, total = state.recipes.list(q, cuisine, limit, offset)
        return {"items": [state.recipes.public(r) for r in items], "total": total, "limit": limit, "offset": offset}

    @app.get("/api/recipes/cuisines")
    def recipe_cuisines():
        return {"items": state.recipes.cuisines()}

    @app.get("/api/recipes/{rid}")
    def get_recipe(rid: int):
        r = state.recipes.get(rid)
        if not r:
            raise ApiError(404, "not_found", f"Recipe {rid} not found")
        return state.recipes.public(r)

    # ---- search (M2L2 / M2L3) ---------------------------------------------------------------------
    @app.post("/api/search/articles")
    def search_articles(b: m.ArticleSearch):
        return {"query": b.query, "results": retrieval_call(lambda: state.retrieval.retrieve_articles(b.query, b.k, b.where))}

    @app.post("/api/search/images")
    def search_images_text(b: m.ArticleSearch):
        """text -> image (CLIP text tower)."""
        return {"query": b.query, "results": retrieval_call(lambda: state.retrieval.retrieve_images_by_text(b.query, b.k, b.where))}

    @app.post("/api/search/images/by-recipe")
    def search_images_by_recipe(b: m.RecipeImageSearch):
        return {"recipe_id": b.recipe_id,
                "results": retrieval_call(lambda: state.retrieval.retrieve_images_by_recipe(b.recipe_id, b.k, b.where))}

    @app.post("/api/search/images/by-upload")
    async def search_images_upload(file: UploadFile = File(...), k: int = Form(5), cuisine: Optional[str] = Form(None)):
        if not (file.content_type or "").startswith("image/"):
            raise ApiError(415, "unsupported_media_type", "Upload an image file")
        data = await file.read()
        if len(data) > MAX_UPLOAD:
            raise ApiError(413, "file_too_large", "Max 8 MB")
        where = {"cuisine": cuisine} if cuisine else None
        return {"results": retrieval_call(lambda: state.retrieval.retrieve_images_by_image_bytes(data, max(1, min(k, 50)), where))}

    @app.post("/api/search/fusion")
    def search_fusion(b: m.FusionSearch):
        rows = retrieval_call(lambda: state.retrieval.fuse(
            b.query, k_text=b.k_text, k_img=b.k_img, w_text=b.w_text, w_img=b.w_img,
            where_text=b.where_text, where_img=b.where_img, top_n=b.top_n))
        return {"query": b.query, "weights": {"text": b.w_text, "image": b.w_img}, "results": rows}

    # ---- index ------------------------------------------------------------------------------------
    @app.get("/api/index/status")
    def index_status():
        idx = state.retrieval.status()
        img = assets_mod.images_status(settings, [r.id for r in state.recipes.all()])
        return {**idx, "embedder": settings.embedder, "demo_mode": settings.embedder == "hash", "recipe_images": img}

    @app.post("/api/index/build", status_code=202)
    def index_build():
        def run(job):
            return build_index(settings, get_embedder(settings), state.restaurants.all(), state.recipes.all(),
                               on_progress=job.report)
        return state.jobs.submit("index_build", run).to_dict()

    # ---- long-running pipelines (jobs) ------------------------------------------------------------
    @app.post("/api/pipelines/restaurants/extract", status_code=202)
    def pipeline_extract(b: m.ExtractPipelineRequest):
        if not settings.culinary_map_path.exists():
            raise ApiError(409, "missing_input", "data/raw/California-Culinary-Map.txt not found (POST /api/assets/fetch)")
        llm = llm_call(state.llm)

        def run(job):
            return restaurants_mod.run_pipeline(
                settings.culinary_map_path, llm, state.restaurants, settings.processed_dir / "restaurants_extracted.json",
                limit=b.limit, merge=b.merge, workers=b.workers, on_progress=job.report, should_cancel=job.cancelled)
        return state.jobs.submit("restaurants_extract", run).to_dict()

    @app.post("/api/pipelines/recipes/caption", status_code=202)
    def pipeline_caption_recipes(b: m.CaptionPipelineRequest):
        llm = llm_call(state.llm)

        def run(job):
            recs = [r.model_dump() for r in state.recipes.all()]
            stats = recipes_mod.caption_recipes(recs, settings.images_dir, llm, limit=b.limit, force=b.force,
                                                on_progress=job.report, should_cancel=job.cancelled)
            state.recipes.save_all(recs)
            return stats
        return state.jobs.submit("recipes_caption", run).to_dict()

    @app.post("/api/pipelines/reviews/caption", status_code=202)
    def pipeline_caption_reviews(b: m.CaptionPipelineRequest):
        llm = llm_call(state.llm)

        def run(job):
            raw = settings.raw_dir / "Synthetic-User-Reviews.json"
            if raw.exists():
                names = {r.id: r.name for r in state.restaurants.all()}
                revs = [normalize_review(r, i) for i, r in enumerate(json.loads(raw.read_text(encoding="utf-8")))]
                for rv in revs:
                    rv["restaurant_name"] = rv["restaurant_name"] or names.get(rv["restaurant_id"])
            else:
                revs = [r.model_dump() for r in state.reviews.all()]
            stats = reviews_mod.caption_reviews(revs, llm, limit=b.limit, force=b.force,
                                                on_progress=job.report, should_cancel=job.cancelled)
            state.reviews.replace_all(revs)
            return stats
        return state.jobs.submit("reviews_caption", run).to_dict()

    @app.post("/api/assets/fetch", status_code=202)
    def fetch_assets(b: m.FetchAssetsRequest):
        bad = [a for a in b.assets if a not in assets_mod.ASSETS]
        if bad:
            raise ApiError(422, "validation_error", f"Unknown assets {bad}; valid: {sorted(assets_mod.ASSETS)}")
        return state.jobs.submit("assets_fetch", lambda job: assets_mod.fetch_assets(settings, b.assets, job.report)).to_dict()

    @app.get("/api/jobs")
    def list_jobs():
        return {"items": [j.to_dict() for j in state.jobs.list()]}

    @app.get("/api/jobs/{jid}")
    def get_job(jid: str):
        return state.jobs.get(jid).to_dict()

    @app.post("/api/jobs/{jid}/cancel")
    def cancel_job(jid: str):
        job = state.jobs.get(jid)
        job._cancel.set()
        return job.to_dict()

    # ---- chat (the Gradio chatbot) ----------------------------------------------------------------
    def _history(b: m.ChatRequest) -> list[dict]:
        return [h.model_dump() for h in b.history]

    @app.post("/api/chat")
    async def chat(b: m.ChatRequest):
        events, final = [], None
        async for ev in state.host.chat(b.message, _history(b), b.max_steps, mode=b.mode, approval="deny"):
            events.append(ev)
            if ev["type"] == "error":
                status = 503 if ev.get("code") == "llm_not_configured" else 502
                raise ApiError(status, ev.get("code", "agent_error"), ev["message"])
            if ev["type"] == "final":
                final = ev
        return {"reply": final["content"] if final else "", "steps": final["steps"] if final else 0,
                "tool_calls": [e for e in events if e["type"] in ("tool_call", "tool_result")], "events": events}

    @app.post("/api/chat/stream")
    async def chat_stream(b: m.ChatRequest, request: Request):
        async def gen() -> AsyncIterator[str]:
            async for ev in state.host.chat(b.message, _history(b), b.max_steps, mode=b.mode, approval="ask"):
                if await request.is_disconnected():
                    return
                yield f"event: {ev['type']}\ndata: {json.dumps(ev, ensure_ascii=False, default=str)}\n\n"
            yield "event: done\ndata: {}\n\n"
        return StreamingResponse(gen(), media_type="text/event-stream",
                                 headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no", "Connection": "keep-alive"})

    @app.get("/api/agent/modes")
    def agent_modes():
        from ..mcpkit.host import APPROVAL_TOOLS, MODES
        return {"items": [{"id": k, **v} for k, v in MODES.items()], "approval_required_tools": sorted(APPROVAL_TOOLS)}

    @app.post("/api/chat/approvals/{call_id}")
    def decide_approval(call_id: str, b: m.ApprovalDecision):
        if not state.host.resolve_approval(call_id, b.approved):
            raise ApiError(404, "approval_not_found", "No pending approval with that id (expired or already decided)")
        return {"id": call_id, "approved": b.approved}

    # ---- favourites = agent memory (also written by the agent's save_favorite tool)
    @app.get("/api/favorites")
    def list_favorites():
        return {"items": state.favorites.all()}

    @app.delete("/api/favorites/{fid}", status_code=204)
    def delete_favorite(fid: int):
        if not state.favorites.delete(fid):
            raise ApiError(404, "not_found", f"Favourite {fid} not found")
        return Response(status_code=204)

    # ---- MCP inspector (M4L2 verify_connection / demos) --------------------------------------------
    async def _mcp(fn):
        try:
            return await fn()
        except ApiError:
            raise
        except Exception as e:  # noqa: BLE001
            raise ApiError(503, "mcp_unavailable", f"{type(e).__name__}: {e}")

    @app.get("/api/mcp/info")
    async def mcp_info():
        async def go():
            return {"connected": state.host.connected, "server": "Connoisseur-Server",
                    "tools": await state.host.list_tools(), "resources": await state.host.list_resources(),
                    "roots": state.host.roots()}
        return await _mcp(go)

    @app.post("/api/mcp/tools/{name}/call")
    async def mcp_call(name: str, b: m.ToolCallRequest):
        async def go():
            parsed, raw, is_err = await state.host.call_tool(name, b.arguments)
            return {"tool": name, "ok": not is_err, "result": parsed, "raw": raw}
        return await _mcp(go)

    @app.get("/api/mcp/resources/read")
    async def mcp_read(uri: str):
        async def go():
            text = await state.host.read_resource(uri)
            return {"uri": uri, "length": len(text), "text": text[:50_000], "truncated": len(text) > 50_000}
        return await _mcp(go)

    return app


app = create_app()
