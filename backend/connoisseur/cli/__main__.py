"""python -m connoisseur.cli <command>   (run from backend/)"""
from __future__ import annotations

import argparse
import asyncio
import json
import sys

from ..config import get_settings
from ..ingestion import assets, recipes as rec_mod, restaurants as rest_mod
from ..llm import build_provider
from ..retrieval import RetrievalService, build_index, get_embedder
from ..store.repository import RecipeRepository, RestaurantRepository


def main(argv=None) -> int:
    p = argparse.ArgumentParser(prog="connoisseur")
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("manage", help="interactive restaurant DB menu (M1L3)")
    e = sub.add_parser("extract", help="M1L1 pipeline: culinary map text -> structured restaurants")
    e.add_argument("--limit", type=int)
    e.add_argument("--workers", type=int, default=1)
    c = sub.add_parser("caption-recipes", help="M1L2 ex.1")
    c.add_argument("--limit", type=int)
    c.add_argument("--force", action="store_true")
    sub.add_parser("build-index", help="M2L1: build Chroma collections")
    s = sub.add_parser("search", help="M2L2/M2L3 fused search")
    s.add_argument("query")
    s.add_argument("--w-text", type=float, default=0.6)
    s.add_argument("--w-img", type=float, default=0.4)
    f = sub.add_parser("fetch-assets", help="download course datasets / recipe images")
    f.add_argument("assets", nargs="*", default=["images_zip"], choices=sorted(assets.ASSETS))
    sub.add_parser("mcp-demo", help="M4L2: list tools/resources and call each tool through MCP")
    a = p.parse_args(argv)
    st = get_settings()

    if a.cmd == "manage":
        from .manage import manage_restaurants
        manage_restaurants(RestaurantRepository(st.restaurants_path), build_provider(st))
    elif a.cmd == "extract":
        out = rest_mod.run_pipeline(st.culinary_map_path, build_provider(st), RestaurantRepository(st.restaurants_path),
                                    st.processed_dir / "restaurants_extracted.json", limit=a.limit, workers=a.workers,
                                    on_progress=lambda d, t, m: print(m))
        print(json.dumps(out, indent=2))
    elif a.cmd == "caption-recipes":
        repo = RecipeRepository(st.recipes_path, st.images_dir)
        recs = [r.model_dump() for r in repo.all()]
        print(rec_mod.caption_recipes(recs, st.images_dir, build_provider(st), limit=a.limit, force=a.force,
                                      on_progress=lambda d, t, m: print(m)))
        repo.save_all(recs)
    elif a.cmd == "build-index":
        print(build_index(st, get_embedder(st), RestaurantRepository(st.restaurants_path).all(),
                          RecipeRepository(st.recipes_path, st.images_dir).all(), on_progress=lambda d, t, m: print(m)))
    elif a.cmd == "search":
        for r in RetrievalService(st).fuse(a.query, w_text=a.w_text, w_img=a.w_img):
            print(f"{r['fused']:.3f} [{r['modality']}] {r['name']} — {r['snippet'][:80]}")
    elif a.cmd == "fetch-assets":
        print(assets.fetch_assets(st, a.assets, lambda d, t, m: print(m)))
    elif a.cmd == "mcp-demo":
        from ..mcpkit.host import McpHost

        async def demo():
            h = McpHost(st, lambda: build_provider(st), keep_alive=False)
            await h.start()
            try:
                print("tools:", [t["name"] for t in await h.list_tools()])
                print("resources:", [r["uri"] for r in await h.list_resources()], "roots:", h.roots())
                for name, args in (("get_restaurant_info", {"restaurant_name": "Iron"}),
                                   ("recommend_by_vibe", {"vibe": "moody"}), ("get_review", {"restaurant_name": "Iron"})):
                    parsed, _, err = await h.call_tool(name, args)
                    print(f"\n{name}({args}) error={err}\n{json.dumps(parsed, indent=1)[:600]}")
            finally:
                await h.stop()
        asyncio.run(demo())
    return 0


if __name__ == "__main__":
    sys.exit(main())
