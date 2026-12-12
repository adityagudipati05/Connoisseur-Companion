import { useEffect, useState } from 'react';
import { BookOpen, Image as ImageIcon } from 'lucide-react';
import { mediaUrl } from '../api/client.js';
import { useRecipeCuisines, useRecipes } from '../api/hooks.js';
import { Badge } from '../components/Badge.jsx';
import { Card } from '../components/Card.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { RecipeModal } from '../components/RecipeModal.jsx';
import { Spinner } from '../components/Spinner.jsx';

const PAGE_SIZE = 24;

export function Recipes() {
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [offset, setOffset] = useState(0);
  const [selectedRecipe, setSelectedRecipe] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(qInput.trim());
      setOffset(0);
    }, 250);
    return () => clearTimeout(t);
  }, [qInput]);

  const { data, isLoading, error, refetch } = useRecipes({
    q: q || undefined,
    cuisine: cuisine || undefined,
    limit: PAGE_SIZE,
    offset,
  });
  const { data: cuisinesData } = useRecipeCuisines();

  const items = data?.items || [];
  const total = data?.total ?? 0;

  return (
    <div className="stack">
      <div className="between">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>Recipe gallery</h2>
          <p className="small muted" style={{ margin: '2px 0 0' }}>
            {total} {total === 1 ? 'recipe' : 'recipes'}
          </p>
        </div>
      </div>

      <Card>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="recipe-q" className="field-label">
              Search recipes
            </label>
            <input
              id="recipe-q"
              type="search"
              className="input"
              placeholder="Dish name or ingredient…"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="recipe-cuisine" className="field-label">
              Cuisine
            </label>
            <select
              id="recipe-cuisine"
              className="select"
              value={cuisine}
              onChange={(e) => {
                setCuisine(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All cuisines</option>
              {(cuisinesData?.items || []).map((c) => (
                <option key={c.value} value={c.value}>
                  {c.value} ({c.count})
                </option>
              ))}
            </select>
          </div>
        </div>
      </Card>

      {error ? <ErrorBanner error={error} onRetry={refetch} /> : null}

      {isLoading ? (
        <Card>
          <Spinner label="Loading recipes…" />
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No matching recipes"
          description="Try clearing the search query or cuisine filter."
          action={
            <button
              type="button"
              className="btn"
              onClick={() => {
                setQInput('');
                setQ('');
                setCuisine('');
                setOffset(0);
              }}
            >
              Reset filters
            </button>
          }
        />
      ) : (
        <>
          <div className="grid-3">
            {items.map((r) => {
              const src = mediaUrl(r.image_url);
              return (
                <Card key={r.id} className="stack" style={{ gap: 10 }}>
                  {src ? (
                    <img
                      src={src}
                      alt={r.name}
                      style={{
                        width: '100%',
                        height: 150,
                        objectFit: 'cover',
                        borderRadius: 'var(--radius-md)',
                        border: '1px solid var(--border)',
                      }}
                    />
                  ) : (
                    <div
                      className="card-subtle row"
                      style={{
                        height: 150,
                        justifyContent: 'center',
                        flexDirection: 'column',
                        gap: 6,
                        textAlign: 'center',
                      }}
                    >
                      <ImageIcon size={22} className="muted" aria-hidden="true" />
                      <span className="small muted">{r.name}</span>
                    </div>
                  )}

                  <div className="stack" style={{ gap: 4, flex: 1 }}>
                    <div style={{ fontWeight: 600, fontSize: 15 }}>{r.name}</div>
                    <div className="row" style={{ gap: 6 }}>
                      {r.cuisine ? <Badge>{r.cuisine}</Badge> : null}
                      {r.total_time ? (
                        <span className="small muted">{r.total_time}</span>
                      ) : null}
                    </div>
                    {r.image_description ? (
                      <p
                        className="small muted"
                        style={{
                          margin: '4px 0 0',
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                      >
                        {r.image_description}
                      </p>
                    ) : null}
                  </div>

                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setSelectedRecipe(r)}
                  >
                    View recipe
                  </button>
                </Card>
              );
            })}
          </div>

          <div className="between">
            <span className="small muted">
              Showing {offset + 1}–{Math.min(offset + items.length, total)} of {total}
            </span>
            <div className="row">
              <button
                type="button"
                className="btn btn-sm"
                disabled={offset === 0}
                onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
              >
                Previous
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={offset + PAGE_SIZE >= total}
                onClick={() => setOffset((o) => o + PAGE_SIZE)}
              >
                Next
              </button>
            </div>
          </div>
        </>
      )}

      <RecipeModal
        open={Boolean(selectedRecipe)}
        recipeId={selectedRecipe?.id}
        initialRecipe={selectedRecipe}
        onClose={() => setSelectedRecipe(null)}
      />
    </div>
  );
}
