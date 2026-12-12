import { useState } from 'react';
import { Check, Copy } from 'lucide-react';

export function JsonViewer({ data, maxHeight = 260 }) {
  const [copied, setCopied] = useState(false);
  const text = typeof data === 'string' ? data : JSON.stringify(data, null, 2);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(text || '');
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable in some non-HTTPS contexts; ignore silently
    }
  };

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        className="btn btn-sm"
        onClick={handleCopy}
        aria-label="Copy JSON"
        style={{ position: 'absolute', top: 6, right: 6, padding: '3px 8px', fontSize: 11 }}
      >
        {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
        <span>{copied ? 'Copied' : 'Copy'}</span>
      </button>
      <pre
        className="mono"
        style={{
          margin: 0,
          padding: '10px 12px',
          paddingRight: 72,
          borderRadius: 'var(--radius-md)',
          background: 'var(--surface-subtle)',
          border: '1px solid var(--border)',
          fontSize: 12,
          lineHeight: 1.45,
          overflow: 'auto',
          maxHeight,
          whiteSpace: 'pre-wrap',
          wordBreak: 'break-word',
        }}
      >
        {text}
      </pre>
    </div>
  );
}
