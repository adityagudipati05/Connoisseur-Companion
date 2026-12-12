export function Badge({ variant = 'neutral', className = '', title, children, ...props }) {
  const variantClass = variant === 'neutral' ? '' : `badge-${variant}`;
  return (
    <span className={`badge ${variantClass} ${className}`.trim()} title={title} {...props}>
      {children}
    </span>
  );
}
