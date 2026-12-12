import { Star } from 'lucide-react';

export function RatingStars({ rating }) {
  if (rating === null || rating === undefined) {
    return <span className="small muted">No rating</span>;
  }
  const num = Number(rating);
  const filled = Math.round(num);
  return (
    <span
      className="row"
      style={{ gap: 4, display: 'inline-flex' }}
      aria-label={`Rated ${num.toFixed(1)} out of 5`}
    >
      <span className="row" style={{ gap: 1 }} aria-hidden="true">
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            size={13}
            fill={n <= filled ? 'currentColor' : 'none'}
            style={{ color: n <= filled ? 'var(--accent)' : 'var(--border-strong)' }}
          />
        ))}
      </span>
      <span className="small" style={{ fontWeight: 500 }}>
        {num.toFixed(1)}
      </span>
    </span>
  );
}
