const DEFAULT_MULTI_AGENT_LANES = [
  { agent: 'researcher', role: 'Gathers facts with tools', status: 'pending', output: '' },
  { agent: 'critic', role: 'Reviews the findings', status: 'pending', output: '' },
  { agent: 'writer', role: 'Writes the final answer', status: 'pending', output: '' },
];

export function createInitialRun(mode = 'react', now = Date.now()) {
  return {
    mode,
    modeLabel:
      mode === 'plan_execute'
        ? 'Plan & Execute'
        : mode === 'multi_agent'
          ? 'Multi-agent crew'
          : 'ReAct',
    status: { message: 'Connecting…', step: null, agent: null },
    startedAt: now,
    finishedAt: null,
    durationMs: null,
    isStreaming: true,
    timelineCollapsed: false,
    tools: [],
    plan: null,
    lanes: mode === 'multi_agent' ? DEFAULT_MULTI_AGENT_LANES.map((l) => ({ ...l })) : [],
    phases: [],
    content: '',
    stepsCount: 0,
    provider: null,
    truncated: false,
    error: null,
  };
}

function upsertTool(tools, callId, updater) {
  const idx = tools.findIndex((t) => t.id === callId);
  if (idx === -1) {
    return [...tools, updater(null)];
  }
  const next = [...tools];
  next[idx] = updater(next[idx]);
  return next;
}

function upsertLane(lanes, agentName, updater) {
  const idx = lanes.findIndex((l) => l.agent === agentName);
  if (idx === -1) {
    return [...lanes, updater({ agent: agentName, role: '', status: 'pending', output: '' })];
  }
  const next = [...lanes];
  next[idx] = updater(next[idx]);
  return next;
}

export function applyAgentEvent(run, event, now = Date.now()) {
  if (!event || !event.type) return run;
  const data = event.data && typeof event.data === 'object' ? event.data : event;

  switch (event.type) {
    case 'status': {
      return {
        ...run,
        status: {
          message: data.message || 'Thinking',
          step: data.step ?? null,
          agent: data.agent ?? null,
        },
      };
    }

    case 'mode': {
      const nextMode = data.mode || run.mode;
      const lanes =
        nextMode === 'multi_agent' && run.lanes.length === 0
          ? DEFAULT_MULTI_AGENT_LANES.map((l) => ({ ...l }))
          : run.lanes;
      return {
        ...run,
        mode: nextMode,
        modeLabel: data.label || run.modeLabel,
        lanes,
      };
    }

    case 'plan': {
      const rawSteps = Array.isArray(data.steps) ? data.steps : [];
      return {
        ...run,
        plan: {
          steps: rawSteps.map((text, i) => ({
            index: i + 1,
            text,
            status: 'pending',
            summary: null,
            agentId: `executor-${i + 1}`,
          })),
        },
      };
    }

    case 'step_start': {
      if (!run.plan) return run;
      const steps = run.plan.steps.map((s) =>
        s.index === data.index ? { ...s, status: 'running' } : s
      );
      return {
        ...run,
        plan: { ...run.plan, steps },
      };
    }

    case 'step_done': {
      if (!run.plan) return run;
      const steps = run.plan.steps.map((s) =>
        s.index === data.index
          ? { ...s, status: 'done', summary: data.summary ?? '' }
          : s
      );
      return {
        ...run,
        plan: { ...run.plan, steps },
      };
    }

    case 'agent_start': {
      const agent = data.agent;
      const role = data.role || '';
      if (run.mode === 'multi_agent') {
        return {
          ...run,
          lanes: upsertLane(run.lanes, agent, (prev) => ({
            ...prev,
            role: role || prev.role,
            status: 'running',
          })),
        };
      }
      return {
        ...run,
        phases: upsertLane(run.phases, agent, (prev) => ({
          ...prev,
          role: role || prev.role,
          status: 'running',
        })),
      };
    }

    case 'agent_done': {
      const agent = data.agent;
      const output = data.output ?? '';
      if (run.mode === 'multi_agent') {
        return {
          ...run,
          lanes: upsertLane(run.lanes, agent, (prev) => ({
            ...prev,
            status: 'done',
            output,
          })),
        };
      }
      return {
        ...run,
        phases: upsertLane(run.phases, agent, (prev) => ({
          ...prev,
          status: 'done',
          output,
        })),
      };
    }

    case 'tool_call': {
      const toolEntry = {
        id: data.id,
        name: data.name,
        args: data.args || {},
        agent: data.agent || 'assistant',
        requires_approval: Boolean(data.requires_approval),
        status: 'running',
        duration_ms: null,
        preview: null,
        result: null,
        truncated: false,
        denied: false,
        approval: null,
      };
      return {
        ...run,
        tools: upsertTool(run.tools, data.id, () => toolEntry),
      };
    }

    case 'approval_request': {
      return {
        ...run,
        status: {
          message: `Waiting for approval to run ${data.tool}`,
          step: run.status?.step ?? null,
          agent: data.agent ?? run.status?.agent ?? null,
        },
        tools: upsertTool(run.tools, data.id, (prev) => ({
          ...(prev || {
            id: data.id,
            name: data.tool,
            args: data.args || {},
            agent: data.agent || 'assistant',
            requires_approval: true,
            duration_ms: null,
            preview: null,
            result: null,
            truncated: false,
            denied: false,
          }),
          status: 'awaiting_approval',
          approval: {
            id: data.id,
            tool: data.tool,
            args: data.args || {},
            agent: data.agent || 'assistant',
            timeout_s: data.timeout_s ?? 120,
            requestedAt: now,
            state: 'pending',
          },
        })),
      };
    }

    case 'tool_result': {
      const isDenied = Boolean(data.denied);
      const nextStatus = isDenied ? 'denied' : data.ok ? 'done' : 'error';
      return {
        ...run,
        tools: upsertTool(run.tools, data.id, (prev) => ({
          ...(prev || {
            id: data.id,
            name: data.name,
            args: {},
            agent: data.agent || 'assistant',
            requires_approval: isDenied,
          }),
          status: nextStatus,
          duration_ms: data.duration_ms ?? 0,
          preview: data.preview ?? '',
          result: data.result ?? null,
          truncated: Boolean(data.truncated),
          denied: isDenied,
          approval: prev?.approval
            ? {
                ...prev.approval,
                state: isDenied ? 'denied' : 'approved',
              }
            : null,
        })),
      };
    }

    case 'final': {
      const durationMs = Math.max(0, now - run.startedAt);
      return {
        ...run,
        content: data.content ?? '',
        stepsCount: data.steps ?? run.stepsCount,
        provider: data.provider ?? run.provider,
        mode: data.mode ?? run.mode,
        truncated: Boolean(data.truncated),
        finishedAt: now,
        durationMs,
        status: null,
        timelineCollapsed: true,
      };
    }

    case 'error': {
      return {
        ...run,
        error: {
          code: data.code || 'agent_error',
          message: data.message || 'An error occurred during the agent run.',
        },
        status: null,
        isStreaming: false,
        finishedAt: run.finishedAt ?? now,
        durationMs: run.durationMs ?? Math.max(0, now - run.startedAt),
      };
    }

    case 'done': {
      return {
        ...run,
        isStreaming: false,
        status: null,
        finishedAt: run.finishedAt ?? now,
        durationMs: run.durationMs ?? Math.max(0, now - run.startedAt),
      };
    }

    default:
      return run;
  }
}

export function setApprovalSubmitting(run, callId, submitting = true) {
  return {
    ...run,
    tools: run.tools.map((t) =>
      t.id === callId && t.approval
        ? {
            ...t,
            approval: {
              ...t.approval,
              state: submitting ? 'submitting' : 'pending',
            },
          }
        : t
    ),
  };
}

export function formatRunSummary(run) {
  const steps =
    run.plan?.steps?.length ||
    run.stepsCount ||
    (run.lanes?.filter((l) => l.status === 'done').length || 0) ||
    1;
  const toolCount = run.tools?.length || 0;
  const sec = run.durationMs != null ? (run.durationMs / 1000).toFixed(1) : '0.0';
  const stepLabel = steps === 1 ? '1 step' : `${steps} steps`;
  const toolLabel = toolCount === 1 ? '1 tool call' : `${toolCount} tool calls`;
  return `${stepLabel} · ${toolLabel} · ${sec}s`;
}
