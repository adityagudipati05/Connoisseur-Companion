"""M2L2 (similarity retrieval + metadata filters) and M2L3 (cross-modal score normalisation + weighted fusion)."""
from __future__ import annotations

from typing import Any, Optional

import numpy as np

from ..config import Settings
from .embeddings import Embedder, get_embedder
from .index import ARTICLES, IMAGES, get_client


class IndexNotBuilt(RuntimeError):
    pass


def to_chroma_where(where: Optional[dict]) -> Optional[dict]:
    """Chroma rejects `{"a":1,"b":2}`; it needs `{"$and":[...]}`. Operator dicts are passed through unchanged."""
    if not where:
        return None
    if any(k.startswith("$") for k in where):
        return where
    items = [{k: v} for k, v in where.items() if v not in (None, "")]
    if not items:
        return None
    return items[0] if len(items) == 1 else {"$and": items}


def minmax(x) -> np.ndarray:
    """Min-max to [0,1]; constant arrays -> ones (same confidence). Ported from M2L3 `_minmax`."""
    x = np.asarray(x, dtype=np.float32)
    if x.size == 0:
        return x
    lo, hi = float(x.min()), float(x.max())
    if abs(hi - lo) < 1e-8:
        return np.ones_like(x)
    return (x - lo) / (hi - lo)


def _hit(modality: str, id_: str, doc: str, meta: dict, dist: float) -> dict:
    meta = meta or {}
    h: dict[str, Any] = {
        "modality": modality, "id": meta.get("doc_id", id_), "name": meta.get("name"),
        "cuisine": meta.get("cuisine"), "location": meta.get("location"), "source": meta.get("source"),
        "snippet": (doc or "").replace("\n", " ").strip(), "distance": float(dist),
        "similarity": float(1.0 - dist), "metadata": meta,
    }
    if modality == "article":
        h["restaurant_id"] = meta.get("restaurant_id")
    else:
        h["recipe_id"] = meta.get("recipe_id")
        h["image_url"] = f"/media/recipes/{meta['image_file']}" if meta.get("image_file") else None
    return h


def fuse_rows(text_hits: list[dict], img_hits: list[dict], w_text: float, w_img: float,
              top_n: Optional[int]) -> list[dict]:
    t_norm = minmax([h["similarity"] for h in text_hits])
    i_norm = minmax([h["similarity"] for h in img_hits])
    rows = []
    for h, s in zip(text_hits, t_norm):
        rows.append({**h, "text_score": float(s), "img_score": 0.0, "fused": float(w_text * s)})
    for h, s in zip(img_hits, i_norm):
        rows.append({**h, "text_score": 0.0, "img_score": float(s), "fused": float(w_img * s)})
    rows.sort(key=lambda r: r["fused"], reverse=True)
    if top_n is None:
        return rows
    return rows[: max(0, min(int(top_n), len(rows)))]


class RetrievalService:
    def __init__(self, settings: Settings, embedder: Optional[Embedder] = None):
        self.s = settings
        self._embedder = embedder

    @property
    def embedder(self) -> Embedder:
        return self._embedder or get_embedder(self.s)

    def _col(self, name: str):
        try:
            return get_client(self.s).get_collection(name)
        except Exception as e:  # noqa: BLE001
            raise IndexNotBuilt(f"Collection '{name}' not found — build the index first.") from e

    def status(self) -> dict:
        out = {"embedder": self.embedder.mode, "articles": 0, "images": 0, "built": False}
        client = get_client(self.s)
        for key, name in (("articles", ARTICLES), ("images", IMAGES)):
            try:
                out[key] = client.get_collection(name).count()
            except Exception:  # noqa: BLE001
                pass
        out["built"] = out["articles"] > 0
        return out

    def _query(self, col, vec, k: int, where: Optional[dict], modality: str) -> list[dict]:
        n = col.count()
        if n == 0 or k <= 0:
            return []
        res = col.query(query_embeddings=[np.asarray(vec).tolist()], n_results=min(k, n),
                        where=to_chroma_where(where), include=["documents", "metadatas", "distances"])
        return [_hit(modality, i, d, m, dist) for i, d, m, dist in
                zip(res["ids"][0], res["documents"][0], res["metadatas"][0], res["distances"][0])]

    # --- M2L2
    def retrieve_articles(self, query: str, k: int = 5, where: Optional[dict] = None) -> list[dict]:
        return self._query(self._col(ARTICLES), self.embedder.embed_texts([query])[0], k, where, "article")

    def retrieve_images_by_text(self, query: str, k: int = 5, where: Optional[dict] = None) -> list[dict]:
        return self._query(self._col(IMAGES), self.embedder.embed_clip_text(query), k, where, "image")

    def retrieve_images_by_image_bytes(self, data: bytes, k: int = 5, where: Optional[dict] = None) -> list[dict]:
        return self._query(self._col(IMAGES), self.embedder.embed_image_bytes(data), k, where, "image")

    def retrieve_images_by_recipe(self, recipe_id: int, k: int = 5, where: Optional[dict] = None,
                                  exclude_self: bool = True) -> list[dict]:
        """Query with the *stored* vector of an indexed recipe image (works in every embedder mode)."""
        col = self._col(IMAGES)
        got = col.get(ids=[f"img_{recipe_id}"], include=["embeddings"])
        if got["ids"] is None or len(got["ids"]) == 0:
            raise KeyError(f"recipe {recipe_id} has no indexed image")
        hits = self._query(col, got["embeddings"][0], k + (1 if exclude_self else 0), where, "image")
        if exclude_self:
            hits = [h for h in hits if h["recipe_id"] != recipe_id][:k]
        return hits

    # --- M2L3
    def fuse(self, query: str, *, k_text: int = 5, k_img: int = 5, w_text: float = 0.6, w_img: float = 0.4,
             where_text: Optional[dict] = None, where_img: Optional[dict] = None,
             top_n: Optional[int] = 5) -> list[dict]:
        t = self.retrieve_articles(query, k_text, where_text)
        i = self.retrieve_images_by_text(query, k_img, where_img)
        return fuse_rows(t, i, w_text, w_img, top_n)
