# API contract (base URL `http://localhost:8000`, JSON, CORS enabled for the Vite dev origin)

**Errors** (every non-2xx): `{"error": {"code": string, "message": string, "details"?: any}}`
Codes: `validation_error`(422) `not_found`(404) `duplicate_name`(409) `index_not_built`(409) `job_already_running`(409) `missing_input`(409) `ml_unavailable`(503) `llm_not_configured`(503) `mcp_unavailable`(503) `extraction_failed`(422) `llm_error`(502) `unsupported_media_type`(415) `file_too_large`(413).

**Types**
```
Restaurant { id:int, name, location?, type?, cuisine?, rating?:0-5, price_range?:1-4, price_symbols:"$$",
             signatures:string[], vibes:string[], environment?, description?, shortcomings:string[], source }
RestaurantDraft = Restaurant minus {id, source, price_symbols}   (only `name` required)
Review     { id, restaurant_id?, restaurant_name?, reviewer?, rating?, review_text, visit_date?, images:string[], image_descriptions:string[] }
Recipe     { id, name, cuisine?, servings?, prep_time?, cook_time?, total_time?, ingredients[], directions[], image_file, image_description?, image_url: string|null }
Hit        { modality:"article"|"image", id, name, cuisine?, location?, snippet, similarity:0-1, distance,
             restaurant_id? (article), recipe_id? & image_url? (image) }
FusedHit   = Hit & { text_score, img_score, fused }
Job        { id, kind, status:"queued|running|succeeded|failed|cancelled", progress:{done,total,percent|null},
             message, result|null, error|null, created_at, started_at, finished_at }
```
Image URLs are relative: prefix with the API base (`/media/recipes/recipe12.png`). `image_url` is `null` when the file isn't downloaded.

## Meta
`GET /api/health` →
`{status, version, llm:{provider, configured, demo_mode, text_model?, vision_model?}, embedder:{mode, demo_mode}, index:{built, articles, images}, data:{restaurants, recipes, reviews, images_present, images_expected}, mcp:{connected, tools:string[]}}` (6 tools)
Show a **Demo mode** badge when `llm.demo_mode` or `embedder.demo_mode`.

## Restaurants
| | |
|---|---|
| `GET /api/restaurants?q&cuisine&location&min_rating&max_price&sort=name\|rating\|price&limit=50&offset=0` | `{items:Restaurant[], total, limit, offset}` |
| `GET /api/restaurants/facets` | `{cuisines,locations,types,vibes: {value,count}[]}` |
| `GET /api/restaurants/{id}` | `Restaurant & {reviews:Review[]}` |
| `GET /api/restaurants/{id}/reviews` | `{items:Review[]}` |
| `POST /api/restaurants` body `RestaurantDraft` | `201 Restaurant` (409 `duplicate_name`) |
| `PATCH /api/restaurants/{id}` body partial draft | `Restaurant` |
| `DELETE /api/restaurants/{id}` | `204` |
| `POST /api/restaurants/extract` `{paragraph}` (≥20 chars) | `{draft:RestaurantDraft, provider}` — LLM preview, **not saved**; show it in an editable form, then POST |

## Recipes
`GET /api/recipes?q&cuisine&limit&offset` → `{items:Recipe[],total,limit,offset}` · `GET /api/recipes/cuisines` → `{items:{value,count}[]}` · `GET /api/recipes/{id}`

## Search (all need the index; else 409 `index_not_built`)
`where` = exact-match metadata filter, several keys allowed. Article keys: `cuisine, location, type, price_range, rating, source`. Image keys: `cuisine, source`. Use `/facets` values.
| | body | returns |
|---|---|---|
| `POST /api/search/articles` | `{query, k=5, where?}` | `{query, results:Hit[]}` |
| `POST /api/search/images` (text→image) | `{query, k, where?}` | `{query, results:Hit[]}` |
| `POST /api/search/images/by-recipe` | `{recipe_id, k, where?}` | `{recipe_id, results:Hit[]}` (query image excluded) |
| `POST /api/search/images/by-upload` | multipart `file`(image ≤8MB), `k`, `cuisine?` | `{results:Hit[]}` |
| `POST /api/search/fusion` | `{query, k_text=5, k_img=5, w_text=0.6, w_img=0.4, where_text?, where_img?, top_n=5}` | `{query, weights, results:FusedHit[]}` sorted by `fused` |

## Index & pipelines → all return `202 Job`; poll `GET /api/jobs/{id}` every ~1s until status is terminal
`GET /api/index/status` → `{built, articles, images, embedder, demo_mode, recipe_images:{expected, present, missing_ids}}`
`POST /api/index/build` · `POST /api/assets/fetch {assets:["images_zip","culinary_map","recipes_raw","reviews_raw"]}` (downloads; `images_zip` also extracts)
`POST /api/pipelines/restaurants/extract {limit?, merge=true, workers=1}` (long; many LLM calls) · `POST /api/pipelines/recipes/caption {limit?, force=false}` · `POST /api/pipelines/reviews/caption {limit?, force=false}`
`GET /api/jobs` → `{items:Job[]}` · `GET /api/jobs/{id}` · `POST /api/jobs/{id}/cancel`
Only one job per `kind` at a time (409 otherwise). Search results change after `index_build` succeeds.

## Chat (agents: LLM + MCP tools)
`GET /api/agent/modes` → `{items:[{id,label,description}], approval_required_tools:string[]}` — ids: `react`, `plan_execute`, `multi_agent`.
Body for both chat endpoints: `{message, history:[{role:"user"|"assistant", content}], max_steps=10, mode="react"|"plan_execute"|"multi_agent"}`. Send prior turns as `history`.
* `POST /api/chat` → `{reply, steps, tool_calls:[...], events:[...]}` (non-streaming; write tools are **auto-denied**)
* `POST /api/chat/stream` → **SSE over POST** (`text/event-stream`). Use `fetch` + `ReadableStream` (EventSource can't POST). Frames: `event: <type>\ndata: <json>\n\n`.

| event | data | when |
|---|---|---|
| `status` | `{message, step?, agent?}` | all modes |
| `mode` | `{mode, label, description}` | first event after discovery |
| `tool_call` | `{id, name, args, agent, requires_approval}` | all modes |
| `approval_request` | `{id, tool, args, agent, timeout_s}` | before a write tool; **stream pauses** until decided (denied on timeout) |
| `tool_result` | `{id, name, ok, agent, duration_ms, preview, result|null, truncated, denied?}` | all modes |
| `plan` | `{steps:string[]}` | `plan_execute` |
| `step_start` / `step_done` | `{index,total,step}` / `{index,summary}` | `plan_execute` |
| `agent_start` / `agent_done` | `{agent, role}` / `{agent, output}` | `plan_execute` (planner, synthesiser), `multi_agent` (researcher, critic, writer) |
| `final` | `{content (markdown), steps, provider, mode, truncated?}` | all modes |
| `error` | `{code, message}` | |
| `done` | `{}` (always last) | |

`agent` on tool events is `assistant` (react), `executor-N` (plan_execute) or `researcher` (multi_agent).

**Human-in-the-loop:** on `approval_request`, show Approve/Deny and call
`POST /api/chat/approvals/{id}` `{approved:boolean}` → `{id, approved}` (404 `approval_not_found` if expired). The stream then continues.
Write tools needing approval: `save_favorite`.

## Favourites (agent long-term memory)
`GET /api/favorites` → `{items:[{id, restaurant_id, restaurant_name, note, created_at}]}` · `DELETE /api/favorites/{id}` → 204.
Populated by the agent's `save_favorite` tool (after approval); readable by the agent via `list_favorites` across conversations.

## MCP inspector
`GET /api/mcp/info` → `{connected, server, tools:[{name,description,input_schema(JSON Schema)}], resources:[{uri,name,description}], roots:[{name,uri}]}`
`POST /api/mcp/tools/{name}/call {arguments}` → `{tool, ok, result, raw}` · `GET /api/mcp/resources/read?uri=` → `{uri, length, text, truncated}`
Tools: `get_restaurant_info(restaurant_name)`, `recommend_by_vibe(vibe)`, `get_review(restaurant_name)`, `semantic_search(query,k,cuisine?,location?)`, `save_favorite(restaurant_name,note?)` (**write**), `list_favorites()`. Calling a write tool from the inspector is a deliberate manual action — confirm in the UI first. Build the argument form from `input_schema`.
