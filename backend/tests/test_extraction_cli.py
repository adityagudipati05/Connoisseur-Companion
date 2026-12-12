import json

from connoisseur.cli.manage import manage_restaurants
from connoisseur.ingestion.restaurants import ExtractionError, extract_one, split_paragraphs
from connoisseur.llm.base import LLMProvider
from connoisseur.llm.mock import MockProvider
from connoisseur.store.repository import RestaurantRepository
import pytest

GOOD = {"name": "X", "location": "L", "type": "t", "food_style": "f", "rating": 4.0, "price_range": 2,
        "signatures": [], "vibe": None, "environment": "e", "shortcomings": []}


class Scripted(MockProvider):
    def __init__(self, replies):
        self.replies, self.calls = list(replies), []

    def chat(self, system, prompt, **kw):
        self.calls.append(system[:20])
        return self.replies.pop(0)


def test_split_paragraphs_drops_title_and_blanks():
    text = "### Title\n\n" + ("A" * 100) + "\n\n\n\n short \n\n" + ("B" * 80)
    assert len(split_paragraphs(text)) == 2


def test_repair_loop_recovers():
    bad = json.dumps({**GOOD, "rating": "four"})
    llm = Scripted(["```json\n" + bad + "\n```", json.dumps(GOOD)])
    assert extract_one("p" * 100, llm).name == "X" and len(llm.calls) == 2


def test_repair_loop_gives_up():
    llm = Scripted(["not json"] * 5)
    with pytest.raises(ExtractionError):
        extract_one("p" * 100, llm, max_repairs=2)
    assert len(llm.calls) == 3


def _run(repo, inputs, llm=None):
    it = iter(inputs)
    out = []
    manage_restaurants(repo, llm, input_fn=lambda _: next(it), print_fn=lambda *a: out.append(" ".join(map(str, a))))
    return "\n".join(out)


def test_cli_add_then_delete_and_cancel(settings):          # ports the two unittest cases from M1L3
    repo = RestaurantRepository(settings.restaurants_path)
    n = len(repo.all())
    para = "Down in **Santa Monica**, **Copper Sprout** is a **cozy** **bistro** serving **Appalachian**. **4.1/5** Price range: $$"
    out = _run(repo, ["3", "yes", para, "6"], MockProvider())
    assert "✅ Restaurant added." in out and len(repo.all()) == n + 1
    out = _run(repo, ["5", "no", "6"])
    assert "Operation cancelled." in out and len(repo.all()) == n + 1
    new_idx = [r.name for r in repo.all()].index(next(r.name for r in repo.all() if r.source == "user"))
    # delete via index in repo.all() order (menu lists in file order)
    out = _run(repo, ["5", "yes", str(new_idx), "6"])
    assert "✅ Record deleted." in out and len(repo.all()) == n
