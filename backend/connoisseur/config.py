"""Central configuration. Replaces the hard-coded paths / credentials scattered across the notebooks."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from functools import lru_cache
from pathlib import Path

from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[2]          # repo root
BACKEND_DIR = ROOT / "backend"

load_dotenv(ROOT / ".env")


def _env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


@dataclass(frozen=True)
class Settings:
    # ---- paths ----
    data_dir: Path
    # ---- LLM ----
    llm_provider: str = "mock"
    watsonx_url: str = "https://us-south.ml.cloud.ibm.com"
    watsonx_apikey: str = ""
    watsonx_project_id: str = ""
    watsonx_text_model: str = "ibm/granite-3-8b-instruct"
    watsonx_vision_model: str = "meta-llama/llama-4-maverick-17b-128e-instruct-fp8"
    anthropic_api_key: str = ""
    anthropic_model: str = "claude-sonnet-5-5"
    # ---- embeddings ----
    embedder: str = "hash"                         # "real" | "hash"
    text_embed_model: str = "all-MiniLM-L6-v2"     # 384-d (M2L1)
    clip_model: str = "openai/clip-vit-base-patch32"  # 512-d (M2L1)
    # ---- server ----
    cors_origins: list[str] = field(default_factory=lambda: ["http://localhost:5173"])

    # ---- derived paths ----
    @property
    def raw_dir(self) -> Path: return self.data_dir / "raw"
    @property
    def processed_dir(self) -> Path: return self.data_dir / "processed"
    @property
    def images_dir(self) -> Path: return self.data_dir / "images" / "recipes"
    @property
    def chroma_dir(self) -> Path: return self.data_dir / "chroma"
    @property
    def culinary_map_path(self) -> Path: return self.raw_dir / "California-Culinary-Map.txt"
    @property
    def restaurants_path(self) -> Path: return self.processed_dir / "restaurants.json"
    @property
    def recipes_path(self) -> Path: return self.processed_dir / "recipes.json"
    @property
    def reviews_path(self) -> Path: return self.processed_dir / "reviews.json"
    @property
    def favorites_path(self) -> Path: return self.processed_dir / "favorites.json"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    data_dir = Path(_env("DATA_DIR") or ROOT / "data").expanduser().resolve()
    origins = [o.strip() for o in _env("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
    return Settings(
        data_dir=data_dir,
        llm_provider=_env("LLM_PROVIDER", "mock").lower(),
        watsonx_url=_env("WATSONX_URL", "https://us-south.ml.cloud.ibm.com"),
        watsonx_apikey=_env("WATSONX_APIKEY") or _env("API_KEY"),
        watsonx_project_id=_env("WATSONX_PROJECT_ID") or _env("WATSONX_AI_PROJECT_ID"),
        watsonx_text_model=_env("WATSONX_TEXT_MODEL", "ibm/granite-3-8b-instruct"),
        watsonx_vision_model=_env("WATSONX_VISION_MODEL", "meta-llama/llama-4-maverick-17b-128e-instruct-fp8"),
        anthropic_api_key=_env("ANTHROPIC_API_KEY"),
        anthropic_model=_env("ANTHROPIC_MODEL", "claude-sonnet-5-5"),
        embedder=_env("EMBEDDER", "hash").lower(),
        cors_origins=origins,
    )
