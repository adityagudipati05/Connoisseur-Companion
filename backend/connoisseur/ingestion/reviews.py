"""M1L2 Exercise 2 — caption user-review images (downloaded from URLs) using the review text as context."""
from __future__ import annotations

import mimetypes
from typing import Callable, Optional

import requests
from tenacity import retry, stop_after_attempt, wait_exponential

from ..llm import LLMProvider
from .prompts import review_caption_prompts

ProgressFn = Callable[[int, int, str], None]


@retry(stop=stop_after_attempt(10), wait=wait_exponential(multiplier=1, min=1, max=10), reraise=True)
def get_data_with_retry(url: str) -> requests.Response:
    """Same retry policy as the notebook: up to 10 tries, exponential back-off 1s..10s."""
    resp = requests.get(url, timeout=5)
    resp.raise_for_status()
    return resp


def caption_reviews(
    reviews: list[dict], llm: LLMProvider, *, limit: Optional[int] = None, force: bool = False,
    fetch: Callable[[str], requests.Response] = get_data_with_retry,
    on_progress: Optional[ProgressFn] = None, should_cancel: Optional[Callable[[], bool]] = None,
) -> dict:
    todo = [r for r in reviews if r.get("images") and (force or not r.get("image_descriptions"))]
    if limit:
        todo = todo[:limit]
    stats = {"total": len(reviews), "attempted": len(todo), "captions": 0, "download_failures": 0, "errors": 0}
    for i, rv in enumerate(todo, 1):
        if should_cancel and should_cancel():
            stats["cancelled"] = True
            break
        caps = []
        for url in rv["images"]:
            try:
                resp = fetch(url)
            except Exception:  # noqa: BLE001
                stats["download_failures"] += 1
                continue
            media = resp.headers.get("content-type", "").split(";")[0] or mimetypes.guess_type(url)[0] or "image/jpeg"
            system, prompt = review_caption_prompts(rv.get("review_text", ""))
            try:
                caps.append(llm.vision(system, prompt, resp.content, media, max_tokens=300))
                stats["captions"] += 1
            except Exception as e:  # noqa: BLE001
                stats["errors"] += 1
                stats.setdefault("last_error", str(e)[:200])
        rv["image_descriptions"] = caps
        if on_progress and (i % 5 == 0 or i == len(todo)):
            on_progress(i, len(todo), f"{i}/{len(todo)} reviews")
    return stats
