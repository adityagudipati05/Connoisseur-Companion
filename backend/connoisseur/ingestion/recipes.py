"""M1L2 Exercise 1 — caption recipe images with a vision LLM and add `image_description` to each recipe."""
from __future__ import annotations

import mimetypes
from pathlib import Path
from typing import Callable, Optional

from ..llm import LLMProvider
from .prompts import recipe_caption_prompts

ProgressFn = Callable[[int, int, str], None]
_EXTS = (".png", ".jpg", ".jpeg", ".webp")


def resolve_image_path(recipe: dict, images_dir: Path) -> Optional[Path]:
    """Id-based lookup only. (The M1L2 helper also fell back to 'same index in the folder listing', which silently
    pairs the wrong image with a recipe when files are missing/sorted lexicographically — we return None instead.)"""
    images_dir = Path(images_dir)
    rid = str(recipe.get("id", "")).strip()
    names = []
    if recipe.get("image_file"):
        names.append(recipe["image_file"])
    for stem in (f"recipe{rid}", f"recipe_{rid}", rid):
        names += [stem + e for e in _EXTS]
    for n in names:
        p = images_dir / n
        if p.is_file():
            return p
    return None


def caption_recipes(
    recipes: list[dict], images_dir: Path, llm: LLMProvider, *, limit: Optional[int] = None, force: bool = False,
    on_progress: Optional[ProgressFn] = None, should_cancel: Optional[Callable[[], bool]] = None,
) -> dict:
    todo = [r for r in recipes if force or not (r.get("image_description") or "").strip()]
    if limit:
        todo = todo[:limit]
    stats = {"total": len(recipes), "attempted": len(todo), "captioned": 0, "missing_image": 0, "errors": 0}
    for i, r in enumerate(todo, 1):
        if should_cancel and should_cancel():
            stats["cancelled"] = True
            break
        path = resolve_image_path(r, images_dir)
        if not path:
            stats["missing_image"] += 1
        else:
            system, prompt = recipe_caption_prompts(r.get("name", "Food"))
            media = mimetypes.guess_type(path.name)[0] or "image/png"
            try:
                r["image_description"] = llm.vision(system, prompt, path.read_bytes(), media, max_tokens=300)
                stats["captioned"] += 1
            except Exception as e:  # noqa: BLE001
                stats["errors"] += 1
                stats.setdefault("last_error", str(e)[:200])
        if on_progress and (i % 5 == 0 or i == len(todo)):
            on_progress(i, len(todo), f"{i}/{len(todo)} recipes")
    return stats
