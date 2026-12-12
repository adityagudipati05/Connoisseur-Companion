# Connoisseur Companion — Frontend

React 18 + Vite UI (plain JavaScript `.jsx`) for the Connoisseur Companion FastAPI backend (`docs/API_CONTRACT.md`).

## Requirements
- Node.js 18+
- Backend running on `http://localhost:8000` (see root `README.md`)

## Install
```bash
cd frontend
npm install
```

## Development
```bash
npm run dev
```
Runs the Vite dev server on `http://localhost:5173` and proxies `/api` and `/media` requests to `http://localhost:8000`.

## Build & Preview
```bash
npm run build
npm run preview
```

## Unit Tests
Runs the SSE stream parser and agentic chat reducer tests:
```bash
npm test
```

## Environment Variables
Create `frontend/.env` (optional) to override the API base URL:
- `VITE_API_BASE` — Defaults to `""` (uses Vite dev proxy). Set e.g. `VITE_API_BASE=http://localhost:8000` when serving the static build without the Vite proxy.
