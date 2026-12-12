import { CheckCircle2, Circle } from 'lucide-react';
import { Spinner } from './Spinner.jsx';
import { ToolTraceCard } from './ToolTraceCard.jsx';

export function PlanChecklist({ plan, tools = [], onDecideApproval }) {
  if (!plan?.steps?.length) return null;

  const assignedIds = new Set();
  for (const step of plan.steps) {
    for (const t of tools) {
      if (t.agent === step.agentId) assignedIds.add(t.id);
    }
  }
  const unassignedTools = tools.filter((t) => !assignedIds.has(t.id));

  return (
    <div className="stack">
      {plan.steps.map((step) => {
        const stepTools = tools.filter((t) => t.agent === step.agentId);
        return (
          <div key={step.index} className="plan-step">
            <div className="row" style={{ alignItems: 'flex-start', gap: 8 }}>
              <span style={{ marginTop: 2, flexShrink: 0 }} aria-hidden="true">
                {step.status === 'done' ? (
                  <CheckCircle2 size={16} style={{ color: 'var(--ok)' }} />
                ) : step.status === 'running' ? (
                  <Spinner size={15} />
                ) : (
                  <Circle size={16} style={{ color: 'var(--text-subtle)' }} />
                )}
              </span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 500, fontSize: 14 }}>
                  {step.index}. {step.text}
                </div>
                {step.summary ? (
                  <p className="small muted" style={{ margin: '4px 0 0' }}>
                    {step.summary}
                  </p>
                ) : null}
              </div>
            </div>

            {stepTools.length > 0 ? (
              <div className="stack" style={{ paddingLeft: 24, gap: 6 }}>
                {stepTools.map((tool) => (
                  <ToolTraceCard
                    key={tool.id}
                    tool={tool}
                    onDecideApproval={onDecideApproval}
                  />
                ))}
              </div>
            ) : null}
          </div>
        );
      })}

      {unassignedTools.length > 0 ? (
        <div className="stack" style={{ gap: 6 }}>
          {unassignedTools.map((tool) => (
            <ToolTraceCard
              key={tool.id}
              tool={tool}
              onDecideApproval={onDecideApproval}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
