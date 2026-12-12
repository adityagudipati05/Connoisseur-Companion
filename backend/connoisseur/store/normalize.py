"""Schema detection + normalisation + junk filtering for restaurant / review / recipe records."""
from __future__ import annotations

import ast
import re
from typing import Any, Optional

# LLM outputs in the shipped M1L1 JSON contain template echoes ("Example Restaurant", "City, State", ...)
PLACEHOLDER_NAMES = {
    "", "name", "example", "example restaurant", "restaurant name", "my restaurant",
    "sample restaurant", "restaurant", "n/a", "unknown", "null", "none",
}
PLACEHOLDER_LOCATIONS = {"city, state", "my city", "city", "location", "123 main street, city, country"}


def to_float(v: Any) -> Optional[float]:
    if v is None or isinstance(v, bool):
        return None
    try:
        f = float(v)
    except (TypeError, ValueError):
        m = re.search(r"\d+(?:\.\d+)?", str(v))
        if not m:
            return None
        f = float(m.group())
    return f if 0 <= f <= 5 else None


def parse_price(v: Any) -> Optional[int]:
    """'$$$' -> 3, 2 -> 2, '3' -> 3, 0/None/garbage -> None. Clamped to 1..4."""
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        n = int(v)
    else:
        s = str(v).strip()
        if not s:
            return None
        if set(s) <= {"$"}:
            n = len(s)
        elif s.isdigit():
            n = int(s)
        else:
            return None
    return n if 1 <= n <= 4 else None


def clean_str(v: Any) -> Optional[str]:
    if v is None:
        return None
    s = str(v).strip()
    return s or None


def clean_list(v: Any) -> list[str]:
    if v is None:
        return []
    if isinstance(v, str):
        v = [v]
    out, seen = [], set()
    for x in v:
        s = str(x).strip()
        if s and s.lower() not in seen:
            seen.add(s.lower())
            out.append(s)
    return out


def split_dishes(s: Any) -> list[str]:
    """'a and b' / 'a, b' -> ['a','b'] (used for the curated MCP dataset's `signature_dish` string)."""
    if not s:
        return []
    if isinstance(s, list):
        return clean_list(s)
    parts = re.split(r",\s*|\s+and\s+", str(s))
    return clean_list(parts)


def is_placeholder(rec: dict) -> bool:
    name = str(rec.get("name") or "").strip().lower()
    loc = str(rec.get("location") or rec.get("neighborhood") or rec.get("city") or "").strip().lower()
    if name in PLACEHOLDER_NAMES:
        return True
    if loc in PLACEHOLDER_LOCATIONS:
        return True
    # template echo: every textual field equals its own key (e.g. {"vibe": "vibe", "type": "type"})
    echoes = sum(1 for k, v in rec.items() if isinstance(v, str) and v.strip().lower() == k.lower())
    return echoes >= 3


def detect_schema(rec: dict) -> str:
    keys = set(rec)
    if {"location", "vibes"} <= keys:
        return "canonical"
    if keys & {"neighborhood", "signature_dish", "vibes"} and "food_style" not in keys:
        return "curated"
    if keys & {"food_style", "signatures", "itemId", "vibe"}:
        return "full"
    if keys & {"city", "ambience", "signature_dishes"}:
        return "cli"
    return "canonical"


def normalize_restaurant(rec: dict, *, source: Optional[str] = None) -> dict:
    """Any of the notebook schemas -> canonical dict (id is left as-is / None if absent)."""
    kind = detect_schema(rec)
    if kind == "full":
        out = {
            "id": rec.get("itemId", rec.get("id")),
            "name": rec.get("name"), "location": rec.get("location"), "type": rec.get("type"),
            "cuisine": rec.get("food_style") or rec.get("cuisine"),
            "rating": rec.get("rating"), "price_range": rec.get("price_range"),
            "signatures": rec.get("signatures"),
            "vibes": [rec["vibe"]] if rec.get("vibe") else [],
            "environment": rec.get("environment"), "description": rec.get("description"),
            "shortcomings": rec.get("shortcomings"),
        }
    elif kind == "curated":
        out = {
            "id": rec.get("id"),
            "name": rec.get("name"), "location": rec.get("neighborhood"), "type": rec.get("type"),
            "cuisine": rec.get("cuisine"), "rating": rec.get("rating"), "price_range": rec.get("price_range"),
            "signatures": split_dishes(rec.get("signature_dish")),
            "vibes": rec.get("vibes"), "environment": rec.get("environment"),
            "description": rec.get("description"), "shortcomings": rec.get("shortcomings"),
        }
    elif kind == "cli":
        out = {
            "id": rec.get("id"),
            "name": rec.get("name"), "location": rec.get("city"), "type": rec.get("type"),
            "cuisine": rec.get("cuisine"), "rating": rec.get("rating"), "price_range": rec.get("price_range"),
            "signatures": rec.get("signature_dishes"),
            "vibes": [rec["ambience"]] if rec.get("ambience") else [],
            "environment": None, "description": rec.get("description"), "shortcomings": rec.get("shortcomings"),
        }
    else:
        out = dict(rec)

    res = {
        "id": out.get("id"),
        "name": clean_str(out.get("name")) or "",
        "location": clean_str(out.get("location")),
        "type": clean_str(out.get("type")),
        "cuisine": clean_str(out.get("cuisine")),
        "rating": to_float(out.get("rating")),
        "price_range": parse_price(out.get("price_range")),
        "signatures": clean_list(out.get("signatures")),
        "vibes": clean_list(out.get("vibes")),
        "environment": clean_str(out.get("environment")),
        "description": clean_str(out.get("description")),
        "shortcomings": clean_list(out.get("shortcomings")),
        "source": source or rec.get("source") or kind,
    }
    if isinstance(res["id"], str) and res["id"].isdigit():
        res["id"] = int(res["id"])
    if not isinstance(res["id"], int):
        res["id"] = None
    return res


# --------------------------------------------------------------------------- reviews
def parse_image_list(v: Any) -> list[str]:
    """M1L2 stores `images` as a *stringified* Python list; accept both."""
    if v is None or v == "":
        return []
    if isinstance(v, list):
        return [str(x) for x in v]
    try:
        out = ast.literal_eval(str(v))
        return [str(x) for x in out] if isinstance(out, (list, tuple)) else []
    except (ValueError, SyntaxError):
        return []


def normalize_review(rec: dict, idx: int) -> dict:
    """Handles both the curated MCP review shape and the M1L2 augmented shape."""
    caps = rec.get("image_captions")
    if caps is None:
        d = rec.get("image_description") or rec.get("image_descriptions")
        caps = [d] if isinstance(d, str) and d.strip() else (d or [])
    item_id = rec.get("itemId", rec.get("restaurant_id"))
    return {
        "id": rec.get("id") if isinstance(rec.get("id"), int) else idx + 1,
        "restaurant_id": int(item_id) if str(item_id or "").isdigit() else None,
        "restaurant_name": clean_str(rec.get("restaurant_name") or rec.get("name")),
        "reviewer": clean_str(rec.get("reviewer") or rec.get("userId") or rec.get("user")),
        "rating": to_float(rec.get("rating")),
        "review_text": str(rec.get("review_text") or rec.get("review") or rec.get("text") or ""),
        "visit_date": clean_str(rec.get("visit_date") or rec.get("timestamp") or rec.get("date")),
        "images": parse_image_list(rec.get("images")),
        "image_descriptions": clean_list(caps),
    }


# --------------------------------------------------------------------------- recipes
def normalize_recipe(rec: dict) -> dict:
    rid = int(rec["id"])
    img = rec.get("image_file") or (str(rec.get("image_path", "")).replace("\\", "/").split("/")[-1] or None)
    servings = rec.get("servings")
    return {
        "id": rid, "name": str(rec.get("name") or f"Recipe {rid}"),
        "cuisine": clean_str(rec.get("cuisine")),
        "servings": int(servings) if isinstance(servings, (int, float)) else None,
        "prep_time": clean_str(rec.get("prep_time")), "cook_time": clean_str(rec.get("cook_time")),
        "total_time": clean_str(rec.get("total_time")),
        "ingredients": clean_list(rec.get("ingredients")), "directions": [str(x) for x in rec.get("directions", [])],
        "image_file": img or f"recipe{rid}.png",
        "image_description": clean_str(rec.get("image_description")),
    }
