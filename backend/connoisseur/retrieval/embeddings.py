"""Embedding models (M2L1): MiniLM-L6 (384-d) for text, CLIP ViT-B/32 (512-d) for images + CLIP text queries.

`EMBEDDER=hash` swaps in a dependency-free deterministic fake so the whole stack runs without torch/HF downloads.
"""
from __future__ import annotations

import hashlib
import io
import re
import threading
from pathlib import Path
from typing import Optional, Protocol, Sequence

import numpy as np

from ..config import Settings, get_settings

TEXT_DIM, IMG_DIM = 384, 512


class MLDependencyError(RuntimeError):
    pass


class Embedder(Protocol):
    mode: str
    def embed_texts(self, texts: Sequence[str]) -> np.ndarray: ...
    def embed_images(self, paths: Sequence[Path | str], hints: Optional[Sequence[str]] = None) -> np.ndarray: ...
    def embed_image_bytes(self, data: bytes) -> np.ndarray: ...
    def embed_clip_text(self, query: str) -> np.ndarray: ...


def _norm(v: np.ndarray) -> np.ndarray:
    n = np.linalg.norm(v, axis=-1, keepdims=True)
    return (v / np.where(n == 0, 1, n)).astype(np.float32)


class HashEmbedder:
    """Bag-of-words feature hashing. Deterministic, 0 dependencies. Similarity = lexical overlap (demo only)."""
    mode = "hash"

    @staticmethod
    def _vec(text: str, dim: int) -> np.ndarray:
        v = np.zeros(dim, dtype=np.float32)
        toks = re.findall(r"[a-z0-9]+", text.lower()) or ["_empty_"]
        for t in toks:
            h = int(hashlib.md5(t.encode()).hexdigest(), 16)
            v[h % dim] += 1.0 if (h >> 64) & 1 else -1.0
        return _norm(v)

    def embed_texts(self, texts):
        return np.vstack([self._vec(t, TEXT_DIM) for t in texts])

    def embed_images(self, paths, hints=None):
        hints = hints or [Path(p).stem for p in paths]       # real pixels are not used in hash mode
        return np.vstack([self._vec(h, IMG_DIM) for h in hints])

    def embed_image_bytes(self, data):
        return self._vec(hashlib.md5(data).hexdigest(), IMG_DIM)

    def embed_clip_text(self, query):
        return self._vec(query, IMG_DIM)


class RealEmbedder:
    mode = "real"

    def __init__(self, settings: Settings):
        self.s = settings
        self._lock = threading.Lock()
        self._text = None
        self._clip = None
        self._proc = None

    def _load_text(self):
        with self._lock:
            if self._text is None:
                try:
                    from sentence_transformers import SentenceTransformer
                except ImportError as e:
                    raise MLDependencyError("sentence-transformers missing: pip install -r backend/requirements-ml.txt "
                                            "(or set EMBEDDER=hash)") from e
                self._text = SentenceTransformer(self.s.text_embed_model)
        return self._text

    def _load_clip(self):
        with self._lock:
            if self._clip is None:
                try:
                    import torch  # noqa: F401
                    from transformers import CLIPModel, CLIPProcessor
                except ImportError as e:
                    raise MLDependencyError("torch/transformers missing: pip install -r backend/requirements-ml.txt "
                                            "(or set EMBEDDER=hash)") from e
                self._clip = CLIPModel.from_pretrained(self.s.clip_model).to("cpu").eval()
                self._proc = CLIPProcessor.from_pretrained(self.s.clip_model, use_fast=True)
        return self._clip, self._proc

    def embed_texts(self, texts, batch_size: int = 64):
        m = self._load_text()
        return m.encode(list(texts), batch_size=batch_size, show_progress_bar=False,
                        normalize_embeddings=True).astype(np.float32)

    def _images(self, imgs):
        import torch
        model, proc = self._load_clip()
        with torch.no_grad():
            feats = model.get_image_features(**proc(images=imgs, return_tensors="pt"))
        if not hasattr(feats, "norm"):          # newer transformers may return a model-output object
            feats = feats.pooler_output if hasattr(feats, "pooler_output") else feats[0]
        return _norm(feats.cpu().numpy())

    def embed_images(self, paths, hints=None, batch_size: int = 16):
        from PIL import Image
        out = []
        for i in range(0, len(paths), batch_size):
            imgs = [Image.open(p).convert("RGB") for p in paths[i:i + batch_size]]
            out.append(self._images(imgs))
        return np.vstack(out)

    def embed_image_bytes(self, data):
        from PIL import Image
        return self._images([Image.open(io.BytesIO(data)).convert("RGB")])[0]

    def embed_clip_text(self, query):
        import torch
        model, proc = self._load_clip()
        with torch.no_grad():
            feats = model.get_text_features(**proc(text=[query], return_tensors="pt", padding=True))
        if not hasattr(feats, "norm"):
            feats = feats.pooler_output if hasattr(feats, "pooler_output") else feats[0]
        return _norm(feats.cpu().numpy())[0]


_embedder: Optional[Embedder] = None
_lock = threading.Lock()


def get_embedder(settings: Optional[Settings] = None) -> Embedder:
    global _embedder
    with _lock:
        if _embedder is None:
            s = settings or get_settings()
            _embedder = RealEmbedder(s) if s.embedder == "real" else HashEmbedder()
        return _embedder


def set_embedder(e: Optional[Embedder]) -> None:
    """Test hook / runtime override."""
    global _embedder
    with _lock:
        _embedder = e
