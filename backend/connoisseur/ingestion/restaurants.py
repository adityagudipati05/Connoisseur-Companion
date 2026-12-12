"""M1L1 — unstructured paragraphs -> validated structured restaurants (one-shot prompt + validate/auto-repair loop)."""
from __future__ import annotations

import json
import logging
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Callable, Optional

from pydantic import BaseModel, Field, ValidationError

from ..llm import LLMProvider, safe_json_text
from ..schemas import RestaurantDraft
from ..store.normalize import normalize_restaurant
from ..store.repository import RestaurantRepository
from .prompts import json_repair_prompts, restaurant_extraction_prompts

log = logging.getLogger(__name__)
ProgressFn = Callable[[int, int, str], None]


class ExtractedRestaurant(BaseModel):
    """Exact validation schema from M1L1 Exercise 2 Step 3."""
    name: str
    location: str
    type: str
    food_style: str
    rating: Optional[float] = None
    price_range: Optional[int] = None
    signatures: list[str] = Field(default_factory=list)
    vibe: Optional[str] = None
    environment: str
    shortcomings: list[str] = Field(default_factory=list)


class ExtractionError(ValueError):
    def __init__(self, message: str, raw: str = ""):
        super().__init__(message)
        self.raw = raw


def split_paragraphs(text: str, min_chars: int = 60) -> list[str]:
    """M1L1 did `split('\\n\\n')[1:]`, which also fed blank/short chunks to the LLM (-> 'Example Restaurant' junk).
    We drop the markdown title and anything too short to be a restaurant description."""
    paras = [p.strip() for p in text.split("\n\n")]
    return [p for p in paras if len(p) >= min_chars and not p.startswith("#")]


def extract_one(paragraph: str, llm: LLMProvider, *, max_repairs: int = 2) -> ExtractedRestaurant:
    system, user = restaurant_extraction_prompts(paragraph)
    raw = safe_json_text(llm.chat(system, user, max_tokens=600, temperature=0.0))
    last_err = ""
    for attempt in range(max_repairs + 1):
        try:
            return ExtractedRestaurant.model_validate_json(raw)
        except ValidationError as e:
            last_err = e.json()
            if attempt == max_repairs:
                break
            rs, ru = json_repair_prompts(raw, last_err)
            raw = safe_json_text(llm.chat(rs, ru, max_tokens=600, temperature=0.0))
    raise ExtractionError(f"validation failed after {max_repairs} repairs: {last_err[:300]}", raw)


def to_draft(ex: ExtractedRestaurant) -> RestaurantDraft:
    n = normalize_restaurant(ex.model_dump(), source="extracted")
    n.pop("id", None)
    n.pop("source", None)
    return RestaurantDraft(**n)


def extract_draft(paragraph: str, llm: LLMProvider) -> RestaurantDraft:
    return to_draft(extract_one(paragraph, llm))


def run_extraction(
    paragraphs: list[str], llm: LLMProvider, *, workers: int = 1,
    on_progress: Optional[ProgressFn] = None, should_cancel: Optional[Callable[[], bool]] = None,
) -> tuple[list[RestaurantDraft], list[dict]]:
    drafts: list[Optional[RestaurantDraft]] = [None] * len(paragraphs)
    failures: list[dict] = []
    done = 0

    def work(i: int):
        if should_cancel and should_cancel():
            return i, None, "cancelled"
        try:
            return i, extract_draft(paragraphs[i], llm), None
        except Exception as e:  # noqa: BLE001  (one bad paragraph must not kill a 20-minute run)
            return i, None, str(e)

    with ThreadPoolExecutor(max_workers=max(1, workers)) as ex:
        for i, draft, err in ex.map(work, range(len(paragraphs))):
            done += 1
            if draft:
                drafts[i] = draft
            else:
                failures.append({"index": i, "error": err, "excerpt": paragraphs[i][:120]})
            if on_progress and (done % 5 == 0 or done == len(paragraphs)):
                on_progress(done, len(paragraphs), f"{done}/{len(paragraphs)} paragraphs processed")
    return [d for d in drafts if d], failures


def run_pipeline(
    culinary_map: Path, llm: LLMProvider, repo: RestaurantRepository, extracted_out: Path, *,
    limit: Optional[int] = None, merge: bool = True, workers: int = 1,
    on_progress: Optional[ProgressFn] = None, should_cancel: Optional[Callable[[], bool]] = None,
) -> dict:
    text = Path(culinary_map).read_text(encoding="utf-8")
    paras = split_paragraphs(text)
    if limit:
        paras = paras[:limit]
    drafts, failures = run_extraction(paras, llm, workers=workers, on_progress=on_progress, should_cancel=should_cancel)
    extracted_out.parent.mkdir(parents=True, exist_ok=True)
    extracted_out.write_text(json.dumps([d.model_dump() for d in drafts], indent=2, ensure_ascii=False), encoding="utf-8")
    added = repo.add_many(drafts, source="extracted") if merge else []
    return {"paragraphs": len(paras), "extracted": len(drafts), "failed": len(failures),
            "merged_new": len(added), "failures": failures[:20], "output": str(extracted_out)}
