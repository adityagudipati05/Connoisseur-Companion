export function Spinner({ label, size = 16 }) {
  return (
    <span className="row" style={{ gap: 6, display: 'inline-flex' }}>
      <span
        className="spinner"
        style={{ width: size, height: size }}
        aria-hidden="true"
      />
      {label ? <span className="small muted">{label}</span> : null}
    </span>
  );
}
