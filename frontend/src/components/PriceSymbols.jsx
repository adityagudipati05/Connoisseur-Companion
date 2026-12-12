export function PriceSymbols({ priceRange, symbols }) {
  const count = priceRange ?? (symbols ? symbols.length : 0);
  if (!count) {
    return <span className="small muted">—</span>;
  }
  const active = '$'.repeat(Math.min(4, Math.max(1, count)));
  const rest = '$'.repeat(Math.max(0, 4 - active.length));
  return (
    <span
      className="mono small"
      aria-label={`Price tier ${count} of 4`}
      title={`Price tier ${count} of 4`}
    >
      <span style={{ fontWeight: 600 }}>{active}</span>
      <span style={{ opacity: 0.3 }}>{rest}</span>
    </span>
  );
}
