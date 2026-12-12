import { useState } from 'react';
import { ChevronDown, ChevronRight, Wrench } from 'lucide-react';
import { Badge } from './Badge.jsx';
import { JsonViewer } from './JsonViewer.jsx';
import { Spinner } from './Spinner.jsx';
import { ApprovalCard } from './ApprovalCard.jsx';

function statusBadge(tool) {
  if (tool.denied) return <Badge variant="neutral">Denied by you</Badge>;
  if (tool.status === 'awaiting_approval') return <Badge variant="warn">Needs approval</Badge>;
  if (tool.status === 'running') return <Badge variant="accent">Running</Badge>;
  if (tool.status === 'done') return <Badge variant="ok">OK</Badge>;
  if (tool.status === 'error') return <Badge variant="danger">Error</Badge>;
  return null;
}

export function ToolTraceCard({ tool, onDecideApproval }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="tool-card">
      <button
        type="button"
        className="tool-card-header"
        onClick={() => setExpanded((v) => !v)}
        aria-expanded={expanded}
      >
        <span className="row" style={{ gap: 8, minWidth: 0 }}>
          {expanded ? (
            <ChevronDown size={14} aria-hidden="true" />
          ) : (
            <ChevronRight size={14} aria-hidden="true" />
          )}
          <Wrench size={14} aria-hidden="true" style={{ color: 'var(--text-muted)' }} />
          <span className="mono small" style={{ fontWeight: 600 }}>
            {tool.name}
          </span>
          {statusBadge(tool)}
          {tool.status === 'running' ? <Spinner size={12} /> : null}
        </span>
        <span className="row" style={{ gap: 8 }}>
          {tool.duration_ms != null ? (
            <span className="mono small muted">{tool.duration_ms}ms</span>
          ) : null}
        </span>
      </button>

      {tool.status === 'awaiting_approval' && tool.approval ? (
        <div style={{ padding: '0 12px 12px' }}>
          <ApprovalCard approval={tool.approval} onDecide={onDecideApproval} />
        </div>
      ) : null}

      {expanded ? (
        <div className="tool-card-body">
          <div>
            <div className="small muted" style={{ marginBottom: 4 }}>
              Arguments
            </div>
            <JsonViewer data={tool.args || {}} maxHeight={160} />
          </div>

          {tool.status !== 'running' && tool.status !== 'awaiting_approval' ? (
            <div>
              <div className="between" style={{ marginBottom: 4 }}>
                <span className="small muted">Result</span>
                {tool.truncated ? (
                  <span className="small muted">(truncated — showing preview)</span>
                ) : null}
              </div>
              <JsonViewer
                data={tool.result !== null && tool.result !== undefined ? tool.result : tool.preview || ''}
                maxHeight={220}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
