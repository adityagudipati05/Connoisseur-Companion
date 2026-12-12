import json

from connoisseur.schemas import RestaurantDraft, RestaurantPatch
from connoisseur.store.bootstrap import merge_restaurants
from connoisseur.store.normalize import detect_schema, is_placeholder, normalize_restaurant, parse_price
from connoisseur.store.repository import RestaurantRepository


def test_parse_price():
    assert parse_price("$$$") == 3 and parse_price(2) == 2 and parse_price("4") == 4
    assert parse_price(0) is None and parse_price("n/a") is None and parse_price(9) is None


def test_schema_detection_and_normalisation():
    full = {"name": "A", "location": "X", "type": "t", "food_style": "Thai", "signatures": ["a"], "vibe": "cozy",
            "itemId": 7, "price_range": 2}
    cur = {"name": "B", "neighborhood": "Y", "cuisine": "Baja", "signature_dish": "tacos and ceviche", "vibes": ["v"],
           "price_range": "$$$"}
    cli = {"id": 1, "name": "C", "city": "Z", "ambience": "quiet", "signature_dishes": ["s"], "price_range": "$"}
    assert [detect_schema(x) for x in (full, cur, cli)] == ["full", "curated", "cli"]
    nf, nc, nl = (normalize_restaurant(x) for x in (full, cur, cli))
    assert nf["id"] == 7 and nf["cuisine"] == "Thai" and nf["vibes"] == ["cozy"]
    assert nc["location"] == "Y" and nc["signatures"] == ["tacos", "ceviche"] and nc["price_range"] == 3
    assert nl["location"] == "Z" and nl["vibes"] == ["quiet"]
    assert detect_schema(nf) == "canonical" and normalize_restaurant(nf)["id"] == 7      # idempotent


def test_placeholders_dropped():
    assert is_placeholder({"name": "Example Restaurant", "location": "x"})
    assert is_placeholder({"name": "", "location": "x"})
    assert is_placeholder({"name": "Real", "location": "City, State"})
    assert is_placeholder({"name": "name", "location": "location", "type": "type", "vibe": "vibe"})
    assert not is_placeholder({"name": "Sakura Garden", "location": "Little Tokyo"})


def test_merge_dedupes_and_unique_ids():
    full = [{"name": "Dup", "location": "L", "food_style": "x", "itemId": 5}, {"name": "dup", "location": "L", "food_style": "y", "itemId": 5},
            {"name": "", "location": "L", "itemId": 6}]
    cur = [{"name": "Other", "neighborhood": "N", "vibes": []}]
    out, rep = merge_restaurants(full, cur)
    assert len(out) == 2 and rep["dropped_placeholder"] == 1 and rep["dropped_duplicate"] == 1
    assert len({r["id"] for r in out}) == 2


def test_shipped_data_is_clean(settings):
    items = RestaurantRepository(settings.restaurants_path).all()
    assert len(items) > 80
    assert all(r.name and r.name.lower() not in {"example restaurant", "restaurant name"} for r in items)
    assert len({r.id for r in items}) == len(items) and len({r.name.lower() for r in items}) == len(items)


def test_repository_crud_backup_and_ids(settings):
    repo = RestaurantRepository(settings.restaurants_path)
    n0 = len(repo.all())
    a = repo.add(RestaurantDraft(name="Test Cafe", location="Pasadena", rating=4.1))
    bak = settings.restaurants_path.with_name("restaurants.json.bak")
    assert bak.exists() and len(json.loads(bak.read_text())) == n0          # backup = state BEFORE the write
    assert repo.delete(a.id)
    b = repo.add(RestaurantDraft(name="Another"))
    assert len({r.id for r in repo.all()}) == n0 + 1                          # no id collision after delete+add
    up = repo.update(b.id, RestaurantPatch(rating=3.3, vibes=["calm"]))
    assert up.rating == 3.3 and up.vibes == ["calm"] and up.name == "Another"
    assert repo.update(99999999, RestaurantPatch(rating=1)) is None and not repo.delete(99999999)


def test_list_filters(settings):
    repo = RestaurantRepository(settings.restaurants_path)
    items, total = repo.list(q="moody", limit=5)
    assert total >= 1 and all("moody" in " ".join([r.name, r.location or "", r.type or "", r.cuisine or "", *r.vibes,
                                                   *r.signatures, r.description or "", r.environment or ""]).lower()
                              for r in items)
    top, _ = repo.list(sort="rating", limit=3)
    assert [r.rating for r in top] == sorted([r.rating for r in top], reverse=True)
    assert repo.facets()["cuisines"]
