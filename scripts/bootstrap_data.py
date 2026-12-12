#!/usr/bin/env python
"""Rebuild data/processed/*.json from the raw notebook outputs in data/raw/. Safe to re-run (overwrites)."""
import json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
from connoisseur.config import get_settings          # noqa: E402
from connoisseur.store.bootstrap import bootstrap    # noqa: E402

s = get_settings()
report = bootstrap(
    raw_full=s.raw_dir / "restaurants_m1l1_full.json",
    raw_curated=s.raw_dir / "restaurants_m4_curated.json",
    raw_recipes=s.raw_dir / "recipes_m1l2_augmented.json",
    raw_reviews=s.raw_dir / "reviews_m4_curated.json",
    out_dir=s.processed_dir,
)
print(json.dumps(report, indent=2))
