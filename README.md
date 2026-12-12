# Connoisseur Companion

The notebooks/labs of the *IBM RAG & Agentic AI* certificate unified into one codebase: **structured extraction → multimodal
indexing → fused retrieval → MCP server/client → agentic chat**, served by a FastAPI backend for a **React** UI (Gradio removed).

```
backend/connoisseur/
  config.py schemas.py
  llm/          watsonx · anthropic · mock providers (one interface)         M1/M4
  ingestion/    extraction, recipe + review captioning, asset download        M1L1, M1L2
  store/        normalisation, JSON repositories (CRUD, backups)              M1L3
  retrieval/    embeddings, Chroma index, search, fusion                      M2L1-3
  mcpkit/       FastMCP server, client (roots/sampling), ReAct host           M4L1-3
  api/          FastAPI (REST + SSE), jobs                                    replaces Gradio
  cli/          `python -m connoisseur.cli …`                                 M1L3 menu etc.
data/{raw,processed,images,chroma}   scripts/   docs/   frontend/   backend/tests/
```

## Agentic features
Three agent modes over the MCP tools (`mode` on `/api/chat/stream`): **ReAct**, **Plan & Execute** (planner → executor steps → synthesiser),
**Multi-agent crew** (researcher → critic → writer). Write actions (`save_favorite`) pause for **human approval**
(`approval_request` event + `POST /api/chat/approvals/{id}`), and approved saves persist as long-term **memory**
(`/api/favorites`). Implemented natively on the provider interface — no LangGraph/CrewAI/AG2/BeeAI dependency (those course
frameworks are not in the shipped labs; the patterns are reproduced, not the libraries).

## Quick start (no API keys needed)
```bash
cp .env.example .env                       # defaults: LLM_PROVIDER=mock, EMBEDDER=hash
cd backend && python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
pytest -q                                  # 20 tests
uvicorn connoisseur.api.main:app --reload --port 8000    # docs at /docs
```
Then build the UI: give `docs/ANTIGRAVITY_PROMPT.md` to Antigravity.

## Real models
| Want | Do |
|---|---|
| watsonx LLM | `pip install -r requirements-llm.txt`; set `LLM_PROVIDER=watsonx`, `WATSONX_APIKEY`, `WATSONX_PROJECT_ID` |
| Claude | set `LLM_PROVIDER=anthropic`, `ANTHROPIC_API_KEY` |
| Real embeddings | install CPU torch, `pip install -r requirements-ml.txt`, set `EMBEDDER=real`, rebuild index |
| Recipe images | `python -m connoisseur.cli fetch-assets images_zip` (run from `backend/`) then build the index |
| Fresh extraction | `python -m connoisseur.cli extract` (210 paragraphs → many LLM calls) |

Changing `EMBEDDER` requires rebuilding the index (`POST /api/index/build`). `hash` mode is for UI development only:
its similarity is lexical, not semantic, and image-to-image results are meaningless.

**Status of live integrations:** watsonx/Anthropic providers, real embedders and the network downloads are written to the
labs' APIs but were **not exercised against live services** here; everything else is covered by the tests (mock LLM, hash embedder).
See `docs/NOTEBOOK_MAP.md` for what changed and why.
