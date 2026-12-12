import { AlertCircle, X } from 'lucide-react';
import { Link } from 'react-router-dom';

function getActionHint(code) {
  switch (code) {
    case 'llm_not_configured':
      return 'Configure LLM_PROVIDER=mock (or set WATSONX_APIKEY / ANTHROPIC_API_KEY) in the root .env file and restart the backend.';
    case 'ml_unavailable':
      return 'Real embeddings require torch and sentence-transformers. Set EMBEDDER=hash in .env for demo mode or install backend/requirements-ml.txt.';
    case 'mcp_unavailable':
      return 'The MCP server connection is unavailable. Check backend logs or restart uvicorn.';
    case 'index_not_built':
      return 'Build the search index first from the Pipelines page.';
    case 'network_error':
      return 'Start the FastAPI backend on port 8000 (uvicorn connoisseur.api.main:app --reload --port 8000).';
    default:
      return null;
  }
}

export function ErrorBanner({ error, onRetry, onDismiss }) {
  if (!error) return null;
  const code = error.code || 'error';
  const message = error.message || String(error);
  const hint = getActionHint(code);

  return (
    <div className="error-banner" role="alert">
      <div className="row" style={{ alignItems: 'flex-start', gap: 10 }}>
        <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
        <div>
          <div style={{ fontWeight: 600 }}>{message}</div>
          {hint ? <div className="small" style={{ marginTop: 4 }}>{hint}</div> : null}
          {code === 'index_not_built' ? (
            <div style={{ marginTop: 6 }}>
              <Link to="/pipelines" className="btn btn-sm">
                Go to Pipelines
              </Link>
            </div>
          ) : null}
          <div className="error-code">code: {code}</div>
        </div>
      </div>
      <div className="row" style={{ flexShrink: 0 }}>
        {onRetry ? (
          <button type="button" className="btn btn-sm" onClick={onRetry}>
            Retry
          </button>
        ) : null}
        {onDismiss ? (
          <button
            type="button"
            className="btn btn-sm btn-ghost"
            onClick={onDismiss}
            aria-label="Dismiss error"
          >
            <X size={14} aria-hidden="true" />
          </button>
        ) : null}
      </div>
    </div>
  );
}
