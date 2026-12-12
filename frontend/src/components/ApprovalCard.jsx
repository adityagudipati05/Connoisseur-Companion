import { useEffect, useId, useRef, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { JsonViewer } from './JsonViewer.jsx';

export function ApprovalCard({ approval, onDecide }) {
  const titleId = useId();
  const descId = useId();
  const approveRef = useRef(null);
  const [remainingS, setRemainingS] = useState(() => {
    const elapsed = Math.floor((Date.now() - (approval.requestedAt || Date.now())) / 1000);
    return Math.max(0, (approval.timeout_s || 120) - elapsed);
  });

  useEffect(() => {
    approveRef.current?.focus();
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      const elapsed = Math.floor((Date.now() - (approval.requestedAt || Date.now())) / 1000);
      setRemainingS(Math.max(0, (approval.timeout_s || 120) - elapsed));
    }, 1000);
    return () => clearInterval(timer);
  }, [approval.requestedAt, approval.timeout_s]);

  const busy = approval.state === 'submitting' || remainingS === 0;

  return (
    <div
      className="approval-card"
      role="alertdialog"
      aria-labelledby={titleId}
      aria-describedby={descId}
    >
      <div className="between">
        <div className="row" style={{ gap: 8 }}>
          <ShieldAlert size={16} style={{ color: 'var(--accent)' }} aria-hidden="true" />
          <strong id={titleId} style={{ fontSize: 14 }}>
            Approval required
          </strong>
        </div>
        <span className="mono small muted" aria-live="off">
          {remainingS}s left
        </span>
      </div>

      <p id={descId} className="small" style={{ margin: 0 }}>
        The agent wants to run <code className="mono">{approval.tool}</code> with:
      </p>

      <JsonViewer data={approval.args || {}} maxHeight={120} />

      <div className="row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy}
          onClick={() => onDecide(approval.id, false)}
        >
          Deny
        </button>
        <button
          ref={approveRef}
          type="button"
          className="btn btn-sm btn-primary"
          disabled={busy}
          onClick={() => onDecide(approval.id, true)}
        >
          {approval.state === 'submitting' ? 'Sending…' : 'Approve'}
        </button>
      </div>
    </div>
  );
}
