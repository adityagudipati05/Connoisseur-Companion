import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, MapPin, Pencil, Trash2 } from 'lucide-react';
import { useDeleteRestaurant, useRestaurant } from '../api/hooks.js';
import { Badge } from '../components/Badge.jsx';
import { Card } from '../components/Card.jsx';
import { Dialog } from '../components/Dialog.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { PriceSymbols } from '../components/PriceSymbols.jsx';
import { RatingStars } from '../components/RatingStars.jsx';
import { RestaurantFormDialog } from '../components/RestaurantFormDialog.jsx';
import { Spinner } from '../components/Spinner.jsx';

export function RestaurantDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: restaurant, isLoading, error, refetch } = useRestaurant(id);
  const deleteMutation = useDeleteRestaurant();

  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  const handleDelete = async () => {
    setConfirmDelete(false);
    try {
      await deleteMutation.mutateAsync(Number(id));
      navigate('/restaurants');
    } catch {
      // error displayed below
    }
  };

  if (isLoading) {
    return (
      <Card>
        <Spinner label="Loading restaurant details…" />
      </Card>
    );
  }

  if (error) {
    return (
      <div className="stack">
        <Link to="/restaurants" className="row small" style={{ alignSelf: 'flex-start' }}>
          <ArrowLeft size={14} aria-hidden="true" />
          Back to restaurants
        </Link>
        <ErrorBanner error={error} onRetry={refetch} />
      </div>
    );
  }

  if (!restaurant) {
    return (
      <EmptyState
        title="Restaurant not found"
        action={
          <Link to="/restaurants" className="btn">
            Back to restaurants
          </Link>
        }
      />
    );
  }

  const reviews = restaurant.reviews || [];

  return (
    <div className="stack">
      <div className="between">
        <Link to="/restaurants" className="row small">
          <ArrowLeft size={14} aria-hidden="true" />
          Back to restaurants
        </Link>
        <div className="row">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setEditOpen(true)}
          >
            <Pencil size={14} aria-hidden="true" />
            Edit
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={() => setConfirmDelete(true)}
          >
            <Trash2 size={14} aria-hidden="true" />
            Delete
          </button>
        </div>
      </div>

      {deleteMutation.error ? <ErrorBanner error={deleteMutation.error} /> : null}

      <Card className="stack">
        <div className="between" style={{ alignItems: 'flex-start' }}>
          <div className="stack" style={{ gap: 6 }}>
            <h2 style={{ fontSize: 22, fontWeight: 600, margin: 0 }}>{restaurant.name}</h2>
            <div className="row small muted" style={{ gap: 12 }}>
              {restaurant.location ? (
                <span className="row" style={{ gap: 4 }}>
                  <MapPin size={14} aria-hidden="true" />
                  {restaurant.location}
                </span>
              ) : null}
              {restaurant.cuisine ? <span>{restaurant.cuisine}</span> : null}
              {restaurant.type ? <span>{restaurant.type}</span> : null}
              <Badge>source: {restaurant.source}</Badge>
            </div>
          </div>

          <div className="row" style={{ gap: 12 }}>
            <RatingStars rating={restaurant.rating} />
            <PriceSymbols
              priceRange={restaurant.price_range}
              symbols={restaurant.price_symbols}
            />
          </div>
        </div>

        {restaurant.description ? <p style={{ margin: 0 }}>{restaurant.description}</p> : null}

        {restaurant.environment ? (
          <div className="small">
            <strong>Environment:</strong> {restaurant.environment}
          </div>
        ) : null}

        {restaurant.vibes?.length > 0 ? (
          <div className="row" style={{ gap: 6 }}>
            <span className="small muted">Vibes:</span>
            {restaurant.vibes.map((v) => (
              <Badge key={v} variant="accent">
                {v}
              </Badge>
            ))}
          </div>
        ) : null}

        <div className="grid-2">
          <Card subtle>
            <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Signature dishes</h3>
            {restaurant.signatures?.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {restaurant.signatures.map((s, idx) => (
                  <li key={`${s}-${idx}`} className="small">
                    {s}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted" style={{ margin: 0 }}>
                None listed
              </p>
            )}
          </Card>

          <Card subtle>
            <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Shortcomings</h3>
            {restaurant.shortcomings?.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {restaurant.shortcomings.map((s, idx) => (
                  <li key={`${s}-${idx}`} className="small">
                    {s}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="small muted" style={{ margin: 0 }}>
                None noted
              </p>
            )}
          </Card>
        </div>
      </Card>

      <section className="stack" aria-label="Customer reviews">
        <h3 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>
          Reviews ({reviews.length})
        </h3>
        {reviews.length === 0 ? (
          <EmptyState
            title="No reviews yet"
            description="No user reviews are linked to this restaurant."
          />
        ) : (
          <div className="stack">
            {reviews.map((rev) => (
              <Card key={rev.id} className="stack" style={{ gap: 8 }}>
                <div className="between">
                  <div className="row">
                    <strong>{rev.reviewer || 'Anonymous diner'}</strong>
                    {rev.visit_date ? (
                      <span className="small muted">{rev.visit_date}</span>
                    ) : null}
                  </div>
                  <RatingStars rating={rev.rating} />
                </div>

                {rev.review_text ? (
                  <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{rev.review_text}</p>
                ) : null}

                {rev.image_descriptions?.length > 0 ? (
                  <div className="stack" style={{ gap: 4 }}>
                    <span className="small muted">Photo captions:</span>
                    {rev.image_descriptions.map((desc, idx) => (
                      <div key={idx} className="card-subtle small">
                        {desc}
                      </div>
                    ))}
                  </div>
                ) : null}
              </Card>
            ))}
          </div>
        )}
      </section>

      <RestaurantFormDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        restaurant={restaurant}
      />

      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete restaurant"
        maxWidth={440}
      >
        <p style={{ marginBottom: 16 }}>
          Delete <strong>{restaurant.name}</strong>? This cannot be undone.
        </p>
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="btn"
            onClick={() => setConfirmDelete(false)}
          >
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-danger"
            onClick={handleDelete}
          >
            Delete
          </button>
        </div>
      </Dialog>
    </div>
  );
}
