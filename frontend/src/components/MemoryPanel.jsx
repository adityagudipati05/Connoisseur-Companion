import { Bookmark, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useDeleteFavorite, useFavorites } from '../api/hooks.js';
import { Card } from './Card.jsx';
import { ErrorBanner } from './ErrorBanner.jsx';
import { Spinner } from './Spinner.jsx';

export function MemoryPanel({ open }) {
  const { data, isLoading, error, refetch } = useFavorites();
  const deleteFav = useDeleteFavorite();

  if (!open) return null;

  const items = data?.items || [];

  return (
    <aside aria-label="Agent long-term memory" className="card stack">
      <div className="between">
        <div className="row" style={{ gap: 8 }}>
          <Bookmark size={16} aria-hidden="true" />
          <h2 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Saved favourites</h2>
        </div>
        <span className="small muted">{items.length}</span>
      </div>

      <p className="small muted" style={{ margin: 0 }}>
        Long-term memory saved by the agent when you approve <code>save_favorite</code>.
      </p>

      {error ? <ErrorBanner error={error} onRetry={refetch} /> : null}
      {deleteFav.error ? <ErrorBanner error={deleteFav.error} /> : null}

      {isLoading ? (
        <Spinner label="Loading favourites…" />
      ) : items.length === 0 ? (
        <div className="card-subtle small muted">
          No saved favourites yet. Ask the agent to save a restaurant!
        </div>
      ) : (
        <div className="stack" style={{ gap: 8 }}>
          {items.map((fav) => (
            <Card key={fav.id} subtle className="stack" style={{ gap: 4 }}>
              <div className="between" style={{ alignItems: 'flex-start' }}>
                {fav.restaurant_id ? (
                  <Link
                    to={`/restaurants/${fav.restaurant_id}`}
                    style={{ fontWeight: 600, fontSize: 14 }}
                  >
                    {fav.restaurant_name}
                  </Link>
                ) : (
                  <strong style={{ fontSize: 14 }}>{fav.restaurant_name}</strong>
                )}
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => deleteFav.mutate(fav.id)}
                  disabled={deleteFav.isPending}
                  aria-label={`Remove ${fav.restaurant_name} from favourites`}
                  title="Remove favourite"
                >
                  <Trash2 size={14} aria-hidden="true" />
                </button>
              </div>
              {fav.note ? <div className="small">{fav.note}</div> : null}
              {fav.created_at ? (
                <div className="small muted" style={{ fontSize: 11 }}>
                  {new Date(fav.created_at).toLocaleString()}
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}
    </aside>
  );
}
