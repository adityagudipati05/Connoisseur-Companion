"""M4L1 — the Connoisseur MCP server (FastMCP), now backed by the unified repositories + retrieval layer.

Run standalone:  python -m connoisseur.mcpkit.server        (stdio transport — what the host/client spawn)

Fixes vs. the lab server: the lab code did `restaurant["neighborhood"]`, `restaurant["vibes"]`, `review["restaurant_name"]`
(KeyError on any record from the other schemas). Everything now reads the canonical schema.
Returns JSON strings, like the lab, so the M4L2 client helper `json.loads(result.content[0].text)` keeps working.
"""
from __future__ import annotations

import json
import re
from typing import Optional

from fastmcp import FastMCP

from ..config import get_settings
from ..store.repository import FavoritesRepository, RestaurantRepository, ReviewRepository

mcp = FastMCP("Connoisseur-Server")


def _restaurants() -> RestaurantRepository:
    return RestaurantRepository(get_settings().restaurants_path)


def _reviews() -> ReviewRepository:
    return ReviewRepository(get_settings().reviews_path)


def _culinary_text() -> str:
    p = get_settings().culinary_map_path
    return p.read_text(encoding="utf-8") if p.exists() else ""


@mcp.resource("culinary-map://california")
def get_culinary_map() -> str:
    """The full raw California Culinary Map text (hundreds of restaurant descriptions with vibe, cuisine, rating and
    price range)."""
    return _culinary_text()


@mcp.tool()
def get_restaurant_info(restaurant_name: str) -> str:
    """Search for a restaurant by (partial) name and return its structured details: cuisine, location, rating,
    price range, signature dishes, vibes."""
    matches = _restaurants().find_by_name(restaurant_name)
    if not matches:
        return json.dumps({"status": "not_found", "message": f"No restaurant found matching '{restaurant_name}'.",
                           "suggestion": "Try a partial name like 'Iron' or 'Sakura'."}, indent=2)
    return json.dumps({"status": "found", "count": len(matches), "results": [m.public() for m in matches[:10]]},
                      indent=2, ensure_ascii=False)


@mcp.tool()
def recommend_by_vibe(vibe: str) -> str:
    """Find restaurants matching a vibe / atmosphere keyword (e.g. "moody", "sun-drenched", "romantic", "zen").
    Searches structured vibe tags, environment and descriptions, plus the raw culinary-map text."""
    v = vibe.lower().strip()
    matches = []
    for r in _restaurants().all():
        hay = " ".join([*r.vibes, r.environment or "", r.description or ""]).lower()
        if v and v in hay:
            matches.append({"name": r.name, "location": r.location, "cuisine": r.cuisine, "rating": r.rating,
                            "vibes": r.vibes, "price_range": r.price_range})
    excerpts = []
    for para in _culinary_text().split("\n\n"):
        if v and v in para.lower() and para.strip():
            excerpts.append(re.sub(r"\*\*", "", para.strip())[:300])
    return json.dumps({"vibe_searched": vibe, "structured_matches": matches[:15], "raw_text_excerpts": excerpts[:5]},
                      indent=2, ensure_ascii=False)


@mcp.tool()
def get_review(restaurant_name: str) -> str:
    """Retrieve a diner review (rating, text, photo description, visit date) for a restaurant."""
    reviews = _reviews().for_restaurant(name=restaurant_name)
    if not reviews:
        return json.dumps({"status": "not_found", "message": f"No review found for '{restaurant_name}'."}, indent=2)
    r = reviews[0]
    return json.dumps({
        "status": "found", "restaurant": r.restaurant_name, "reviewer": r.reviewer, "rating": r.rating,
        "review_text": r.review_text, "image_description": " ".join(r.image_descriptions) or "N/A",
        "visit_date": r.visit_date or "N/A", "total_reviews": len(reviews),
    }, indent=2, ensure_ascii=False)


@mcp.tool()
def semantic_search(query: str, k: int = 5, cuisine: Optional[str] = None, location: Optional[str] = None) -> str:
    """Natural-language multimodal search (M2 pipeline): fuses restaurant-text similarity with food-image similarity.
    Use for fuzzy requests like 'cozy noodles with warm atmosphere'. Optional exact-match filters: cuisine, location."""
    try:
        from ..retrieval import RetrievalService
        svc = RetrievalService(get_settings())
        rows = svc.fuse(query, k_text=k, k_img=k, top_n=k,
                        where_text={"cuisine": cuisine, "location": location}, where_img={"cuisine": cuisine})
    except Exception as e:  # noqa: BLE001  — index missing / ML deps missing: let the agent fall back to other tools
        return json.dumps({"status": "unavailable", "message": f"semantic search unavailable: {e}"})
    slim = [{k_: r.get(k_) for k_ in ("modality", "id", "name", "cuisine", "location", "fused", "restaurant_id",
                                       "recipe_id")} | {"snippet": r["snippet"][:160]} for r in rows]
    return json.dumps({"status": "ok", "query": query, "results": slim}, indent=2, ensure_ascii=False)


@mcp.tool()
def save_favorite(restaurant_name: str, note: str = "") -> str:
    """Save a restaurant to the user's persistent favourites list (agent memory), with an optional note.
    This WRITES data and requires the user's approval."""
    matches = _restaurants().find_by_name(restaurant_name)
    if not matches:
        return json.dumps({"status": "not_found", "message": f"No restaurant found matching '{restaurant_name}'."})
    r = matches[0]
    rec, created = FavoritesRepository(get_settings().favorites_path).add(r.id, r.name, note)
    return json.dumps({"status": "saved" if created else "already_saved", "favorite": rec}, ensure_ascii=False)


@mcp.tool()
def list_favorites() -> str:
    """List the user's saved favourite restaurants (persistent memory across conversations)."""
    return json.dumps({"status": "ok", "favorites": FavoritesRepository(get_settings().favorites_path).all()},
                      ensure_ascii=False)


if __name__ == "__main__":
    mcp.run(show_banner=False)
