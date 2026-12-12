# Notebook → module map

| Original | Now lives in | Notes |
|---|---|---|
| **M1L1** extract structured JSON | `ingestion/prompts.py`, `ingestion/restaurants.py` | Same one-shot prompt, pydantic validation, LLM auto-repair loop. Paragraphs < 60 chars / the title are skipped. |
| **M1L2** (both notebooks) caption images | `ingestion/recipes.py`, `ingestion/reviews.py` | Retry policy (10×, exp. back-off) kept. Image lookup is **by recipe id only**. |
| **M1L3** CLI | `cli/manage.py`, `store/repository.py` | Menu unchanged; unit tests ported to `tests/test_extraction_cli.py`. |
| **M2L1** vector index | `retrieval/embeddings.py`, `retrieval/index.py` | Chroma used directly (no LangChain). |
| **M2L2** similarity + filters | `retrieval/search.py` | Multi-key filters supported. |
| **M2L3** fusion | `retrieval/search.py::fuse_rows` | Math identical (min-max per modality, weighted sum). |
| **M4L1** MCP server | `mcpkit/server.py` | + `semantic_search` tool (exposes M2 to the agent). |
| **M4L2** MCP client | `mcpkit/client.py` | roots + sampling kept; sampling now uses the configured provider. |
| **M4L3** Gradio host | `mcpkit/host.py` + `api/main.py` | ReAct loop → async event stream (SSE). **Gradio removed**; UI = React. |
| *(new)* agentic layer | `mcpkit/host.py` | Plan-&-Execute and multi-agent modes, approval gate, `save_favorite`/`list_favorites` memory. Not in the zip's labs; added for the UI. |
| `*.json`, `*.txt` | `data/raw/` → `data/processed/` | `scripts/bootstrap_data.py` |

## Bugs found in the originals and fixed

1. **M2L1 mis-pairs images and recipes.** `zip(sorted(glob(*.png)), recipes)` sorts `recipe1, recipe10, recipe100…` lexicographically, so 108 of 109 images got another recipe's name/cuisine metadata. Now paired by id.
2. **M1L3 backup is useless.** `.bak` was copied *after* saving, so it always equalled the new file. Now copied before the write.
3. **M1L3 id collisions.** `1000000 + len(data) + 1` repeats after any delete. Now `max(id)+1`.
4. **M2 distance metric.** Chroma defaulted to L2, then `1 - distance` was treated as cosine. Collections are now cosine.
5. **Multi-key `where` filters crash Chroma** (needs `$and`). Handled in `to_chroma_where`.
6. **MCP server KeyErrors.** It read `neighborhood`/`vibes`/`restaurant_name`, which only exist in one of three schemas.
7. **Dependency conflict.** M2L1 pins `langchain==0.3.27` (needs `langchain-core<1`), M4L3 pins `langchain-core==1.2.18`. LangChain is gone from the unified stack.
8. **M1L1 output is polluted.** Of 125 shipped records, 37 are template echoes ("Example Restaurant", "City, State", empty names) and 11 more duplicate names. Cleaned data = 97 records (20 curated MCP + 77 from M1L1).
9. **Embedded text was thin** (name/cuisine/location only); now includes vibe, environment, signature dishes.

## Schema unification
Three restaurant schemas (M1L1 `food_style/vibe/signatures`, M1L3 `city/ambience/signature_dishes`, M4 `neighborhood/vibes/signature_dish`) → one canonical `Restaurant` (`schemas.py`). `store/normalize.py` converts any of them.

## Not reproducible from the zip
* The recipe **images** (gitignored upstream): `python -m connoisseur.cli fetch-assets images_zip`.
* `Synthetic-User-Reviews.json` (the full review set): `fetch-assets reviews_raw`. Only the 10 curated reviews shipped.
* The shipped M1L1 JSON isn't a faithful run of the notebook (the raw text has 210 restaurant paragraphs; the JSON has 125 messy rows). Regenerate with `python -m connoisseur.cli extract` (needs a real LLM).
* **watsonx**: the labs authenticated implicitly inside the Skills Network sandbox. Outside it you need `WATSONX_APIKEY` + `WATSONX_PROJECT_ID`.
