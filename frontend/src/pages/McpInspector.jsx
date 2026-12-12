import { useEffect, useState } from 'react';
import { FileText, FolderRoot, Play, Terminal } from 'lucide-react';
import { useMcpCallTool, useMcpInfo, useMcpReadResource } from '../api/hooks.js';
import { Badge } from '../components/Badge.jsx';
import { Card } from '../components/Card.jsx';
import { Dialog } from '../components/Dialog.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { JsonViewer } from '../components/JsonViewer.jsx';
import { Spinner } from '../components/Spinner.jsx';

const WRITE_TOOLS = new Set(['save_favorite']);

function defaultValuesForSchema(schema) {
  const props = schema?.properties || {};
  const defaults = {};
  for (const [key, prop] of Object.entries(props)) {
    if (prop.default !== undefined) {
      defaults[key] = prop.default;
    } else if (prop.type === 'boolean') {
      defaults[key] = false;
    } else {
      defaults[key] = '';
    }
  }
  return defaults;
}

function buildArguments(schema, values) {
  const props = schema?.properties || {};
  const required = new Set(schema?.required || []);
  const args = {};
  for (const [key, prop] of Object.entries(props)) {
    const val = values[key];
    if (prop.type === 'boolean') {
      args[key] = Boolean(val);
      continue;
    }
    if (val === '' || val === undefined || val === null) {
      if (required.has(key)) {
        args[key] = '';
      }
      continue;
    }
    if (prop.type === 'integer') {
      const parsed = parseInt(val, 10);
      if (!Number.isNaN(parsed)) args[key] = parsed;
    } else if (prop.type === 'number') {
      const parsed = Number(val);
      if (!Number.isNaN(parsed)) args[key] = parsed;
    } else {
      args[key] = String(val);
    }
  }
  return args;
}

function ToolRunnerCard({ tool }) {
  const isWrite = WRITE_TOOLS.has(tool.name);
  const schema = tool.input_schema || { properties: {}, required: [] };
  const props = Object.entries(schema.properties || {});
  const required = new Set(schema.required || []);

  const [values, setValues] = useState(() => defaultValuesForSchema(schema));
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [showRaw, setShowRaw] = useState(false);
  const callMutation = useMcpCallTool();

  const executeCall = () => {
    const args = buildArguments(schema, values);
    callMutation.mutate({ name: tool.name, args });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isWrite) {
      setConfirmOpen(true);
    } else {
      executeCall();
    }
  };

  return (
    <Card className="stack">
      <div className="between" style={{ alignItems: 'flex-start' }}>
        <div className="stack" style={{ gap: 4 }}>
          <div className="row" style={{ gap: 8 }}>
            <span className="mono" style={{ fontWeight: 600 }}>
              {tool.name}
            </span>
            {isWrite ? <Badge variant="warn">writes data</Badge> : null}
          </div>
          {tool.description ? (
            <p className="small muted" style={{ margin: 0 }}>
              {tool.description}
            </p>
          ) : null}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="stack">
        {props.length > 0 ? (
          <div className="grid-2">
            {props.map(([key, prop]) => {
              const inputId = `mcp-${tool.name}-${key}`;
              const isReq = required.has(key);
              const type = prop.type || 'string';

              if (type === 'boolean') {
                return (
                  <label
                    key={key}
                    htmlFor={inputId}
                    className="row small"
                    style={{ cursor: 'pointer', paddingTop: 6 }}
                  >
                    <input
                      id={inputId}
                      type="checkbox"
                      checked={Boolean(values[key])}
                      onChange={(e) =>
                        setValues((v) => ({ ...v, [key]: e.target.checked }))
                      }
                    />
                    <span className="mono">{key}</span>
                  </label>
                );
              }

              return (
                <div key={key} className="field">
                  <label htmlFor={inputId} className="field-label">
                    <span className="mono">{key}</span>
                    {isReq ? ' *' : ' (optional)'}
                  </label>
                  <input
                    id={inputId}
                    type={type === 'integer' || type === 'number' ? 'number' : 'text'}
                    required={isReq}
                    className="input"
                    placeholder={prop.description || type}
                    value={values[key] ?? ''}
                    onChange={(e) =>
                      setValues((v) => ({ ...v, [key]: e.target.value }))
                    }
                  />
                </div>
              );
            })}
          </div>
        ) : (
          <div className="small muted">No arguments required.</div>
        )}

        <div className="row">
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={callMutation.isPending}
          >
            {callMutation.isPending ? (
              <Spinner size={12} label="Calling…" />
            ) : (
              <>
                <Play size={13} aria-hidden="true" />
                Call {tool.name}
              </>
            )}
          </button>
        </div>
      </form>

      {callMutation.error ? <ErrorBanner error={callMutation.error} /> : null}

      {callMutation.data ? (
        <div className="stack" style={{ gap: 8 }}>
          <div className="between">
            <div className="row">
              <Badge variant={callMutation.data.ok ? 'ok' : 'danger'}>
                ok: {String(callMutation.data.ok)}
              </Badge>
              <span className="small muted">Parsed result</span>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => setShowRaw((v) => !v)}
            >
              {showRaw ? 'Hide raw' : 'Show raw'}
            </button>
          </div>
          <JsonViewer data={callMutation.data.result} maxHeight={260} />
          {showRaw ? (
            <div>
              <div className="small muted" style={{ marginBottom: 4 }}>
                Raw text response
              </div>
              <JsonViewer data={callMutation.data.raw} maxHeight={180} />
            </div>
          ) : null}
        </div>
      ) : null}

      <Dialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title={`Confirm write tool: ${tool.name}`}
        maxWidth={460}
      >
        <div className="stack">
          <p className="small" style={{ margin: 0 }}>
            This MCP tool modifies persistent data (<code>{tool.name}</code>). Call it with these
            arguments?
          </p>
          <JsonViewer data={buildArguments(schema, values)} maxHeight={140} />
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button
              type="button"
              className="btn"
              onClick={() => setConfirmOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setConfirmOpen(false);
                executeCall();
              }}
            >
              Confirm & Call
            </button>
          </div>
        </div>
      </Dialog>
    </Card>
  );
}

export function McpInspector() {
  const { data: info, isLoading, error, refetch } = useMcpInfo();
  const [selectedUri, setSelectedUri] = useState('');

  useEffect(() => {
    if (!selectedUri && info?.resources?.length > 0) {
      setSelectedUri(info.resources[0].uri);
    }
  }, [info, selectedUri]);

  const {
    data: resourceData,
    isLoading: resLoading,
    error: resError,
  } = useMcpReadResource(selectedUri);

  if (isLoading) {
    return (
      <Card>
        <Spinner label="Inspecting MCP server…" />
      </Card>
    );
  }

  if (error) {
    return <ErrorBanner error={error} onRetry={refetch} />;
  }

  if (!info) {
    return <EmptyState icon={Terminal} title="MCP info unavailable" />;
  }

  return (
    <div className="stack">
      <div className="between">
        <div className="row" style={{ gap: 10 }}>
          <h2 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>{info.server}</h2>
          <Badge variant={info.connected ? 'ok' : 'danger'}>
            {info.connected ? 'Connected' : 'Disconnected'}
          </Badge>
        </div>
        <span className="small muted">
          {info.tools?.length || 0} tools · {info.resources?.length || 0} resources ·{' '}
          {info.roots?.length || 0} roots
        </span>
      </div>

      {/* Tools */}
      <section className="stack" aria-label="MCP Tools">
        <h3 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Tools</h3>
        <div className="stack">
          {(info.tools || []).map((tool) => (
            <ToolRunnerCard key={tool.name} tool={tool} />
          ))}
        </div>
      </section>

      {/* Resources */}
      <section className="stack" aria-label="MCP Resources">
        <h3 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Resources</h3>
        {info.resources?.length === 0 ? (
          <EmptyState icon={FileText} title="No MCP resources exposed" />
        ) : (
          <Card className="stack">
            <div className="field">
              <label htmlFor="mcp-resource-select" className="field-label">
                Select resource URI
              </label>
              <select
                id="mcp-resource-select"
                className="select"
                value={selectedUri}
                onChange={(e) => setSelectedUri(e.target.value)}
              >
                {info.resources.map((r) => (
                  <option key={r.uri} value={r.uri}>
                    {r.name} ({r.uri})
                  </option>
                ))}
              </select>
            </div>

            {resError ? <ErrorBanner error={resError} /> : null}
            {resLoading ? (
              <Spinner label="Reading resource…" />
            ) : resourceData ? (
              <div className="stack" style={{ gap: 6 }}>
                <div className="between small muted">
                  <span className="mono">{resourceData.uri}</span>
                  <span>
                    {resourceData.length?.toLocaleString()} chars
                    {resourceData.truncated ? ' (truncated to 50,000)' : ''}
                  </span>
                </div>
                {resourceData.truncated ? (
                  <Badge variant="warn">Content truncated at 50,000 characters</Badge>
                ) : null}
                <pre
                  className="mono"
                  style={{
                    margin: 0,
                    padding: 12,
                    borderRadius: 'var(--radius-md)',
                    background: 'var(--surface-subtle)',
                    border: '1px solid var(--border)',
                    maxHeight: 320,
                    overflow: 'auto',
                    fontSize: 12,
                    whiteSpace: 'pre-wrap',
                  }}
                >
                  {resourceData.text}
                </pre>
              </div>
            ) : null}
          </Card>
        )}
      </section>

      {/* Roots */}
      <section className="stack" aria-label="MCP Roots">
        <h3 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>Roots</h3>
        {info.roots?.length === 0 ? (
          <EmptyState icon={FolderRoot} title="No MCP roots" />
        ) : (
          <Card className="stack" style={{ gap: 8 }}>
            {info.roots.map((root) => (
              <div key={root.uri} className="between card-subtle">
                <strong>{root.name}</strong>
                <span className="mono small muted">{root.uri}</span>
              </div>
            ))}
          </Card>
        )}
      </section>
    </div>
  );
}
