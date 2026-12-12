export function Card({ subtle = false, className = '', children, ...props }) {
  const base = subtle ? 'card-subtle' : 'card';
  return (
    <div className={`${base} ${className}`.trim()} {...props}>
      {children}
    </div>
  );
}
