"""Fetch the course's public datasets (URLs taken verbatim from the M1L1 / M1L2 / M2L1 notebooks)."""
from __future__ import annotations

import shutil
import tempfile
import zipfile
from pathlib import Path
from typing import Callable, Optional

import requests

from ..config import Settings

BASE = "https://cf-courses-data.s3.us.cloud-object-storage.appdomain.cloud"
ASSETS = {
    "culinary_map": (f"{BASE}/1r_mM6ZPYNxcFv65QkzubA/California-Culinary-Map.txt", "California-Culinary-Map.txt"),
    "recipes_raw": (f"{BASE}/hpTjb6liKBLVHQK0UgMi5A/Recipes.json", "Recipes.json"),
    "reviews_raw": (f"{BASE}/fQUs9wQ6aB6ts6fmkD2V2w/Synthetic-User-Reviews.json", "Synthetic-User-Reviews.json"),
    "images_zip": (f"{BASE}/5_Rr6ohviItzucyWk6nkrw/synthetic-recipe-images.zip", "synthetic-recipe-images.zip"),
}
IMG_EXT = {".png", ".jpg", ".jpeg", ".webp"}
ProgressFn = Callable[[int, int, str], None]


def download(url: str, dest: Path, timeout: int = 60) -> Path:
    dest.parent.mkdir(parents=True, exist_ok=True)
    with requests.get(url, stream=True, timeout=timeout) as r:
        r.raise_for_status()
        with tempfile.NamedTemporaryFile(delete=False, dir=dest.parent) as tmp:
            for chunk in r.iter_content(1 << 16):
                tmp.write(chunk)
    Path(tmp.name).replace(dest)
    return dest


def extract_images(zip_path: Path, images_dir: Path) -> int:
    """Flatten every image in the zip into images_dir by *basename* (also avoids zip path traversal)."""
    images_dir.mkdir(parents=True, exist_ok=True)
    n = 0
    with zipfile.ZipFile(zip_path) as z:
        for info in z.infolist():
            name = Path(info.filename).name
            if info.is_dir() or Path(name).suffix.lower() not in IMG_EXT or name.startswith("."):
                continue
            with z.open(info) as src, open(images_dir / name, "wb") as dst:
                shutil.copyfileobj(src, dst)
            n += 1
    return n


def fetch_assets(settings: Settings, which: list[str], on_progress: Optional[ProgressFn] = None) -> dict:
    out: dict = {}
    for i, key in enumerate(which, 1):
        url, fname = ASSETS[key]
        dest = settings.raw_dir / fname
        download(url, dest)
        out[key] = str(dest)
        if key == "images_zip":
            out["images_extracted"] = extract_images(dest, settings.images_dir)
        if on_progress:
            on_progress(i, len(which), f"downloaded {key}")
    return out


def images_status(settings: Settings, recipe_ids: list[int]) -> dict:
    present = [i for i in recipe_ids if any((settings.images_dir / f"recipe{i}{e}").is_file() for e in IMG_EXT)]
    return {"expected": len(recipe_ids), "present": len(present),
            "missing_ids": [i for i in recipe_ids if i not in set(present)][:20]}
