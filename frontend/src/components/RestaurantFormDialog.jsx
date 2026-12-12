import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import {
  useCreateRestaurant,
  useExtractRestaurant,
  useUpdateRestaurant,
} from '../api/hooks.js';
import { Badge } from './Badge.jsx';
import { Dialog } from './Dialog.jsx';
import { ErrorBanner } from './ErrorBanner.jsx';
import { Spinner } from './Spinner.jsx';

const EMPTY_FORM = {
  name: '',
  location: '',
  type: '',
  cuisine: '',
  rating: '',
  price_range: '',
  signatures: '',
  vibes: '',
  environment: '',
  description: '',
  shortcomings: '',
};

function toFormState(r) {
  if (!r) return { ...EMPTY_FORM };
  return {
    name: r.name || '',
    location: r.location || '',
    type: r.type || '',
    cuisine: r.cuisine || '',
    rating: r.rating !== null && r.rating !== undefined ? String(r.rating) : '',
    price_range:
      r.price_range !== null && r.price_range !== undefined ? String(r.price_range) : '',
    signatures: Array.isArray(r.signatures) ? r.signatures.join(', ') : '',
    vibes: Array.isArray(r.vibes) ? r.vibes.join(', ') : '',
    environment: r.environment || '',
    description: r.description || '',
    shortcomings: Array.isArray(r.shortcomings) ? r.shortcomings.join(', ') : '',
  };
}

function splitList(str) {
  return str
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function toPayload(form) {
  return {
    name: form.name.trim(),
    location: form.location.trim() || null,
    type: form.type.trim() || null,
    cuisine: form.cuisine.trim() || null,
    rating: form.rating === '' ? null : Number(form.rating),
    price_range: form.price_range === '' ? null : Number(form.price_range),
    signatures: splitList(form.signatures),
    vibes: splitList(form.vibes),
    environment: form.environment.trim() || null,
    description: form.description.trim() || null,
    shortcomings: splitList(form.shortcomings),
  };
}

function mapFieldErrors(error) {
  const map = {};
  const details = error?.details;
  if (Array.isArray(details)) {
    for (const item of details) {
      const loc = Array.isArray(item.loc) ? item.loc : [];
      const field = loc[loc.length - 1];
      if (field && item.msg) {
        map[String(field)] = item.msg;
      }
    }
  }
  if (error?.code === 'duplicate_name') {
    map.name = error.message;
  }
  return map;
}

export function RestaurantFormDialog({ open, onClose, restaurant = null, onSaved }) {
  const isEdit = Boolean(restaurant);
  const [mode, setMode] = useState('manual'); // 'manual' | 'paste'
  const [paragraph, setParagraph] = useState('');
  const [extractNotice, setExtractNotice] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitError, setSubmitError] = useState(null);
  const [fieldErrors, setFieldErrors] = useState({});

  const extractMutation = useExtractRestaurant();
  const createMutation = useCreateRestaurant();
  const updateMutation = useUpdateRestaurant();

  useEffect(() => {
    if (open) {
      setMode('manual');
      setParagraph('');
      setExtractNotice(null);
      setSubmitError(null);
      setFieldErrors({});
      setForm(toFormState(restaurant));
    }
  }, [open, restaurant]);

  const handleExtract = async () => {
    setSubmitError(null);
    setFieldErrors({});
    try {
      const res = await extractMutation.mutateAsync(paragraph);
      setForm(toFormState(res.draft));
      setExtractNotice(`Draft extracted via ${res.provider}. Review fields below before saving.`);
      setMode('manual');
    } catch (err) {
      setSubmitError(err);
      setFieldErrors(mapFieldErrors(err));
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitError(null);
    setFieldErrors({});
    const payload = toPayload(form);

    try {
      const saved = isEdit
        ? await updateMutation.mutateAsync({ id: restaurant.id, patch: payload })
        : await createMutation.mutateAsync(payload);
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setSubmitError(err);
      setFieldErrors(mapFieldErrors(err));
    }
  };

  const isSaving = createMutation.isPending || updateMutation.isPending;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={isEdit ? `Edit ${restaurant.name}` : 'Add restaurant'}
      maxWidth={680}
    >
      {!isEdit ? (
        <div className="row" style={{ marginBottom: 16 }}>
          <div className="segmented" role="tablist" aria-label="Creation method">
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'manual'}
              className={`segmented-btn${mode === 'manual' ? ' active' : ''}`}
              onClick={() => setMode('manual')}
            >
              Manual form
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'paste'}
              className={`segmented-btn${mode === 'paste' ? ' active' : ''}`}
              onClick={() => setMode('paste')}
            >
              Paste a description
            </button>
          </div>
        </div>
      ) : null}

      {submitError ? (
        <ErrorBanner error={submitError} onDismiss={() => setSubmitError(null)} />
      ) : null}

      {mode === 'paste' && !isEdit ? (
        <div className="stack">
          <div className="field">
            <label htmlFor="extract-paragraph" className="field-label">
              Restaurant description paragraph (at least 20 characters)
            </label>
            <textarea
              id="extract-paragraph"
              className="textarea"
              rows={5}
              placeholder="e.g. In **Pasadena**, **Velvet Noodle** offers a **moody** **bistro** setting serving **Japanese** ramen, **4.6/5**, Price range: $$"
              value={paragraph}
              onChange={(e) => setParagraph(e.target.value)}
            />
            {fieldErrors.paragraph ? (
              <span className="field-error">{fieldErrors.paragraph}</span>
            ) : (
              <span className="field-hint">
                Uses POST /api/restaurants/extract to populate a draft without saving yet.
              </span>
            )}
          </div>

          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleExtract}
              disabled={extractMutation.isPending || paragraph.trim().length < 20}
            >
              {extractMutation.isPending ? (
                <Spinner size={14} label="Extracting…" />
              ) : (
                <>
                  <Sparkles size={14} aria-hidden="true" />
                  Extract draft
                </>
              )}
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="stack" noValidate>
          {extractNotice ? (
            <div className="card-subtle row" style={{ borderColor: 'var(--accent)' }}>
              <Badge variant="accent">Review before saving</Badge>
              <span className="small">{extractNotice}</span>
            </div>
          ) : null}

          <div className="grid-2">
            <div className="field">
              <label htmlFor="rest-name" className="field-label">
                Name *
              </label>
              <input
                id="rest-name"
                className="input"
                required
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
              {fieldErrors.name ? (
                <span className="field-error">{fieldErrors.name}</span>
              ) : null}
            </div>

            <div className="field">
              <label htmlFor="rest-location" className="field-label">
                Location
              </label>
              <input
                id="rest-location"
                className="input"
                value={form.location}
                onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
              />
              {fieldErrors.location ? (
                <span className="field-error">{fieldErrors.location}</span>
              ) : null}
            </div>

            <div className="field">
              <label htmlFor="rest-cuisine" className="field-label">
                Cuisine
              </label>
              <input
                id="rest-cuisine"
                className="input"
                value={form.cuisine}
                onChange={(e) => setForm((f) => ({ ...f, cuisine: e.target.value }))}
              />
            </div>

            <div className="field">
              <label htmlFor="rest-type" className="field-label">
                Venue type
              </label>
              <input
                id="rest-type"
                className="input"
                placeholder="e.g. Bistro, Izakaya, Steakhouse"
                value={form.type}
                onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}
              />
            </div>

            <div className="field">
              <label htmlFor="rest-rating" className="field-label">
                Rating (0–5)
              </label>
              <input
                id="rest-rating"
                type="number"
                min="0"
                max="5"
                step="0.1"
                className="input"
                value={form.rating}
                onChange={(e) => setForm((f) => ({ ...f, rating: e.target.value }))}
              />
              {fieldErrors.rating ? (
                <span className="field-error">{fieldErrors.rating}</span>
              ) : null}
            </div>

            <div className="field">
              <label htmlFor="rest-price" className="field-label">
                Price range (1–4)
              </label>
              <select
                id="rest-price"
                className="select"
                value={form.price_range}
                onChange={(e) => setForm((f) => ({ ...f, price_range: e.target.value }))}
              >
                <option value="">Unspecified</option>
                <option value="1">$ (1)</option>
                <option value="2">$$ (2)</option>
                <option value="3">$$$ (3)</option>
                <option value="4">$$$$ (4)</option>
              </select>
              {fieldErrors.price_range ? (
                <span className="field-error">{fieldErrors.price_range}</span>
              ) : null}
            </div>
          </div>

          <div className="field">
            <label htmlFor="rest-vibes" className="field-label">
              Vibes (comma-separated)
            </label>
            <input
              id="rest-vibes"
              className="input"
              placeholder="moody, intimate, cozy"
              value={form.vibes}
              onChange={(e) => setForm((f) => ({ ...f, vibes: e.target.value }))}
            />
          </div>

          <div className="field">
            <label htmlFor="rest-signatures" className="field-label">
              Signature dishes (comma-separated)
            </label>
            <input
              id="rest-signatures"
              className="input"
              value={form.signatures}
              onChange={(e) => setForm((f) => ({ ...f, signatures: e.target.value }))}
            />
          </div>

          <div className="field">
            <label htmlFor="rest-env" className="field-label">
              Environment
            </label>
            <input
              id="rest-env"
              className="input"
              value={form.environment}
              onChange={(e) => setForm((f) => ({ ...f, environment: e.target.value }))}
            />
          </div>

          <div className="field">
            <label htmlFor="rest-desc" className="field-label">
              Description
            </label>
            <textarea
              id="rest-desc"
              className="textarea"
              rows={3}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            />
          </div>

          <div className="field">
            <label htmlFor="rest-shortcomings" className="field-label">
              Shortcomings (comma-separated)
            </label>
            <input
              id="rest-shortcomings"
              className="input"
              value={form.shortcomings}
              onChange={(e) => setForm((f) => ({ ...f, shortcomings: e.target.value }))}
            />
          </div>

          <div className="row" style={{ justifyContent: 'flex-end', marginTop: 8 }}>
            <button type="button" className="btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn-primary" disabled={isSaving}>
              {isSaving ? <Spinner size={14} label="Saving…" /> : isEdit ? 'Save changes' : 'Create restaurant'}
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
