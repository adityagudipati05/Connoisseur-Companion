import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAgentEvent,
  createInitialRun,
  formatRunSummary,
} from './chatReducer.js';

test('plan_execute folds plan, step_start, nested tool_call/tool_result, step_done, and final', () => {
  let run = createInitialRun('plan_execute', 1000);

  run = applyAgentEvent(run, { type: 'mode', data: { mode: 'plan_execute', label: 'Plan & Execute' } }, 1050);
  run = applyAgentEvent(run, { type: 'agent_start', data: { agent: 'planner', role: 'Drafts a step-by-step plan' } }, 1100);
  run = applyAgentEvent(run, { type: 'plan', data: { steps: ['Find moody spots', 'Check reviews'] } }, 1200);
  run = applyAgentEvent(run, { type: 'agent_done', data: { agent: 'planner', output: '1. Find moody spots' } }, 1250);

  assert.equal(run.plan.steps.length, 2);
  assert.equal(run.plan.steps[0].status, 'pending');
  assert.equal(run.plan.steps[0].agentId, 'executor-1');

  run = applyAgentEvent(run, { type: 'step_start', data: { index: 1, total: 2, step: 'Find moody spots' } }, 1300);
  assert.equal(run.plan.steps[0].status, 'running');

  run = applyAgentEvent(run, {
    type: 'tool_call',
    data: { id: 'tc1', name: 'recommend_by_vibe', args: { vibe: 'moody' }, agent: 'executor-1', requires_approval: false },
  }, 1350);
  run = applyAgentEvent(run, {
    type: 'tool_result',
    data: { id: 'tc1', name: 'recommend_by_vibe', ok: true, agent: 'executor-1', duration_ms: 12, preview: '{}', result: { count: 2 }, truncated: false },
  }, 1370);
  run = applyAgentEvent(run, { type: 'step_done', data: { index: 1, summary: 'Found Iron & Embers' } }, 1400);

  assert.equal(run.plan.steps[0].status, 'done');
  assert.equal(run.plan.steps[0].summary, 'Found Iron & Embers');
  assert.equal(run.tools[0].agent, 'executor-1');
  assert.equal(run.tools[0].status, 'done');

  run = applyAgentEvent(run, {
    type: 'final',
    data: { content: '### Top Pick\nIron & Embers', steps: 2, provider: 'mock', mode: 'plan_execute' },
  }, 2800);
  run = applyAgentEvent(run, { type: 'done', data: {} }, 2810);

  assert.equal(run.isStreaming, false);
  assert.equal(run.timelineCollapsed, true);
  assert.equal(run.durationMs, 1800);
  assert.equal(formatRunSummary(run), '2 steps · 1 tool call · 1.8s');
});

test('multi_agent updates researcher -> critic -> writer lanes and tracks approval denial', () => {
  let run = createInitialRun('multi_agent', 5000);
  assert.equal(run.lanes.length, 3);
  assert.deepEqual(run.lanes.map((l) => l.agent), ['researcher', 'critic', 'writer']);

  run = applyAgentEvent(run, { type: 'agent_start', data: { agent: 'researcher', role: 'Gathers facts' } }, 5100);
  run = applyAgentEvent(run, {
    type: 'tool_call',
    data: { id: 'fav1', name: 'save_favorite', args: { restaurant_name: 'Iron & Embers' }, agent: 'researcher', requires_approval: true },
  }, 5200);
  run = applyAgentEvent(run, {
    type: 'approval_request',
    data: { id: 'fav1', tool: 'save_favorite', args: { restaurant_name: 'Iron & Embers' }, agent: 'researcher', timeout_s: 120 },
  }, 5210);

  assert.equal(run.tools[0].status, 'awaiting_approval');
  assert.equal(run.tools[0].approval.state, 'pending');

  run = applyAgentEvent(run, {
    type: 'tool_result',
    data: { id: 'fav1', name: 'save_favorite', ok: false, agent: 'researcher', duration_ms: 0, preview: 'denied', result: { status: 'denied' }, truncated: false, denied: true },
  }, 5500);

  assert.equal(run.tools[0].status, 'denied');
  assert.equal(run.tools[0].denied, true);
  assert.equal(run.tools[0].approval.state, 'denied');

  run = applyAgentEvent(run, { type: 'agent_done', data: { agent: 'researcher', output: 'Action was denied.' } }, 5600);
  assert.equal(run.lanes[0].status, 'done');
  assert.equal(run.lanes[0].output, 'Action was denied.');
});
