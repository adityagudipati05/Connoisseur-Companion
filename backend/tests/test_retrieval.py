import numpy as np

from connoisseur.retrieval import RetrievalService, build_index, fuse_rows, minmax, to_chroma_where
from connoisseur.retrieval.embeddings import get_embedder
from connoisseur.store.repository import RecipeRepository, RestaurantRepository


def _build(settings):
    return build_index(settings, get_embedder(settings), RestaurantRepository(settings.restaurants_path).all(),
                       RecipeRepository(settings.recipes_path, settings.images_dir).all())


def test_where_builder():
    assert to_chroma_where(None) is None and to_chroma_where({"a": None}) is None
    assert to_chroma_where({"a": 1}) == {"a": 1}
    assert to_chroma_where({"a": 1, "b": 2}) == {"$and": [{"a": 1}, {"b": 2}]}


def test_minmax_and_fusion_math():
    assert list(minmax([1, 1])) == [1, 1] and list(minmax([0, 5, 10])) == [0, 0.5, 1]
    t = [{"similarity": 0.9, "id": "a"}, {"similarity": 0.5, "id": "b"}]
    i = [{"similarity": 0.2, "id": "c"}]
    rows = fuse_rows(t, i, 0.6, 0.4, None)
    assert [r["id"] for r in rows] == ["a", "c", "b"] and abs(rows[0]["fused"] - 0.6) < 1e-6
    assert [r["id"] for r in fuse_rows(t, i, 0.3, 0.7, 1)] == ["c"]


def test_index_and_search(settings):
    rep = _build(settings)
    assert rep["articles"] > 80 and rep["images"] == 4 and rep["images_skipped_missing_file"] == 105
    svc = RetrievalService(settings)
    hits = svc.retrieve_articles("Gilded Artichoke bohemian greenhouse", k=3)
    assert hits[0]["name"] == "The Gilded Artichoke" and 0.0 <= hits[0]["similarity"] <= 1.0   # cosine space
    loc = hits[0]["location"]
    two = svc.retrieve_articles("restaurant", k=50, where={"location": loc, "source": "restaurant"})
    assert two and all(h["location"] == loc for h in two)                                      # multi-key filter works
    # recipe pairing is by id (recipe10.png is recipe 10, not the 2nd lexicographic file)
    imgs = svc.retrieve_images_by_text("anything", k=10)
    assert {h["recipe_id"] for h in imgs} == {1, 2, 3, 10}
    assert all(h["image_url"].endswith(f"recipe{h['recipe_id']}.png") for h in imgs)
    sim = svc.retrieve_images_by_recipe(1, k=3)
    assert 1 not in [h["recipe_id"] for h in sim]
    fused = svc.fuse("cozy noodles", top_n=6)
    assert fused == sorted(fused, key=lambda r: r["fused"], reverse=True)
