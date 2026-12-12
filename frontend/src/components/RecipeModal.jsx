import { useNavigate } from 'react-router-dom';
import { Image as ImageIcon, Search } from 'lucide-react';
import { mediaUrl } from '../api/client.js';
import { useRecipe } from '../api/hooks.js';
import { Badge } from './Badge.jsx';
import { Dialog } from './Dialog.jsx';
import { ErrorBanner } from './ErrorBanner.jsx';
import { Spinner } from './Spinner.jsx';

export function RecipeModal({ recipeId, initialRecipe = null, open, onClose }) {
  const navigate = useNavigate();
  const { data: fetched, isLoading, error } = useRecipe(open ? recipeId : null);
  const recipe = fetched || initialRecipe;

  const handleFindSimilar = () => {
    const id = recipe?.id || recipeId;
    onClose();
    if (id) {
      navigate(`/search?tab=similar&recipeId=${encodeURIComponent(id)}`);
    }
  };

  const imgSrc = mediaUrl(recipe?.image_url);

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={recipe?.name || 'Recipe details'}
      maxWidth={720}
    >
      {error ? <ErrorBanner error={error} /> : null}
      {isLoading && !recipe ? (
        <Spinner label="Loading recipe…" />
      ) : recipe ? (
        <div className="stack">
          <div className="row" style={{ gap: 8 }}>
            {recipe.cuisine ? <Badge variant="accent">{recipe.cuisine}</Badge> : null}
            {recipe.servings ? <Badge>{recipe.servings} servings</Badge> : null}
            {recipe.total_time ? <Badge>Total: {recipe.total_time}</Badge> : null}
            {recipe.prep_time ? <Badge>Prep: {recipe.prep_time}</Badge> : null}
            {recipe.cook_time ? <Badge>Cook: {recipe.cook_time}</Badge> : null}
          </div>

          {imgSrc ? (
            <img
              src={imgSrc}
              alt={recipe.name}
              style={{
                width: '100%',
                maxHeight: 280,
                objectFit: 'cover',
                borderRadius: 'var(--radius-md)',
                border: '1px solid var(--border)',
              }}
            />
          ) : (
            <div
              className="card-subtle row"
              style={{
                justifyContent: 'center',
                minHeight: 140,
                flexDirection: 'column',
                gap: 6,
              }}
            >
              <ImageIcon size={24} className="muted" aria-hidden="true" />
              <span className="small muted">{recipe.name} (image not downloaded)</span>
            </div>
          )}

          {recipe.image_description ? (
            <div className="card-subtle">
              <div className="small muted" style={{ marginBottom: 4 }}>
                Image caption
              </div>
              <div className="small">{recipe.image_description}</div>
            </div>
          ) : null}

          <div className="grid-2">
            <div className="card-subtle">
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Ingredients</h3>
              {recipe.ingredients?.length > 0 ? (
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {recipe.ingredients.map((item, idx) => (
                    <li key={idx} className="small">
                      {item}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="small muted" style={{ margin: 0 }}>
                  None listed
                </p>
              )}
            </div>

            <div className="card-subtle">
              <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 8 }}>Directions</h3>
              {recipe.directions?.length > 0 ? (
                <ol style={{ margin: 0, paddingLeft: 18 }}>
                  {recipe.directions.map((step, idx) => (
                    <li key={idx} className="small" style={{ marginBottom: 4 }}>
                      {step}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="small muted" style={{ margin: 0 }}>
                  None listed
                </p>
              )}
            </div>
          </div>

          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Close
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleFindSimilar}
            >
              <Search size={14} aria-hidden="true" />
              Find similar images
            </button>
          </div>
        </div>
      ) : null}
    </Dialog>
  );
}
