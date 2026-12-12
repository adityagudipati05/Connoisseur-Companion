"""Build the unified, cleaned data files from the raw notebook outputs."""
from __future__ import annotations

import json
from pathlib import Path
from typing import Iterable

from .normalize import is_placeholder, normalize_recipe, normalize_restaurant, normalize_review

CURATED_ID_BASE = 2_000_000


def _load(path: Path) -> list[dict]:
    return json.loads(Path(path).read_text(encoding="utf-8"))


def merge_restaurants(full: Iterable[dict], curated: Iterable[dict]) -> tuple[list[dict], dict]:
    """curated (richer, hand-verified MCP sample) first, then cleaned+deduped M1L1 output.

    Returns (records, report)."""
    report = {"curated": 0, "full_in": 0, "dropped_placeholder": 0, "dropped_duplicate": 0, "full_kept": 0}
    out: list[dict] = []
    seen: set[str] = set()

    for i, rec in enumerate(curated):
        n = normalize_restaurant(rec, source="curated")
        n["id"] = n["id"] or CURATED_ID_BASE + i + 1
        key = n["name"].lower()
        if not n["name"] or key in seen:
            continue
        seen.add(key)
        out.append(n)
        report["curated"] += 1

    for rec in full:
        report["full_in"] += 1
        if is_placeholder(rec):
            report["dropped_placeholder"] += 1
            continue
        n = normalize_restaurant(rec, source="full")
        key = n["name"].lower()
        if key in seen:
            report["dropped_duplicate"] += 1
            continue
        seen.add(key)
        out.append(n)
        report["full_kept"] += 1

    # guarantee unique ids
    used: set[int] = set()
    nxt = max([r["id"] for r in out if isinstance(r["id"], int)] + [0]) + 1
    for r in out:
        if not isinstance(r["id"], int) or r["id"] in used:
            r["id"] = nxt
            nxt += 1
        used.add(r["id"])
    report["total"] = len(out)
    return out, report


def bootstrap(raw_full: Path, raw_curated: Path, raw_recipes: Path, raw_reviews: Path, out_dir: Path) -> dict:
    out_dir.mkdir(parents=True, exist_ok=True)
    restaurants, report = merge_restaurants(_load(raw_full), _load(raw_curated))
    recipes = [normalize_recipe(r) for r in _load(raw_recipes)]
    reviews = [normalize_review(r, i) for i, r in enumerate(_load(raw_reviews))]

    # resolve restaurant_id for reviews that only carry a name
    by_name = {r["name"].lower(): r["id"] for r in restaurants}
    for rv in reviews:
        if rv["restaurant_id"] is None and rv["restaurant_name"]:
            rv["restaurant_id"] = by_name.get(rv["restaurant_name"].lower())

    for name, data in (("restaurants.json", restaurants), ("recipes.json", recipes), ("reviews.json", reviews)):
        (out_dir / name).write_text(json.dumps(data, indent=2, ensure_ascii=False), encoding="utf-8")
    report.update(recipes=len(recipes), reviews=len(reviews))
    return report
