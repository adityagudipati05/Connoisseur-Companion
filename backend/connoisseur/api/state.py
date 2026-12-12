from __future__ import annotations

from typing import Optional

from ..config import Settings
from ..llm import LLMProvider, build_provider, provider_configured
from ..mcpkit.host import McpHost
from ..retrieval import RetrievalService
from ..store.repository import FavoritesRepository, RecipeRepository, RestaurantRepository, ReviewRepository
from .jobs import JobManager


class AppState:
    def __init__(self, settings: Settings, host_transport=None, enable_mcp: bool = True):
        self.settings = settings
        self.restaurants = RestaurantRepository(settings.restaurants_path)
        self.reviews = ReviewRepository(settings.reviews_path)
        self.recipes = RecipeRepository(settings.recipes_path, settings.images_dir)
        self.favorites = FavoritesRepository(settings.favorites_path)
        self.jobs = JobManager()
        self._provider: Optional[LLMProvider] = None
        self.retrieval = RetrievalService(settings)
        self.enable_mcp = enable_mcp
        self.host = McpHost(settings, self.llm, transport=host_transport, keep_alive=False)

    def llm(self) -> LLMProvider:
        if self._provider is None:
            self._provider = build_provider(self.settings)
        return self._provider

    def llm_configured(self) -> bool:
        return provider_configured(self.settings)
