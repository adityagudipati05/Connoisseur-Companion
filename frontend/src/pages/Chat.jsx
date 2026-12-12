import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { PanelRightClose, PanelRightOpen, Plus, Send, Square } from 'lucide-react';
import { queryKeys, useAgentModes, useDecideApproval } from '../api/hooks.js';
import { streamChat } from '../api/sse.js';
import { AgentTimeline } from '../components/AgentTimeline.jsx';
import { Badge } from '../components/Badge.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { Markdown } from '../components/Markdown.jsx';
import { MemoryPanel } from '../components/MemoryPanel.jsx';
import {
  applyAgentEvent,
  createInitialRun,
  setApprovalSubmitting,
} from './chatReducer.js';

const STORAGE_KEY = 'cc_chat_messages_v1';
const MODE_STORAGE_KEY = 'cc_chat_mode_v1';

const STARTER_CHIPS = [
  { label: 'Find me some moody restaurants', kind: 'starter' },
  { label: 'Tell me about Iron & Embers', kind: 'starter' },
  { label: "What's a zen dining experience in Little Tokyo?", kind: 'starter' },
  { label: 'Save Iron & Embers to my favorites', kind: 'agentic' },
];

const FALLBACK_MODES = [
  {
    id: 'react',
    label: 'ReAct',
    description: 'Single agent: reason, call tools, observe, repeat until it can answer.',
  },
  {
    id: 'plan_execute',
    label: 'Plan & Execute',
    description:
      'A planner drafts a step list, an executor runs each step with tools, then a synthesiser answers.',
  },
  {
    id: 'multi_agent',
    label: 'Multi-agent crew',
    description:
      'Researcher (tools) -> Critic (reviews findings) -> Writer (final answer), supervised hand-offs.',
  },
];

function loadSavedMessages() {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.map((m) =>
      m.role === 'assistant' && m.run
        ? {
            ...m,
            run: {
              ...m.run,
              isStreaming: false,
              status: null,
            },
          }
        : m
    );
  } catch {
    return [];
  }
}

export function Chat() {
  const qc = useQueryClient();
  const { data: modesData, error: modesError, refetch: refetchModes } = useAgentModes();
  const decideApproval = useDecideApproval();

  const [messages, setMessages] = useState(loadSavedMessages);
  const [mode, setMode] = useState(() => {
    try {
      return sessionStorage.getItem(MODE_STORAGE_KEY) || 'react';
    } catch {
      return 'react';
    }
  });
  const [input, setInput] = useState('');
  const [streamError, setStreamError] = useState(null);
  const [memoryOpen, setMemoryOpen] = useState(true);
  const abortRef = useRef(null);
  const endRef = useRef(null);

  const modes = modesData?.items?.length ? modesData.items : FALLBACK_MODES;
  const activeModeObj = modes.find((m) => m.id === mode) || modes[0];
  const isStreaming = messages.some((m) => m.role === 'assistant' && m.run?.isStreaming);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // ignore storage quota errors
    }
  }, [messages]);

  useEffect(() => {
    try {
      sessionStorage.setItem(MODE_STORAGE_KEY, mode);
    } catch {
      // ignore
    }
  }, [mode]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const updateAssistantRun = (msgId, updater) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, run: updater(m.run) } : m))
    );
  };

  const handleSend = async (overrideText) => {
    const text = (overrideText !== undefined ? overrideText : input).trim();
    if (!text || isStreaming) return;

    setStreamError(null);
    if (overrideText === undefined) setInput('');

    const history = messages
      .map((m) => ({
        role: m.role,
        content: m.role === 'user' ? m.content : m.run?.content || '',
      }))
      .filter((m) => m.content);

    const userMsg = { id: `u_${Date.now()}`, role: 'user', content: text };
    const assistantId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const assistantMsg = {
      id: assistantId,
      role: 'assistant',
      run: createInitialRun(mode, Date.now()),
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await streamChat({
        body: { message: text, history, max_steps: 10, mode },
        signal: controller.signal,
        onEvent: (ev) => {
          updateAssistantRun(assistantId, (run) => applyAgentEvent(run, ev, Date.now()));
          if (
            ev.type === 'tool_result' &&
            ev.data?.name === 'save_favorite' &&
            ev.data?.ok &&
            !ev.data?.denied
          ) {
            qc.invalidateQueries({ queryKey: queryKeys.favorites });
          }
        },
      });
      // Ensure streaming flag clears even if stream closed without explicit done
      updateAssistantRun(assistantId, (run) =>
        run.isStreaming ? { ...run, isStreaming: false, status: null } : run
      );
    } catch (err) {
      if (err?.name === 'AbortError') {
        updateAssistantRun(assistantId, (run) => ({
          ...run,
          isStreaming: false,
          status: null,
          content: run.content || '_Stopped by user._',
        }));
      } else {
        setStreamError(err);
        updateAssistantRun(assistantId, (run) => ({
          ...run,
          isStreaming: false,
          status: null,
          error: {
            code: err?.code || 'stream_error',
            message: err?.message || 'Chat stream failed.',
          },
        }));
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
      }
    }
  };

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    setMessages([]);
    setStreamError(null);
    sessionStorage.removeItem(STORAGE_KEY);
  };

  const handleDecideApproval = async (msgId, callId, approved) => {
    updateAssistantRun(msgId, (run) => setApprovalSubmitting(run, callId, true));
    try {
      await decideApproval.mutateAsync({ callId, approved });
    } catch (err) {
      setStreamError(err);
      updateAssistantRun(msgId, (run) => setApprovalSubmitting(run, callId, false));
    }
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  return (
    <div className={`chat-layout${memoryOpen ? '' : ' memory-closed'}`}>
      <section className="chat-main" aria-label="Agent conversation">
        <div className="between">
          <div className="row">
            <button
              type="button"
              className="btn btn-sm"
              onClick={handleNewChat}
              disabled={messages.length === 0 && !isStreaming}
            >
              <Plus size={14} aria-hidden="true" />
              New chat
            </button>
          </div>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setMemoryOpen((v) => !v)}
            aria-expanded={memoryOpen}
          >
            {memoryOpen ? (
              <PanelRightClose size={14} aria-hidden="true" />
            ) : (
              <PanelRightOpen size={14} aria-hidden="true" />
            )}
            <span>{memoryOpen ? 'Hide memory' : 'Saved favourites'}</span>
          </button>
        </div>

        {modesError ? <ErrorBanner error={modesError} onRetry={refetchModes} /> : null}
        {streamError ? (
          <ErrorBanner error={streamError} onDismiss={() => setStreamError(null)} />
        ) : null}

        <div className="chat-messages" aria-live="polite" aria-relevant="additions text">
          {messages.length === 0 ? (
            <EmptyState
              title="Ask Connoisseur Companion"
              description="Discover California restaurants, inspect vibes and reviews, or ask the agent to save favourites with your approval."
            >
              <div className="row" style={{ justifyContent: 'center', marginTop: 12 }}>
                {STARTER_CHIPS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    className={`btn btn-sm${chip.kind === 'agentic' ? ' btn-primary' : ''}`}
                    onClick={() => handleSend(chip.label)}
                    disabled={isStreaming}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>
            </EmptyState>
          ) : (
            messages.map((msg) => {
              if (msg.role === 'user') {
                return (
                  <div key={msg.id} className="msg-user">
                    <div style={{ whiteSpace: 'pre-wrap' }}>{msg.content}</div>
                  </div>
                );
              }
              const run = msg.run;
              return (
                <article key={msg.id} className="msg-assistant" aria-label="Assistant response">
                  <div className="between">
                    <div className="row" style={{ gap: 6 }}>
                      <Badge variant="accent">{run.modeLabel || run.mode}</Badge>
                      {run.provider ? (
                        <span className="small muted mono">{run.provider}</span>
                      ) : null}
                      {run.truncated ? <Badge variant="warn">Truncated</Badge> : null}
                    </div>
                  </div>

                  <AgentTimeline
                    run={run}
                    onDecideApproval={(callId, approved) =>
                      handleDecideApproval(msg.id, callId, approved)
                    }
                  />

                  {run.error ? <ErrorBanner error={run.error} /> : null}

                  {run.content ? <Markdown>{run.content}</Markdown> : null}
                </article>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        <form
          className="composer-box"
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
        >
          <div className="stack" style={{ gap: 4 }}>
            <div className="between">
              <div
                className="segmented"
                role="radiogroup"
                aria-label="Agent reasoning mode"
              >
                {modes.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="radio"
                    aria-checked={mode === m.id}
                    className={`segmented-btn${mode === m.id ? ' active' : ''}`}
                    onClick={() => setMode(m.id)}
                    disabled={isStreaming}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            {activeModeObj?.description ? (
              <div className="small muted">{activeModeObj.description}</div>
            ) : null}
          </div>

          <div className="field">
            <label htmlFor="chat-composer" className="sr-only">
              Ask about California restaurants
            </label>
            <textarea
              id="chat-composer"
              className="textarea"
              rows={2}
              placeholder="Ask about restaurants, vibes, reviews, or save a favourite… (Enter to send, Shift+Enter for newline)"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              disabled={isStreaming}
            />
          </div>

          <div className="between">
            <span className="small muted">
              {isStreaming ? 'Agent running…' : 'Session stored in this tab only'}
            </span>
            <div className="row">
              {isStreaming ? (
                <button type="button" className="btn btn-danger btn-sm" onClick={handleStop}>
                  <Square size={14} aria-hidden="true" />
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={!input.trim()}
                >
                  <Send size={14} aria-hidden="true" />
                  Send
                </button>
              )}
            </div>
          </div>
        </form>
      </section>

      <MemoryPanel open={memoryOpen} />
    </div>
  );
}
