"""JSON-file repositories (the notebooks' `structured_restaurant_data.json` workflow, made safe).

Fixes vs. the M1L3 CLI:
  * backup is taken BEFORE the write (M1L3 copied the file *after* saving, so the .bak always equalled the new state)
  * new ids are max(id)+1 (M1L3 used 1_000_000+len(data)+1, which collides after any delete)
  * writes are atomic (temp file + replace) and guarded by a lock
"""
from __future__ import annotations

import json
import logging
import os
import shutil
import tempfile
import threading
from collections import Counter
from pathlib import Path
from typing import Any, Iterable, Optional

from ..schemas import Recipe, Restaurant, RestaurantDraft, RestaurantPatch, Review
from .normalize import normalize_recipe, normalize_restaurant, normalize_review

log = logging.getLogger(__name__)


class _JsonFile:
    def __init__(self, path: Path):
        self.path = Path(path)
        self.lock = threading.RLock()

    def read(self) -> list[dict]:
        if not self.path.exists():
            return []
        with self.lock:
            return json.loads(self.path.read_text(encoding="utf-8"))

    def write(self, records: list[dict], *, backup: bool = True) -> None:
        with self.lock:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            if backup and self.path.exists():
                shutil.copy2(self.path, self.path.with_name(self.path.name + ".bak"))
            fd, tmp = tempfile.mkstemp(dir=self.path.parent, suffix=".tmp")
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as f:
                    json.dump(records, f, indent=2, ensure_ascii=False)
                os.replace(tmp, self.path)
            finally:
                if os.path.exists(tmp):
                    os.remove(tmp)


def _eq(a: Optional[str], b: Optional[str]) -> bool:
    return (a or "").strip().lower() == (b or "").strip().lower()


# --------------------------------------------------------------------------- restaurants
class RestaurantRepository:
    def __init__(self, path: Path):
        self.file = _JsonFile(path)

    # -- reads
    def all(self) -> list[Restaurant]:
        out = []
        for rec in self.file.read():
            try:
                out.append(Restaurant(**normalize_restaurant(rec)))
            except Exception as e:  # corrupt/hand-edited row: skip, don't crash the API
                log.warning("skipping invalid restaurant record %r: %s", rec.get("name"), e)
        return out

    def get(self, rid: int) -> Optional[Restaurant]:
        return next((r for r in self.all() if r.id == rid), None)

    def find_by_name(self, name: str) -> list[Restaurant]:
        """Case-insensitive substring match in either direction (as in the MCP server's get_restaurant_info)."""
        q = (name or "").lower().strip()
        if not q:
            return []
        return [r for r in self.all() if q in r.name.lower() or r.name.lower() in q]

    def list(
        self, q: Optional[str] = None, cuisine: Optional[str] = None, location: Optional[str] = None,
        min_rating: Optional[float] = None, max_price: Optional[int] = None,
        sort: str = "name", limit: int = 50, offset: int = 0,
    ) -> tuple[list[Restaurant], int]:
        items = self.all()
        if q:
            needle = q.lower().strip()

            def hay(r: Restaurant) -> str:
                parts = [r.name, r.location, r.type, r.cuisine, r.environment, r.description,
                         *r.vibes, *r.signatures]
                return " ".join(p for p in parts if p).lower()

            items = [r for r in items if needle in hay(r)]
        if cuisine:
            items = [r for r in items if _eq(r.cuisine, cuisine)]
        if location:
            items = [r for r in items if _eq(r.location, location)]
        if min_rating is not None:
            items = [r for r in items if r.rating is not None and r.rating >= min_rating]
        if max_price is not None:
            items = [r for r in items if r.price_range is not None and r.price_range <= max_price]
        if sort == "rating":
            items.sort(key=lambda r: (r.rating is None, -(r.rating or 0), r.name.lower()))
        elif sort == "price":
            items.sort(key=lambda r: (r.price_range is None, r.price_range or 0, r.name.lower()))
        else:
            items.sort(key=lambda r: r.name.lower())
        total = len(items)
        return items[offset: offset + limit], total

    def facets(self) -> dict[str, list[dict[str, Any]]]:
        items = self.all()

        def top(values: Iterable[Optional[str]], n: int = 200):
            c = Counter(v for v in values if v)
            return [{"value": k, "count": v} for k, v in sorted(c.items(), key=lambda kv: (-kv[1], kv[0].lower()))][:n]

        return {
            "cuisines": top(r.cuisine for r in items),
            "locations": top(r.location for r in items),
            "types": top(r.type for r in items),
            "vibes": top(v for r in items for v in r.vibes),
        }

    # -- writes
    def next_id(self, records: Optional[list[dict]] = None) -> int:
        records = records if records is not None else self.file.read()
        ids = [r.get("id") if isinstance(r.get("id"), int) else r.get("itemId") for r in records]
        return max([i for i in ids if isinstance(i, int)] + [3_000_000]) + 1

    def add(self, draft: RestaurantDraft, *, source: str = "user") -> Restaurant:
        with self.file.lock:
            records = [r.model_dump() for r in self.all()]
            rec = Restaurant(id=self.next_id(records), source=source, **draft.model_dump())
            records.append(rec.model_dump())
            self.file.write(records)
            return rec

    def add_many(self, drafts: Iterable[RestaurantDraft], *, source: str) -> list[Restaurant]:
        """Used by the extraction pipeline; skips names that already exist."""
        with self.file.lock:
            records = [r.model_dump() for r in self.all()]
            known = {r["name"].lower() for r in records}
            nxt = self.next_id(records)
            added = []
            for d in drafts:
                if d.name.lower() in known:
                    continue
                rec = Restaurant(id=nxt, source=source, **d.model_dump())
                nxt += 1
                known.add(d.name.lower())
                records.append(rec.model_dump())
                added.append(rec)
            if added:
                self.file.write(records)
            return added

    def update(self, rid: int, patch: RestaurantPatch) -> Optional[Restaurant]:
        with self.file.lock:
            items = self.all()
            for i, r in enumerate(items):
                if r.id == rid:
                    data = r.model_dump()
                    data.update(patch.model_dump(exclude_unset=True))
                    items[i] = Restaurant(**data)        # re-validates
                    self.file.write([x.model_dump() for x in items])
                    return items[i]
            return None

    def delete(self, rid: int) -> bool:
        with self.file.lock:
            items = self.all()
            kept = [r for r in items if r.id != rid]
            if len(kept) == len(items):
                return False
            self.file.write([x.model_dump() for x in kept])
            return True


# --------------------------------------------------------------------------- reviews
class ReviewRepository:
    def __init__(self, path: Path):
        self.file = _JsonFile(path)

    def all(self) -> list[Review]:
        return [Review(**normalize_review(r, i)) for i, r in enumerate(self.file.read())]

    def for_restaurant(self, *, restaurant_id: Optional[int] = None, name: Optional[str] = None) -> list[Review]:
        q = (name or "").lower().strip()
        out = []
        for r in self.all():
            if restaurant_id is not None and r.restaurant_id == restaurant_id:
                out.append(r)
            elif q and r.restaurant_name and (q in r.restaurant_name.lower()):
                out.append(r)
        return out

    def replace_all(self, reviews: list[dict]) -> None:
        self.file.write(reviews)


# --------------------------------------------------------------------------- recipes
class RecipeRepository:
    def __init__(self, path: Path, images_dir: Path):
        self.file = _JsonFile(path)
        self.images_dir = Path(images_dir)

    def all(self) -> list[Recipe]:
        return [Recipe(**normalize_recipe(r)) for r in self.file.read()]

    def image_present(self, r: Recipe) -> bool:
        return bool(r.image_file) and (self.images_dir / r.image_file).is_file()

    def public(self, r: Recipe) -> dict:
        return r.public(image_present=self.image_present(r))

    def get(self, rid: int) -> Optional[Recipe]:
        return next((r for r in self.all() if r.id == rid), None)

    def list(self, q: Optional[str] = None, cuisine: Optional[str] = None,
             limit: int = 50, offset: int = 0) -> tuple[list[Recipe], int]:
        items = self.all()
        if q:
            n = q.lower().strip()
            items = [r for r in items if n in " ".join([r.name, r.cuisine or "", r.image_description or "", *r.ingredients]).lower()]
        if cuisine:
            items = [r for r in items if _eq(r.cuisine, cuisine)]
        return items[offset: offset + limit], len(items)

    def cuisines(self) -> list[dict]:
        c = Counter(r.cuisine for r in self.all() if r.cuisine)
        return [{"value": k, "count": v} for k, v in sorted(c.items(), key=lambda kv: (-kv[1], kv[0]))]

    def save_all(self, recipes: list[Recipe | dict]) -> None:
        self.file.write([r.model_dump() if isinstance(r, Recipe) else r for r in recipes])


# --------------------------------------------------------------------------- favorites (agent memory)
class FavoritesRepository:
    """Persistent agent memory: restaurants the user (via the agent, after approval) saved."""

    def __init__(self, path: Path):
        self.file = _JsonFile(path)

    def all(self) -> list[dict]:
        return self.file.read()

    def add(self, restaurant_id: int, restaurant_name: str, note: str = "") -> tuple[dict, bool]:
        import time
        with self.file.lock:
            items = self.all()
            for it in items:
                if it["restaurant_id"] == restaurant_id:
                    if note:
                        it["note"] = note
                        self.file.write(items)
                    return it, False
            rec = {"id": max([i["id"] for i in items] + [0]) + 1, "restaurant_id": restaurant_id,
                   "restaurant_name": restaurant_name, "note": note, "created_at": time.time()}
            items.append(rec)
            self.file.write(items)
            return rec, True

    def delete(self, fid: int) -> bool:
        with self.file.lock:
            items = self.all()
            kept = [i for i in items if i["id"] != fid]
            if len(kept) == len(items):
                return False
            self.file.write(kept)
            return True
