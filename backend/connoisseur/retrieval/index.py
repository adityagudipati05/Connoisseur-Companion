"""M2L1 — build the two Chroma collections (restaurant articles: 384-d, food images: 512-d).

Changes vs. the notebook:
  * collections use cosine space, so `1 - distance` really is cosine similarity (the notebook used Chroma's default
    L2 space with normalised vectors and then computed 1 - d, which is 2*cos-1)
  * image documents are paired with recipes by id (the notebook zip()-ed `sorted(glob)` with the recipe list;
    lexicographic order recipe1, recipe10, recipe100... mis-paired 108 of 109 images)
  * article text embeds vibe / environment / signature dishes, not only name+cuisine+location
"""
from __future__ import annotations

import time
from pathlib import Path
from typing import Callable, Optional

import chromadb

from ..config import Settings
from ..schemas import Recipe, Restaurant
from .embeddings import Embedder

ARTICLES = "restaurant_articles"
IMAGES = "food_images"
COSINE = {"hnsw:space": "cosine"}
ProgressFn = Callable[[int, int, str], None]


def get_client(settings: Settings):
    settings.chroma_dir.mkdir(parents=True, exist_ok=True)
    return chromadb.PersistentClient(path=str(settings.chroma_dir))


def clean_meta(d: dict) -> dict:
    """Chroma metadata values must be str/int/float/bool."""
    return {k: v for k, v in d.items() if isinstance(v, (str, int, float, bool)) and v != ""}


def restaurant_document(r: Restaurant) -> str:
    lines = [f"Restaurant: {r.name}"]
    for label, val in (("Cuisine", r.cuisine), ("Type", r.type), ("Location", r.location),
                       ("Vibe", ", ".join(r.vibes)), ("Environment", r.environment),
                       ("Signature dishes", ", ".join(r.signatures)), ("About", r.description)):
        if val:
            lines.append(f"{label}: {val}")
    return "\n".join(lines)


def article_payload(restaurants: list[Restaurant]):
    ids, docs, metas = [], [], []
    for r in restaurants:
        ids.append(f"rest_{r.id}")
        docs.append(restaurant_document(r))
        metas.append(clean_meta({
            "doc_id": f"rest_{r.id}", "restaurant_id": r.id, "name": r.name, "cuisine": r.cuisine,
            "location": r.location, "type": r.type, "price_range": r.price_range, "rating": r.rating,
            "source": "restaurant"}))
    return ids, docs, metas


def image_payload(recipes: list[Recipe], images_dir: Path):
    ids, docs, metas, paths, hints = [], [], [], [], []
    skipped = 0
    for rc in recipes:
        p = images_dir / (rc.image_file or "")
        if not rc.image_file or not p.is_file():
            skipped += 1
            continue
        ids.append(f"img_{rc.id}")
        docs.append(rc.name)
        paths.append(p)
        hints.append(f"{rc.name} {rc.cuisine or ''} {rc.image_description or ''}")
        metas.append(clean_meta({
            "doc_id": f"img_{rc.id}", "recipe_id": rc.id, "name": rc.name, "cuisine": rc.cuisine,
            "image_file": rc.image_file, "source": "recipe_image"}))
    return ids, docs, metas, paths, hints, skipped


def _recreate(client, name: str):
    try:
        client.delete_collection(name)
    except Exception:  # noqa: BLE001  (didn't exist)
        pass
    return client.create_collection(name, metadata=COSINE)


def build_index(
    settings: Settings, embedder: Embedder, restaurants: list[Restaurant], recipes: list[Recipe],
    on_progress: Optional[ProgressFn] = None,
) -> dict:
    t0 = time.time()
    client = get_client(settings)

    ids, docs, metas = article_payload(restaurants)
    if on_progress:
        on_progress(0, 2, f"embedding {len(docs)} restaurant articles")
    col = _recreate(client, ARTICLES)
    if ids:
        col.upsert(ids=ids, embeddings=embedder.embed_texts(docs).tolist(), documents=docs, metadatas=metas)

    iids, idocs, imetas, paths, hints, skipped = image_payload(recipes, settings.images_dir)
    if on_progress:
        on_progress(1, 2, f"embedding {len(iids)} recipe images")
    icol = _recreate(client, IMAGES)
    if iids:
        icol.upsert(ids=iids, embeddings=embedder.embed_images(paths, hints=hints).tolist(),
                    documents=idocs, metadatas=imetas)
    if on_progress:
        on_progress(2, 2, "done")
    return {"articles": col.count(), "images": icol.count(), "images_skipped_missing_file": skipped,
            "embedder": embedder.mode, "seconds": round(time.time() - t0, 2)}
