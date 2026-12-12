import shutil
from pathlib import Path

import pytest
from PIL import Image

from connoisseur.config import ROOT, Settings, get_settings
from connoisseur.retrieval import set_embedder
from connoisseur.retrieval.embeddings import HashEmbedder


@pytest.fixture()
def settings(tmp_path, monkeypatch) -> Settings:
    """Isolated copy of data/ with a few fake recipe images; hash embedder; mock LLM."""
    data = tmp_path / "data"
    shutil.copytree(ROOT / "data", data, ignore=shutil.ignore_patterns("chroma", "images"))
    (data / "images" / "recipes").mkdir(parents=True)
    for i in (1, 2, 3, 10):
        Image.new("RGB", (32, 32), (i * 20, 90, 120)).save(data / "images" / "recipes" / f"recipe{i}.png")
    monkeypatch.setenv("DATA_DIR", str(data))
    monkeypatch.setenv("LLM_PROVIDER", "mock")
    monkeypatch.setenv("EMBEDDER", "hash")
    get_settings.cache_clear()
    set_embedder(HashEmbedder())
    yield get_settings()
    get_settings.cache_clear()
    set_embedder(None)
