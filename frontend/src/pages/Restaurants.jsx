import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Pencil, Plus, Trash2, UtensilsCrossed } from 'lucide-react';
import {
  useDeleteRestaurant,
  useRestaurantFacets,
  useRestaurants,
} from '../api/hooks.js';
import { Badge } from '../components/Badge.jsx';
import { Card } from '../components/Card.jsx';
import { Dialog } from '../components/Dialog.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { PriceSymbols } from '../components/PriceSymbols.jsx';
import { RatingStars } from '../components/RatingStars.jsx';
import { RestaurantFormDialog } from '../components/RestaurantFormDialog.jsx';
import { Spinner } from '../components/Spinner.jsx';

const PAGE_SIZE = 20;

export function Restaurants() {
  const [qInput, setQInput] = useState('');
  const [q, setQ] = useState('');
  const [cuisine, setCuisine] = useState('');
  const [location, setLocation] = useState('');
  const [minRating, setMinRating] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [sort, setSort] = useState('name');
  const [offset, setOffset] = useState(0);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [confirmDelete, setConfirmDelete] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      setQ(qInput.trim());
      setOffset(0);
    }, 250);
    return () => clearTimeout(t);
  }, [qInput]);

  const queryParams = {
    q: q || undefined,
    cuisine: cuisine || undefined,
    location: location || undefined,
    min_rating: minRating || undefined,
    max_price: maxPrice || undefined,
    sort,
    limit: PAGE_SIZE,
    offset,
  };

  const { data, isLoading, error, refetch } = useRestaurants(queryParams);
  const { data: facets } = useRestaurantFacets();
  const deleteMutation = useDeleteRestaurant();

  const items = data?.items || [];
  const total = data?.total ?? 0;

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    const target = confirmDelete;
    setConfirmDelete(null);
    try {
      await deleteMutation.mutateAsync(target.id);
    } catch {
      // deleteMutation.error is shown via ErrorBanner and optimistic state rolls back automatically
    }
  };

  const resetFilters = () => {
    setQInput('');
    setQ('');
    setCuisine('');
    setLocation('');
    setMinRating('');
    setMaxPrice('');
    setSort('name');
    setOffset(0);
  };

  return (
    <div className="stack">
      <div className="between">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>Directory</h2>
          <p className="small muted" style={{ margin: '2px 0 0' }}>
            {total} {total === 1 ? 'restaurant' : 'restaurants'} matching filters
          </p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setEditing(null);
            setFormOpen(true);
          }}
        >
          <Plus size={16} aria-hidden="true" />
          Add restaurant
        </button>
      </div>

      <Card className="stack">
        <div className="grid-3">
          <div className="field">
            <label htmlFor="filter-q" className="field-label">
              Search
            </label>
            <input
              id="filter-q"
              type="search"
              className="input"
              placeholder="Name, dish, vibe…"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="filter-cuisine" className="field-label">
              Cuisine
            </label>
            <select
              id="filter-cuisine"
              className="select"
              value={cuisine}
              onChange={(e) => {
                setCuisine(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All cuisines</option>
              {(facets?.cuisines || []).map((f) => (
                <option key={f.value} value={f.value}>
                  {f.value} ({f.count})
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="filter-location" className="field-label">
              Location
            </label>
            <select
              id="filter-location"
              className="select"
              value={location}
              onChange={(e) => {
                setLocation(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">All locations</option>
              {(facets?.locations || []).map((f) => (
                <option key={f.value} value={f.value}>
                  {f.value} ({f.count})
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="filter-rating" className="field-label">
              Min rating
            </label>
            <select
              id="filter-rating"
              className="select"
              value={minRating}
              onChange={(e) => {
                setMinRating(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">Any rating</option>
              <option value="3">3.0+</option>
              <option value="3.5">3.5+</option>
              <option value="4">4.0+</option>
              <option value="4.5">4.5+</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="filter-price" className="field-label">
              Max price
            </label>
            <select
              id="filter-price"
              className="select"
              value={maxPrice}
              onChange={(e) => {
                setMaxPrice(e.target.value);
                setOffset(0);
              }}
            >
              <option value="">Any price</option>
              <option value="1">$ (1)</option>
              <option value="2">$$ (2)</option>
              <option value="3">$$$ (3)</option>
              <option value="4">$$$$ (4)</option>
            </select>
          </div>

          <div className="field">
            <label htmlFor="filter-sort" className="field-label">
              Sort by
            </label>
            <select
              id="filter-sort"
              className="select"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setOffset(0);
              }}
            >
              <option value="name">Name (A–Z)</option>
              <option value="rating">Rating (highest)</option>
              <option value="price">Price (lowest)</option>
            </select>
          </div>
        </div>
      </Card>

      {error ? <ErrorBanner error={error} onRetry={refetch} /> : null}
      {deleteMutation.error ? (
        <ErrorBanner error={deleteMutation.error} />
      ) : null}

      {isLoading ? (
        <Card>
          <Spinner label="Loading restaurants…" />
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={UtensilsCrossed}
          title="No matching restaurants"
          description="Try broadening your search or clearing one of the active filters."
          action={
            <button type="button" className="btn" onClick={resetFilters}>
              Clear filters
            </button>
          }
        />
      ) : (
        <>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Cuisine</th>
                  <th>Location</th>
                  <th>Rating</th>
                  <th>Price</th>
                  <th>Vibes</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Link
                        to={`/restaurants/${r.id}`}
                        style={{ fontWeight: 600 }}
                      >
                        {r.name}
                      </Link>
                      {r.type ? (
                        <div className="small muted">{r.type}</div>
                      ) : null}
                    </td>
                    <td>{r.cuisine || <span className="muted">—</span>}</td>
                    <td>{r.location || <span className="muted">—</span>}</td>
                    <td>
                      <RatingStars rating={r.rating} />
                    </td>
                    <td>
                      <PriceSymbols
                        priceRange={r.price_range}
                        symbols={r.price_symbols}
                      />
                    </td>
                    <td>
                      <div className="row" style={{ gap: 4 }}>
                        {(r.vibes || []).slice(0, 4).map((v) => (
                          <Badge key={v}>{v}</Badge>
                        ))}
                      </div>
                    </td>
                    <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                      <div className="row" style={{ justifyContent: 'flex-end' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          aria-label={`Edit ${r.name}`}
                          onClick={() => {
                            setEditing(r);
                            setFormOpen(true);
                          }}
                        >
                          <Pencil size={14} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          aria-label={`Delete ${r.name}`}
                          onClick={() => setConfirmDelete(r)}
                        >
                          <Trash2 size={14} aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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

      <RestaurantFormDialog
        open={formOpen}
        onClose={() => setFormOpen(false)}
        restaurant={editing}
      />

      <Dialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        title="Delete restaurant"
        maxWidth={440}
      >
        <p style={{ marginBottom: 16 }}>
          Remove <strong>{confirmDelete?.name}</strong> from the directory? This cannot be undone.
        </p>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn"
            onClick={() => setConfirmDelete(null)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={handleConfirmDelete}
          >
            Delete
          </button>
        </div>
      </Dialog>
    </div>
  );
}
