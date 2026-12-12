import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { formatRunSummary } from '../pages/chatReducer.js';
import { AgentLane } from './AgentLane.jsx';
import { PlanChecklist } from './PlanChecklist.jsx';
import { Spinner } from './Spinner.jsx';
import { ToolTraceCard } from './ToolTraceCard.jsx';

export function AgentTimeline({ run, onDecideApproval }) {
  const hasPendingApproval = run.tools?.some((t) => t.status === 'awaiting_approval');
  const [expanded, setExpanded] = useState(!run.timelineCollapsed);

  useEffect(() => {
    if (run.timelineCollapsed && !hasPendingApproval) {
      setExpanded(false);
    } else if (!run.timelineCollapsed || hasPendingApproval) {
      setExpanded(true);
    }
  }, [run.timelineCollapsed, hasPendingApproval]);

  const hasTimelineContent =
    Boolean(run.status) ||
    run.tools?.length > 0 ||
    Boolean(run.plan) ||
    run.lanes?.length > 0 ||
    run.phases?.length > 0;

  if (!hasTimelineContent) return null;

  const showCollapseToggle = !run.isStreaming && run.content;

  return (
    <div className="stack" style={{ gap: 8 }}>
      {showCollapseToggle ? (
        <button
          type="button"
          className="btn btn-sm btn-ghost"
          onClick={() => setExpanded((v) => !v)}
          aria-expanded={expanded}
          style={{ alignSelf: 'flex-start', paddingLeft: 4 }}
        >
          {expanded ? (
            <ChevronDown size={14} aria-hidden="true" />
          ) : (
            <ChevronRight size={14} aria-hidden="true" />
          )}
          <span className="small muted">{formatRunSummary(run)}</span>
        </button>
      ) : null}

      {expanded ? (
        <div className="timeline-box">
          {run.status ? (
            <div className="row small muted" aria-live="polite">
              <Spinner size={12} />
              <span>
                {run.status.message}
                {run.status.step != null ? ` (step ${run.status.step})` : ''}
                {run.status.agent ? ` · ${run.status.agent}` : ''}
              </span>
            </div>
          ) : null}

          {run.mode === 'plan_execute' && run.phases?.length > 0 ? (
            <div className="row" style={{ gap: 8 }}>
              {run.phases.map((p) => (
                <span key={p.agent} className="small muted">
                  {p.agent}: {p.status}
                </span>
              ))}
            </div>
          ) : null}

          {run.mode === 'plan_execute' && run.plan ? (
            <PlanChecklist
              plan={run.plan}
              tools={run.tools}
              onDecideApproval={onDecideApproval}
            />
          ) : null}

          {run.mode === 'multi_agent' ? (
            <div className="stack" style={{ gap: 8 }}>
              {run.lanes.map((lane) => (
                <AgentLane
                  key={lane.agent}
                  lane={lane}
                  tools={run.tools.filter((t) => t.agent === lane.agent)}
                  onDecideApproval={onDecideApproval}
                />
              ))}
            </div>
          ) : null}

          {run.mode !== 'multi_agent' && !(run.mode === 'plan_execute' && run.plan) ? (
            <div className="stack" style={{ gap: 6 }}>
              {run.tools.map((tool) => (
                <ToolTraceCard
                  key={tool.id}
                  tool={tool}
                  onDecideApproval={onDecideApproval}
                />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
