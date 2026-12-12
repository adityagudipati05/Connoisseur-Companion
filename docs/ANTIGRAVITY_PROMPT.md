# Antigravity prompt — React UI for Connoisseur Companion

**Before you paste (one-time, Windows PowerShell):** unzip `connoisseur-companion.zip` so its *contents* sit directly in your workspace, then open that folder in Antigravity.
```powershell
Expand-Archive "$HOME\Downloads\connoisseur-companion.zip" -DestinationPath "D:\temp-cc" -Force
Copy-Item "D:\temp-cc\connoisseur-companion\*" "D:\Connoiseur Companion" -Recurse -Force
Copy-Item "D:\Connoiseur Companion\.env.example" "D:\Connoiseur Companion\.env"
```
Check that `D:\Connoiseur Companion\backend`, `docs\API_CONTRACT.md` and `.env.example` exist (not nested one folder deeper). Then paste everything below the line.

---

You are building the **React front-end** for "Connoisseur Companion", a restaurant-discovery app whose backend already exists in `backend/` (FastAPI). The original course lab used Gradio for the UI; **do not use Gradio or any Python UI**. Build a Vite + React 18 app in `frontend/` using **plain JavaScript with `.jsx` files (no TypeScript)**.

## Preflight (do this before anything else)
Confirm these exist in the workspace root: `backend/connoisseur/api/main.py`, `docs/API_CONTRACT.md`, `docs/NOTEBOOK_MAP.md`, `.env.example`. If they're one folder deeper (e.g. `connoisseur-companion/`), treat that folder as the repo root. If they're truly missing, stop and tell me exactly which are missing; don't invent a backend or endpoints.

## Read first
1. `docs/API_CONTRACT.md` — the **single source of truth** for every endpoint, type, error shape and the SSE chat protocol. Do not invent endpoints or fields. If something seems missing, say so instead of guessing.
2. `docs/NOTEBOOK_MAP.md` — for context on what each feature is.
3. `.env.example` — backend runs with `LLM_PROVIDER=mock` + `EMBEDDER=hash` by default, so everything works **without API keys** (responses are canned; show a "Demo mode" badge when `/api/health` says so).

## Run the backend (verify against it, don't mock it)
```
# PowerShell, from the repo root (needs Python 3.10+; copy .env.example to .env first)
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn connoisseur.api.main:app --reload --port 8000
```
(macOS/Linux: `source .venv/bin/activate`.) Verify with `http://localhost:8000/api/health`, and keep this server running in its own terminal while building the frontend. Node 18+ is needed for the frontend.
Use a Vite dev proxy (`/api` and `/media` → `http://localhost:8000`) so the frontend uses relative URLs. Allow override via `VITE_API_BASE`.

## Stack (keep it small)
Vite, React 18, `react-router-dom`, `@tanstack/react-query` for fetching/polling, `react-markdown` for assistant messages, `lucide-react` icons. Plain CSS with CSS variables (no Tailwind, no UI kit). No state library beyond React + Query.

## Design
**Professional and restrained**: neutral light surface, one muted accent, system or Inter font, 8px spacing grid, subtle borders instead of heavy shadows, no gradients/emoji-as-decoration. Responsive down to 375px; sidebar collapses to a top bar. Keyboard accessible (visible focus, labelled inputs, `aria-live` for chat/job status). Support `prefers-color-scheme` dark.

## Structure
```
frontend/
  package.json  vite.config.js  index.html
  src/
    main.jsx  App.jsx  routes
    api/client.js        # fetch wrapper: base URL, JSON, parses {error:{code,message,details}} into a thrown ApiError
    api/sse.js           # POST + ReadableStream SSE parser (frames per contract; handles chunks split mid-frame)
    api/hooks.js         # react-query hooks per endpoint
    components/          # AgentTimeline, PlanChecklist, AgentLane, ApprovalCard, ToolTraceCard, MemoryPanel, Layout, Badge, Card, EmptyState, ErrorBanner, Spinner, JobProgress, RatingStars, PriceSymbols, JsonViewer, Markdown
    pages/ Chat.jsx Restaurants.jsx RestaurantDetail.jsx Search.jsx Recipes.jsx Pipelines.jsx McpInspector.jsx
    styles/
```

## Pages & behaviour

**Global layout** — left nav (Chat, Restaurants, Search, Recipes, Pipelines, MCP Inspector). Header shows health chips from `GET /api/health`: LLM provider, embedder mode, index built?, MCP connected. "Demo mode" badge when `llm.demo_mode` or `embedder.demo_mode`, with a tooltip explaining it.

**1. Agent Chat** (replaces the Gradio chatbot — the core feature; this page must make the agent's reasoning visible)
- Message list + composer (Enter sends, Shift+Enter newline), 3 starter chips: "Find me some moody restaurants", "Tell me about Iron & Embers", "What's a zen dining experience in Little Tokyo?", plus an agentic chip: "Save Iron & Embers to my favorites".
- **Agent mode selector** above the composer (segmented control from `GET /api/agent/modes`: ReAct · Plan & Execute · Multi-agent crew), each with its description as helper text. The mode is sent as `mode` and shown as a chip on each assistant message.
- Use `POST /api/chat/stream` and render the **agent run as a live timeline inside the assistant message**, driven purely by events:
  - `status` → a subtle "Thinking… (step n)" line with the agent name.
  - **react**: `tool_call`→`tool_result` as collapsible **tool-trace cards** (tool name, args, duration, ok/error badge, JSON result in `JsonViewer`).
  - **plan_execute**: a **Plan checklist** from `plan.steps`; each step flips pending → running (`step_start`) → done (`step_done`, show `summary`), with that step's tool cards nested under it (`agent` = `executor-N`).
  - **multi_agent**: three **agent lanes** (Researcher → Critic → Writer) from `agent_start`/`agent_done`, each showing its role and output; the Researcher's tool cards nest under its lane.
  - `final.content` as markdown below the timeline. The timeline collapses to a one-line summary ("3 steps · 2 tool calls · 1.8s") once final arrives, expandable.
- **Human-in-the-loop approval card**: on `approval_request` render an inline card ("The agent wants to run `save_favorite` with {args}") with **Approve** / **Deny** buttons (focus the Approve button, `role="alertdialog"`-style semantics, countdown from `timeout_s`). Click → `POST /api/chat/approvals/{id}`; the stream resumes by itself. Show the resulting `tool_result` (including `denied: true` as a neutral "Denied by you" state, not an error).
- Handle `error` events (show `llm_not_configured` with a helpful message pointing at `.env`).
- Send previous turns as `history`. Disable the composer while streaming; Stop button (AbortController). "New chat" button. Persist the conversation in `sessionStorage` only.
- **Memory panel** (collapsible right drawer on this page): "Saved favourites" from `GET /api/favorites` (name, note, remove via DELETE). Refresh it whenever a `save_favorite` tool_result succeeds, so the user sees the agent's memory change live.

**2. Restaurants**
- Filterable table/cards: search box (debounced `q`), cuisine & location selects from `/facets`, min-rating, max-price, sort, pagination (`total/limit/offset`). Rows show name, cuisine, location, `RatingStars`, `PriceSymbols`, vibe chips.
- Detail page: all fields, signature dishes, shortcomings, reviews (with `image_descriptions`).
- **Add restaurant** dialog with two paths: (a) manual form; (b) "Paste a description" → `POST /extract` → show the returned draft in the *same editable form* with a "Review before saving" notice → save via `POST /api/restaurants`. Handle `409 duplicate_name` and `422 validation_error` (map `details[].loc` to fields) and `extraction_failed`.
- Edit (PATCH) and Delete (confirm dialog; optimistic UI with rollback on error).

**3. Search lab** (the M2 notebooks)
- If `index.built` is false show an empty state linking to Pipelines.
- Tabs: **Fusion** (default), **Articles**, **Images (text)**, **Images (similar to…)**.
- Fusion: query box; sliders for `w_text` / `w_img` (0–1) with live values; `k_text`, `k_img`, `top_n` steppers; filter inputs (cuisine/location for text, cuisine for images, values from facets). Results are a single ranked list mixing articles and image cards, each with a stacked bar showing `text_score`/`img_score` contribution and the `fused` number. A small "Compare" toggle runs the query twice (text-heavy 0.8/0.2 vs image-heavy 0.3/0.7) side by side — this mirrors the notebook's weight-tuning demo.
- Images (similar to…): pick a recipe from the gallery or upload a file (`by-upload`), optional cuisine filter, show query image + neighbours with similarity.
- Article hits link to `/restaurants/:restaurant_id`; image hits link to the recipe modal. `image_url: null` → neutral placeholder tile with the recipe name.

**4. Recipes** — responsive gallery with cuisine filter and search; modal with ingredients, directions and `image_description` (caption), "Find similar images" button that jumps to Search lab pre-filled.

**5. Pipelines** — operator console
- Status cards: index (articles/images counts, embedder), recipe images (`present/expected` with progress bar), data counts.
- Action buttons, each starting a job and showing `JobProgress` (poll `GET /api/jobs/{id}` ~1s; progress bar from `progress.percent`, message, result JSON, error, Cancel): Fetch recipe images (`assets/fetch` `images_zip`), Build/Rebuild index, Caption recipes (limit + force options), Caption reviews, Extract restaurants (limit, workers, merge; show a warning that this makes many LLM calls and needs a real provider).
- Disable a button while a job of that kind is running (the API returns 409 `job_already_running`; handle it gracefully). After `index_build` succeeds, invalidate search/health queries. Job history list from `GET /api/jobs`.

**6. MCP Inspector** (the M4 client lab)
- From `GET /api/mcp/info`: list tools, resources, roots. For each tool, auto-generate an argument form from its JSON Schema (string/integer/boolean/optional), a "Call" button → `POST /api/mcp/tools/{name}/call`, show `ok`, parsed `result` and `raw`. Resource viewer for `culinary-map://california` (`/api/mcp/resources/read`, truncated notice).

## Cross-cutting requirements
- Every request goes through `api/client.js`; every page has loading, empty and error states (use the `error.message`; show `code` in small text). 503 `ml_unavailable`/`llm_not_configured` get actionable messages.
- No hard-coded restaurant data. No `localStorage` for server data. No console errors/warnings.
- Accessibility: semantic landmarks, form labels, dialog focus trap + Esc, colour contrast ≥ 4.5:1.
- Add a root `README` section in `frontend/README.md`: install, dev, build, env vars.

## Acceptance checklist (verify each against the running backend and report results)
1. `npm run build` succeeds with zero warnings.
2. Chat (ReAct): ask "Find me some moody restaurants" → a `recommend_by_vibe` tool-trace card appears live, then a markdown answer; Stop works.
2b. Chat (Plan & Execute): a plan checklist appears, steps tick off with nested tool cards, then the answer. (Multi-agent): three lanes complete in order.
2c. Chat: "Save Iron & Embers to my favorites" → approval card appears; Deny leaves favourites unchanged and shows "Denied by you"; repeat and Approve → favourite appears in the Memory panel without a page reload.
3. Restaurants: filter by a cuisine from facets; add via "paste description" (mock provider) → edit → delete.
4. Pipelines: Build index → progress completes → Search lab Fusion returns mixed article+image hits (images only appear after "Fetch recipe images"; without them, only articles + a clear notice). Weight sliders change ordering.
5. Search with two filters at once (cuisine + location) returns results (not an error).
6. MCP Inspector: call `get_review` with `Iron & Embers` and see reviewer `SteakConnoisseur_22`; the write tool `save_favorite` shows a "writes data" badge and asks for confirmation before calling.
7. Kill the backend → every page shows a clear error banner, no blank screens.
8. Lighthouse accessibility ≥ 95 on Chat and Restaurants.

Work in small steps: scaffold + `client.js`/`sse.js` first (with a unit test for the SSE parser covering split frames and a reducer test that folds the agentic event sequence (plan/step/agent/approval events) into UI state), then Chat, then the rest. Commit after each page.
