from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, Field


class ExtractRequest(BaseModel):
    paragraph: str = Field(min_length=20, max_length=4000)


class ArticleSearch(BaseModel):
    query: str = Field(min_length=1)
    k: int = Field(5, ge=1, le=50)
    where: Optional[dict[str, Any]] = None          # exact-match metadata filter, e.g. {"cuisine":"Italian","location":"Pasadena"}


class RecipeImageSearch(BaseModel):
    recipe_id: int
    k: int = Field(5, ge=1, le=50)
    where: Optional[dict[str, Any]] = None


class FusionSearch(BaseModel):
    query: str = Field(min_length=1)
    k_text: int = Field(5, ge=0, le=50)
    k_img: int = Field(5, ge=0, le=50)
    w_text: float = Field(0.6, ge=0, le=1)
    w_img: float = Field(0.4, ge=0, le=1)
    where_text: Optional[dict[str, Any]] = None
    where_img: Optional[dict[str, Any]] = None
    top_n: Optional[int] = Field(5, ge=1, le=100)


class ChatMessage(BaseModel):
    role: str = Field(pattern="^(user|assistant)$")
    content: str


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    history: list[ChatMessage] = Field(default_factory=list)
    max_steps: int = Field(10, ge=1, le=15)
    mode: str = Field("react", pattern="^(react|plan_execute|multi_agent)$")


class ApprovalDecision(BaseModel):
    approved: bool


class ToolCallRequest(BaseModel):
    arguments: dict[str, Any] = Field(default_factory=dict)


class ExtractPipelineRequest(BaseModel):
    limit: Optional[int] = Field(None, ge=1)
    merge: bool = True
    workers: int = Field(1, ge=1, le=8)


class CaptionPipelineRequest(BaseModel):
    limit: Optional[int] = Field(None, ge=1)
    force: bool = False


class FetchAssetsRequest(BaseModel):
    assets: list[str] = Field(default_factory=lambda: ["images_zip"])
