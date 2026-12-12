import { Badge } from './Badge.jsx';
import { Spinner } from './Spinner.jsx';
import { ToolTraceCard } from './ToolTraceCard.jsx';

function laneLabel(name) {
  if (!name) return 'Agent';
  return name.charAt(0).toUpperCase() + name.slice(1);
}

function laneVariant(status) {
  if (status === 'done') return 'ok';
  if (status === 'running') return 'accent';
  return 'neutral';
}

export function AgentLane({ lane, tools = [], onDecideApproval }) {
  return (
    <div className="lane-card">
      <div className="between">
        <div className="row" style={{ gap: 8 }}>
          <strong style={{ fontSize: 14 }}>{laneLabel(lane.agent)}</strong>
          {lane.role ? <span className="small muted">{lane.role}</span> : null}
        </div>
        <div className="row" style={{ gap: 6 }}>
          {lane.status === 'running' ? <Spinner size={12} /> : null}
          <Badge variant={laneVariant(lane.status)}>{lane.status}</Badge>
        </div>
      </div>

      {tools.length > 0 ? (
        <div className="stack" style={{ gap: 6 }}>
          {tools.map((tool) => (
            <ToolTraceCard
              key={tool.id}
              tool={tool}
              onDecideApproval={onDecideApproval}
            />
          ))}
        </div>
      ) : null}

      {lane.output ? (
        <div
          className="small"
          style={{
            whiteSpace: 'pre-wrap',
            background: 'var(--surface-subtle)',
            padding: '8px 10px',
            borderRadius: 'var(--radius-sm)',
            border: '1px solid var(--border)',
          }}
        >
          {lane.output}
        </div>
      ) : null}
    </div>
  );
}
