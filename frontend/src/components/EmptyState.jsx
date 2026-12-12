export function EmptyState({ icon: Icon, title, description, action, children }) {
  return (
    <div className="empty-state">
      {Icon ? (
        <div style={{ marginBottom: 10, opacity: 0.7 }}>
          <Icon size={28} aria-hidden="true" />
        </div>
      ) : null}
      <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6, color: 'var(--text)' }}>
        {title}
      </h2>
      {description ? (
        <p className="small muted" style={{ maxWidth: 460, margin: '0 auto 14px' }}>
          {description}
        </p>
      ) : null}
      {action ? <div style={{ marginTop: 12 }}>{action}</div> : null}
      {children}
    </div>
  );
}
