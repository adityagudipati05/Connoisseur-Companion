"""Canonical data models shared by every layer (API, MCP server, ingestion, retrieval).

The notebooks used three incompatible restaurant schemas:
  * M1L1 / M2   : name, location, type, food_style, signatures[], vibe, environment, shortcomings[], itemId
  * M1L3 (CLI) : id, name, city, cuisine, ambience, signature_dishes[], price_range "$$"
  * M4 (MCP)    : name, neighborhood, cuisine, signature_dish, vibes[], price_range "$$", description
`Restaurant` below is the single canonical form; `store/normalize.py` converts all three into it.
"""
from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator


class RestaurantDraft(BaseModel):
    """Writable restaurant fields (no id/source) — used for create + as the LLM extraction target."""
    model_config = ConfigDict(extra="ignore")

    name: str = Field(min_length=1)
    location: Optional[str] = None
    type: Optional[str] = None
    cuisine: Optional[str] = None
    rating: Optional[float] = Field(default=None, ge=0, le=5)
    price_range: Optional[int] = Field(default=None, ge=1, le=4)
    signatures: list[str] = Field(default_factory=list)
    vibes: list[str] = Field(default_factory=list)
    environment: Optional[str] = None
    description: Optional[str] = None
    shortcomings: list[str] = Field(default_factory=list)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("name must not be empty")
        return v


class Restaurant(RestaurantDraft):
    id: int
    source: str = "user"          # "full" | "curated" | "extracted" | "user"

    @property
    def price_symbols(self) -> str:
        return "$" * self.price_range if self.price_range else ""

    def public(self) -> dict:
        d = self.model_dump()
        d["price_symbols"] = self.price_symbols
        return d


class RestaurantPatch(BaseModel):
    """Partial update — only provided fields change."""
    model_config = ConfigDict(extra="ignore")

    name: Optional[str] = None
    location: Optional[str] = None
    type: Optional[str] = None
    cuisine: Optional[str] = None
    rating: Optional[float] = Field(default=None, ge=0, le=5)
    price_range: Optional[int] = Field(default=None, ge=1, le=4)
    signatures: Optional[list[str]] = None
    vibes: Optional[list[str]] = None
    environment: Optional[str] = None
    description: Optional[str] = None
    shortcomings: Optional[list[str]] = None


class Review(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int
    restaurant_id: Optional[int] = None
    restaurant_name: Optional[str] = None
    reviewer: Optional[str] = None
    rating: Optional[float] = None
    review_text: str = ""
    visit_date: Optional[str] = None
    images: list[str] = Field(default_factory=list)              # source image URLs (M1L2 Ex.2)
    image_descriptions: list[str] = Field(default_factory=list)  # VLM captions


class Recipe(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: int
    name: str
    cuisine: Optional[str] = None
    servings: Optional[int] = None
    prep_time: Optional[str] = None
    cook_time: Optional[str] = None
    total_time: Optional[str] = None
    ingredients: list[str] = Field(default_factory=list)
    directions: list[str] = Field(default_factory=list)
    image_file: Optional[str] = None            # e.g. "recipe12.png" (file lives in data/images/recipes)
    image_description: Optional[str] = None     # VLM caption (M1L2 Ex.1)

    def public(self, image_present: bool = True) -> dict:
        d = self.model_dump()
        d["image_url"] = f"/media/recipes/{self.image_file}" if (self.image_file and image_present) else None
        return d
