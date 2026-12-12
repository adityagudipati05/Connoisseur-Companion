# Connoisseur Companion

An AI restaurant-discovery assistant for California. You can chat with an **agent** that looks things up in a restaurant
knowledge base, search it by meaning across **text and food photos**, and manage the data through a React UI.

It is built from the labs of the *IBM RAG and Agentic AI Professional Certificate* (structured extraction, multimodal
retrieval, Model Context Protocol), unified into one codebase and extended with additional agentic features.

---

## 1. What the application does

| Capability | What you can do |
|---|---|
| **Agent chat** | Ask "find me a moody spot in DTLA", "tell me about Sakura Garden", "save Iron & Embers to my favourites". The agent decides which tools to call, shows each step, and answers. |
| **Multimodal search** | Natural-language search over restaurant descriptions *and* recipe images, fused into one ranked list. Filter by cuisine / location, tune the text-vs-image weight, or search by similar image. |
| **Restaurant database** | Browse, filter, add, edit and delete restaurants. Paste a free-text description and an LLM turns it into a structured record for you to review. |
| **Data pipelines** | Extract structured restaurants from raw text, caption recipe and review images with a vision model, build the vector index, download course assets. Runs as background jobs with progress. |
| **MCP inspector** | See the tools and resources the agent can use, and call any tool manually. |

## 2. Architecture

```
┌────────────────────────┐   REST + SSE    ┌──────────────────────────────────────────────┐
│ React UI (.jsx)        │ ─────────────▶ │ FastAPI backend                               │
│ chat · restaurants ·   │ ◀───────────── │  ├─ Agent host (ReAct / Plan&Execute / Crew)  │
│ search · pipelines ·   │   live events   │  ├─ LLM provider layer (watsonx|Claude|mock) │
│ MCP inspector          │                 │  ├─ Retrieval (Chroma, MiniLM, CLIP, fusion) │
└────────────────────────┘                 │  ├─ Ingestion pipelines (jobs)               │
                                           │  └─ JSON repositories (restaurants, reviews, │
                                           │      recipes, favourites)                    │
                                           └───────────────┬──────────────────────────────┘
                                                           │ MCP over stdio
                                           ┌───────────────▼──────────────┐
                                           │ MCP server (FastMCP)         │
                                           │ 6 tools + 1 resource         │
                                           └──────────────────────────────┘
```

## 3. RAG components

Retrieval-Augmented Generation here means: *find relevant knowledge first, then let the LLM answer from it.*

| Component | What it is | Where |
|---|---|---|
| **Structured knowledge base** | Unstructured restaurant text is converted by an LLM into validated JSON (one-shot prompt, schema validation, automatic LLM repair loop). | `ingestion/restaurants.py`, `ingestion/prompts.py` |
| **Multimodal enrichment** | A vision LLM captions recipe and review photos so images become searchable text. | `ingestion/recipes.py`, `ingestion/reviews.py` |
| **Text embeddings** | `all-MiniLM-L6-v2`, 384-d, for restaurant documents (name, cuisine, vibe, environment, signature dishes). | `retrieval/embeddings.py` |
| **Image embeddings** | CLIP ViT-B/32, 512-d, for recipe images; the CLIP text tower embeds text queries into the same image space. | `retrieval/embeddings.py` |
| **Vector database** | ChromaDB, two persistent collections (`restaurant_articles`, `food_images`), cosine distance. | `retrieval/index.py` |
| **Similarity retrieval + metadata filtering** | Top-k nearest neighbours with exact-match filters (e.g. cuisine + location). | `retrieval/search.py` |
| **Multimodal fusion & re-ranking** | Per-modality min-max score normalisation, then weighted sum (default 0.6 text / 0.4 image) into a single ranked list. | `retrieval/search.py` |
| **Retrieval as the agent's knowledge source** | The `semantic_search` tool feeds fused results to the agent, which writes the final grounded answer. Keyword retrieval over the raw culinary-map text (`recommend_by_vibe`) complements it. | `mcpkit/server.py` |

## 4. Agentic AI components

| Component | What it is | Where |
|---|---|---|
| **Tool calling (function calling)** | The LLM is given tool schemas discovered at runtime and chooses which to call and with what arguments. | `mcpkit/host.py` |
| **ReAct loop** | Reason → call tool → observe result → repeat until the model can answer (max-step guarded). | `mcpkit/host.py` (`mode=react`) |
| **Plan & Execute** | A *planner* agent drafts 1–4 steps, an *executor* runs each step with tools, a *synthesiser* writes the answer. | `mode=plan_execute` |
| **Multi-agent crew** | *Researcher* (uses tools) → *Critic* (reviews findings for gaps) → *Writer* (final answer): supervised hand-offs between role-specialised agents. | `mode=multi_agent` |
| **Human-in-the-loop** | Write actions (`save_favorite`) pause the run and emit an approval request; the user approves or denies in the UI. Denied/timeout = the action does not run. | `host.py`, `POST /api/chat/approvals/{id}` |
| **Long-term memory** | Approved favourites persist across conversations and are readable by the agent (`list_favorites`). | `store/repository.py`, `/api/favorites` |
| **Live observability** | Every thought-step, tool call, result, plan step and agent hand-off is streamed as typed events (SSE), so the UI shows the agent working. | `api/main.py`, `docs/API_CONTRACT.md` |
| **Provider-agnostic LLM layer** | One interface over IBM watsonx (Granite text + Llama-4 vision), Anthropic Claude, and an offline mock. | `llm/` |

### Model Context Protocol (MCP)
| Piece | Details |
|---|---|
| **Server** (`mcpkit/server.py`) | FastMCP server. Tools: `get_restaurant_info`, `recommend_by_vibe`, `get_review`, `semantic_search`, `save_favorite` (write), `list_favorites`. Resource: `culinary-map://california`. |
| **Client** (`mcpkit/client.py`) | Stdio transport, **roots** (restricts the server to the data directory) and **sampling** (server-initiated LLM requests answered through the configured provider). |
| **Host** (`mcpkit/host.py`) | Discovers tools, converts them to LLM tool definitions, runs the agent modes above. |

## 5. Project layout
```
backend/connoisseur/
  config.py  schemas.py      settings; one canonical Restaurant/Review/Recipe schema
  llm/        watsonx · anthropic · mock providers
  ingestion/  extraction, captioning, asset download, prompts
  store/      schema normalisation + JSON repositories (CRUD, backups)
  retrieval/  embeddings, Chroma index, search, fusion
  mcpkit/     MCP server, client, agent host
  api/        FastAPI app, background jobs, error envelope
  cli/        python -m connoisseur.cli  (manage, extract, build-index, search, mcp-demo, ...)
backend/tests/  20 tests          data/{raw,processed,images,chroma}
docs/  API_CONTRACT.md · NOTEBOOK_MAP.md · ANTIGRAVITY_PROMPT.md       frontend/  React app (build via the prompt)
```

## 6. Quick start (works with no API keys)
Requires Python 3.10+ (Node 18+ for the frontend).
```bash
cp .env.example .env                  # Windows: Copy-Item .env.example .env
cd backend
python -m venv .venv && source .venv/bin/activate     # Windows: .\.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
pytest -q                             # 20 tests
uvicorn connoisseur.api.main:app --reload --port 8000     # interactive docs: /docs
```
Then build the UI by giving `docs/ANTIGRAVITY_PROMPT.md` to Antigravity.

### Using real models
| Goal | Steps |
|---|---|
| watsonx | `pip install -r requirements-llm.txt`; `.env`: `LLM_PROVIDER=watsonx`, `WATSONX_APIKEY`, `WATSONX_PROJECT_ID` |
| Claude | `.env`: `LLM_PROVIDER=anthropic`, `ANTHROPIC_API_KEY` |
| Real embeddings | install CPU PyTorch, `pip install -r requirements-ml.txt`, `.env`: `EMBEDDER=real`, then rebuild the index |
| Recipe images | `python -m connoisseur.cli fetch-assets images_zip`, then `POST /api/index/build` |
| Regenerate dataset | `python -m connoisseur.cli extract` (about 210 LLM calls) |

**Demo mode:** the default `LLM_PROVIDER=mock` gives canned answers and `EMBEDDER=hash` gives lexical (not semantic)
similarity. Both exist so the UI can be developed offline; the UI shows a *Demo mode* badge. Rebuild the index after changing `EMBEDDER`.

## 7. Data
`data/raw/` holds the original lab outputs; `data/processed/` holds the cleaned, unified files the app reads.
The shipped extraction output contained placeholder rows and duplicates; cleaning leaves **97 restaurants**,
109 recipes and 10 reviews. Recipe images are not bundled (download them as above).

## 8. API
REST for restaurants, recipes, search, index, pipelines, jobs, favourites and MCP inspection; Server-Sent Events for agent
chat. Full spec, types, error codes and the event protocol: `docs/API_CONTRACT.md`.

## 9. Testing & verification status
20 automated tests cover data cleaning, repositories, extraction/repair loop, CLI, indexing/search/fusion, the MCP server over
stdio, all three agent modes, approval flow over SSE, and the API end to end.
They run on the **mock LLM and hash embeddings**. Not exercised against live services: watsonx and Anthropic calls, real
MiniLM/CLIP embeddings, vision captioning, and the dataset downloads.

## 10. Origin and changes
Based on the labs M1L1–M1L3, M2L1–M2L3 and M4L1–M4L3. Plan & Execute, the multi-agent crew, approvals, favourites memory and
the `semantic_search` tool are additions, not part of the original labs. Bug fixes and a lab-to-module map are in
`docs/NOTEBOOK_MAP.md`. Course materials are © IBM / Coursera; see the original licence for lab content.