import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Image as ImageIcon, Search as SearchIcon, Upload } from 'lucide-react';
import { mediaUrl } from '../api/client.js';
import {
  useIndexStatus,
  useRecipeCuisines,
  useRecipes,
  useRestaurantFacets,
  useSearchArticles,
  useSearchFusion,
  useSearchImagesByRecipe,
  useSearchImagesByUpload,
  useSearchImagesText,
} from '../api/hooks.js';
import { Badge } from '../components/Badge.jsx';
import { Card } from '../components/Card.jsx';
import { EmptyState } from '../components/EmptyState.jsx';
import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { RecipeModal } from '../components/RecipeModal.jsx';
import { Spinner } from '../components/Spinner.jsx';

const TABS = [
  { id: 'fusion', label: 'Fusion' },
  { id: 'articles', label: 'Articles' },
  { id: 'images_text', label: 'Images (text)' },
  { id: 'similar', label: 'Images (similar to…)' },
];

function cleanWhere(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v !== '' && v !== null && v !== undefined) {
      out[k] = v;
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function HitCard({ hit, showFusionBars = false, onOpenRecipe }) {
  const isArticle = hit.modality === 'article';
  const imgSrc = mediaUrl(hit.image_url);

  return (
    <Card className="stack" style={{ gap: 8 }}>
      <div className="between" style={{ alignItems: 'flex-start' }}>
        <div className="row" style={{ gap: 8 }}>
          <Badge variant={isArticle ? 'accent' : 'info'}>
            {isArticle ? 'Article' : 'Image'}
          </Badge>
          {isArticle && hit.restaurant_id ? (
            <Link to={`/restaurants/${hit.restaurant_id}`} style={{ fontWeight: 600 }}>
              {hit.name || `Restaurant #${hit.restaurant_id}`}
            </Link>
          ) : !isArticle && hit.recipe_id ? (
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              style={{ padding: 0, fontWeight: 600, color: 'var(--accent)' }}
              onClick={() => onOpenRecipe(hit.recipe_id)}
            >
              {hit.name || `Recipe #${hit.recipe_id}`}
            </button>
          ) : (
            <strong>{hit.name}</strong>
          )}
        </div>
        <div className="row" style={{ gap: 8 }}>
          {hit.cuisine ? <Badge>{hit.cuisine}</Badge> : null}
          {hit.location ? <Badge>{hit.location}</Badge> : null}
          <span className="mono small muted">
            sim {Number(hit.similarity ?? 0).toFixed(3)}
          </span>
        </div>
      </div>

      {!isArticle ? (
        <div className="row" style={{ alignItems: 'flex-start', gap: 12 }}>
          {imgSrc ? (
            <img
              src={imgSrc}
              alt={hit.name || 'Recipe'}
              style={{
                width: 84,
                height: 84,
                objectFit: 'cover',
                borderRadius: 'var(--radius-sm)',
                border: '1px solid var(--border)',
                flexShrink: 0,
              }}
            />
          ) : (
            <div
              className="card-subtle row"
              style={{
                width: 84,
                height: 84,
                justifyContent: 'center',
                flexDirection: 'column',
                padding: 6,
                textAlign: 'center',
                flexShrink: 0,
              }}
            >
              <ImageIcon size={16} className="muted" aria-hidden="true" />
              <span style={{ fontSize: 10 }} className="muted">
                {hit.name}
              </span>
            </div>
          )}
          <p className="small muted" style={{ margin: 0, flex: 1 }}>
            {hit.snippet}
          </p>
        </div>
      ) : (
        <p className="small muted" style={{ margin: 0 }}>
          {hit.snippet}
        </p>
      )}

      {showFusionBars ? (
        <div className="stack" style={{ gap: 4 }}>
          <div className="between small mono">
            <span>
              text: {Number(hit.text_score ?? 0).toFixed(3)} · img:{' '}
              {Number(hit.img_score ?? 0).toFixed(3)}
            </span>
            <strong>fused: {Number(hit.fused ?? 0).toFixed(3)}</strong>
          </div>
          <div className="fusion-bar" aria-label="Modality score breakdown">
            <div
              className="fusion-text"
              style={{ width: `${Math.min(100, (hit.text_score ?? 0) * 100)}%` }}
            />
            <div
              className="fusion-img"
              style={{ width: `${Math.min(100, (hit.img_score ?? 0) * 100)}%` }}
            />
          </div>
        </div>
      ) : null}
    </Card>
  );
}

export function Search() {
  const [searchParams, setSearchParams] = useSearchParams();
  const initialTab = searchParams.get('tab') || 'fusion';
  const initialRecipeId = searchParams.get('recipeId') || '';

  const [tab, setTab] = useState(
    TABS.some((t) => t.id === initialTab) ? initialTab : 'fusion'
  );
  const [modalRecipeId, setModalRecipeId] = useState(null);

  const { data: indexStatus, isLoading: idxLoading, error: idxError, refetch: refetchIdx } = useIndexStatus();
  const { data: facets } = useRestaurantFacets();
  const { data: recipeCuisines } = useRecipeCuisines();
  const { data: recipesSample } = useRecipes({ limit: 100, offset: 0 });

  // Fusion state
  const [fusionQuery, setFusionQuery] = useState('cozy noodles warm atmosphere');
  const [wText, setWText] = useState(0.6);
  const [wImg, setWImg] = useState(0.4);
  const [kText, setKText] = useState(5);
  const [kImg, setKImg] = useState(5);
  const [topN, setTopN] = useState(8);
  const [fTextCuisine, setFTextCuisine] = useState('');
  const [fTextLocation, setFTextLocation] = useState('');
  const [fImgCuisine, setFImgCuisine] = useState('');
  const [compareMode, setCompareMode] = useState(false);

  const fusionMut = useSearchFusion();
  const compareTextHeavy = useSearchFusion();
  const compareImgHeavy = useSearchFusion();

  // Articles state
  const [artQuery, setArtQuery] = useState('romantic Italian dinner');
  const [artK, setArtK] = useState(5);
  const [artCuisine, setArtCuisine] = useState('');
  const [artLocation, setArtLocation] = useState('');
  const artMut = useSearchArticles();

  // Images (text) state
  const [imgQuery, setImgQuery] = useState('crispy fried noodles');
  const [imgK, setImgK] = useState(6);
  const [imgCuisine, setImgCuisine] = useState('');
  const imgTextMut = useSearchImagesText();

  // Images (similar to) state
  const [similarRecipeId, setSimilarRecipeId] = useState(initialRecipeId);
  const [similarK, setSimilarK] = useState(6);
  const [similarCuisine, setSimilarCuisine] = useState('');
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadPreviewUrl, setUploadPreviewUrl] = useState(null);
  const [similarMode, setSimilarMode] = useState(initialRecipeId ? 'recipe' : 'recipe');
  const byRecipeMut = useSearchImagesByRecipe();
  const byUploadMut = useSearchImagesByUpload();

  useEffect(() => {
    const qTab = searchParams.get('tab');
    const qRecipe = searchParams.get('recipeId');
    if (qTab && TABS.some((t) => t.id === qTab)) {
      setTab(qTab);
    }
    if (qRecipe) {
      setSimilarRecipeId(qRecipe);
      setSimilarMode('recipe');
      if (indexStatus?.built) {
        byRecipeMut.mutate({
          recipe_id: Number(qRecipe),
          k: similarK,
          where: cleanWhere({ cuisine: similarCuisine }),
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, indexStatus?.built]);

  useEffect(() => {
    return () => {
      if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
    };
  }, [uploadPreviewUrl]);

  const handleTabChange = (nextTab) => {
    setTab(nextTab);
    setSearchParams(nextTab === 'fusion' ? {} : { tab: nextTab });
  };

  const runFusion = (e) => {
    e?.preventDefault();
    if (!fusionQuery.trim()) return;
    const basePayload = {
      query: fusionQuery.trim(),
      k_text: Number(kText),
      k_img: Number(kImg),
      top_n: Number(topN),
      where_text: cleanWhere({ cuisine: fTextCuisine, location: fTextLocation }),
      where_img: cleanWhere({ cuisine: fImgCuisine }),
    };
    if (compareMode) {
      compareTextHeavy.mutate({ ...basePayload, w_text: 0.8, w_img: 0.2 });
      compareImgHeavy.mutate({ ...basePayload, w_text: 0.3, w_img: 0.7 });
    } else {
      fusionMut.mutate({ ...basePayload, w_text: Number(wText), w_img: Number(wImg) });
    }
  };

  const runArticles = (e) => {
    e?.preventDefault();
    if (!artQuery.trim()) return;
    artMut.mutate({
      query: artQuery.trim(),
      k: Number(artK),
      where: cleanWhere({ cuisine: artCuisine, location: artLocation }),
    });
  };

  const runImagesText = (e) => {
    e?.preventDefault();
    if (!imgQuery.trim()) return;
    imgTextMut.mutate({
      query: imgQuery.trim(),
      k: Number(imgK),
      where: cleanWhere({ cuisine: imgCuisine }),
    });
  };

  const runSimilarRecipe = (e) => {
    e?.preventDefault();
    if (!similarRecipeId) return;
    setSimilarMode('recipe');
    byRecipeMut.mutate({
      recipe_id: Number(similarRecipeId),
      k: Number(similarK),
      where: cleanWhere({ cuisine: similarCuisine }),
    });
  };

  const runSimilarUpload = (e) => {
    e?.preventDefault();
    if (!uploadFile) return;
    setSimilarMode('upload');
    byUploadMut.mutate({
      file: uploadFile,
      k: Number(similarK),
      cuisine: similarCuisine || undefined,
    });
  };

  if (idxLoading) {
    return (
      <Card>
        <Spinner label="Checking search index status…" />
      </Card>
    );
  }

  if (idxError) {
    return <ErrorBanner error={idxError} onRetry={refetchIdx} />;
  }

  if (!indexStatus?.built) {
    return (
      <EmptyState
        icon={SearchIcon}
        title="Search index is not built yet"
        description="Build the vector index on the Pipelines page before running article, image, or fused searches."
        action={
          <Link to="/pipelines" className="btn btn-primary">
            Go to Pipelines
          </Link>
        }
      />
    );
  }

  const selectedRecipeObj = (recipesSample?.items || []).find(
    (r) => String(r.id) === String(similarRecipeId)
  );
  const noImagesIndexed = (indexStatus?.images ?? 0) === 0;

  return (
    <div className="stack">
      <div className="between">
        <div>
          <h2 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>Multimodal Search Lab</h2>
          <p className="small muted" style={{ margin: '2px 0 0' }}>
            {indexStatus.articles} articles · {indexStatus.images} images · embedder:{' '}
            <span className="mono">{indexStatus.embedder}</span>
          </p>
        </div>

        <div className="segmented" role="tablist" aria-label="Search modes">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`segmented-btn${tab === t.id ? ' active' : ''}`}
              onClick={() => handleTabChange(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {noImagesIndexed ? (
        <Card subtle className="between" style={{ borderColor: 'var(--warn)' }}>
          <span className="small">
            <strong>No recipe images are indexed yet.</strong> Fusion and image tabs will only return
            articles until you fetch recipe images and rebuild the index.
          </span>
          <Link to="/pipelines" className="btn btn-sm">
            Fetch images in Pipelines
          </Link>
        </Card>
      ) : null}

      {/* FUSION TAB */}
      {tab === 'fusion' ? (
        <div className="stack">
          <Card>
            <form onSubmit={runFusion} className="stack">
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <div className="field" style={{ flex: 1, minWidth: 220 }}>
                  <label htmlFor="fusion-q" className="field-label">
                    Query
                  </label>
                  <input
                    id="fusion-q"
                    className="input"
                    value={fusionQuery}
                    onChange={(e) => setFusionQuery(e.target.value)}
                    placeholder="e.g. cozy noodles warm atmosphere"
                  />
                </div>
                <label className="row small" style={{ cursor: 'pointer', paddingBottom: 8 }}>
                  <input
                    type="checkbox"
                    checked={compareMode}
                    onChange={(e) => setCompareMode(e.target.checked)}
                  />
                  Compare (0.8/0.2 vs 0.3/0.7)
                </label>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={
                    fusionMut.isPending ||
                    compareTextHeavy.isPending ||
                    compareImgHeavy.isPending ||
                    !fusionQuery.trim()
                  }
                >
                  Search
                </button>
              </div>

              {!compareMode ? (
                <div className="grid-2">
                  <div className="field">
                    <label htmlFor="w-text" className="field-label">
                      Text weight (<span className="mono">{wText.toFixed(2)}</span>)
                    </label>
                    <input
                      id="w-text"
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={wText}
                      onChange={(e) => setWText(Number(e.target.value))}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="w-img" className="field-label">
                      Image weight (<span className="mono">{wImg.toFixed(2)}</span>)
                    </label>
                    <input
                      id="w-img"
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={wImg}
                      onChange={(e) => setWImg(Number(e.target.value))}
                    />
                  </div>
                </div>
              ) : null}

              <div className="grid-3">
                <div className="field">
                  <label htmlFor="k-text" className="field-label">
                    k_text
                  </label>
                  <input
                    id="k-text"
                    type="number"
                    min="0"
                    max="50"
                    className="input"
                    value={kText}
                    onChange={(e) => setKText(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="k-img" className="field-label">
                    k_img
                  </label>
                  <input
                    id="k-img"
                    type="number"
                    min="0"
                    max="50"
                    className="input"
                    value={kImg}
                    onChange={(e) => setKImg(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="top-n" className="field-label">
                    top_n
                  </label>
                  <input
                    id="top-n"
                    type="number"
                    min="1"
                    max="100"
                    className="input"
                    value={topN}
                    onChange={(e) => setTopN(e.target.value)}
                  />
                </div>

                <div className="field">
                  <label htmlFor="f-text-cuisine" className="field-label">
                    Text filter: Cuisine
                  </label>
                  <select
                    id="f-text-cuisine"
                    className="select"
                    value={fTextCuisine}
                    onChange={(e) => setFTextCuisine(e.target.value)}
                  >
                    <option value="">Any</option>
                    {(facets?.cuisines || []).map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.value} ({c.count})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="f-text-location" className="field-label">
                    Text filter: Location
                  </label>
                  <select
                    id="f-text-location"
                    className="select"
                    value={fTextLocation}
                    onChange={(e) => setFTextLocation(e.target.value)}
                  >
                    <option value="">Any</option>
                    {(facets?.locations || []).map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.value} ({l.count})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="f-img-cuisine" className="field-label">
                    Image filter: Cuisine
                  </label>
                  <select
                    id="f-img-cuisine"
                    className="select"
                    value={fImgCuisine}
                    onChange={(e) => setFImgCuisine(e.target.value)}
                  >
                    <option value="">Any</option>
                    {(recipeCuisines?.items || []).map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.value} ({c.count})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </form>
          </Card>

          {fusionMut.error ? <ErrorBanner error={fusionMut.error} /> : null}
          {compareTextHeavy.error ? <ErrorBanner error={compareTextHeavy.error} /> : null}
          {compareImgHeavy.error ? <ErrorBanner error={compareImgHeavy.error} /> : null}

          {compareMode ? (
            <div className="grid-2">
              <div className="stack">
                <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>
                  Text-heavy (0.8 / 0.2)
                </h3>
                {compareTextHeavy.isPending ? (
                  <Spinner label="Running text-heavy fusion…" />
                ) : compareTextHeavy.data?.results?.length ? (
                  compareTextHeavy.data.results.map((hit, idx) => (
                    <HitCard
                      key={`${hit.modality}-${hit.id}-${idx}`}
                      hit={hit}
                      showFusionBars
                      onOpenRecipe={setModalRecipeId}
                    />
                  ))
                ) : compareTextHeavy.data ? (
                  <EmptyState title="No hits" />
                ) : null}
              </div>

              <div className="stack">
                <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>
                  Image-heavy (0.3 / 0.7)
                </h3>
                {compareImgHeavy.isPending ? (
                  <Spinner label="Running image-heavy fusion…" />
                ) : compareImgHeavy.data?.results?.length ? (
                  compareImgHeavy.data.results.map((hit, idx) => (
                    <HitCard
                      key={`${hit.modality}-${hit.id}-${idx}`}
                      hit={hit}
                      showFusionBars
                      onOpenRecipe={setModalRecipeId}
                    />
                  ))
                ) : compareImgHeavy.data ? (
                  <EmptyState title="No hits" />
                ) : null}
              </div>
            </div>
          ) : fusionMut.isPending ? (
            <Card>
              <Spinner label="Searching articles and images…" />
            </Card>
          ) : fusionMut.data ? (
            fusionMut.data.results?.length > 0 ? (
              <div className="stack">
                {fusionMut.data.results.map((hit, idx) => (
                  <HitCard
                    key={`${hit.modality}-${hit.id}-${idx}`}
                    hit={hit}
                    showFusionBars
                    onOpenRecipe={setModalRecipeId}
                  />
                ))}
              </div>
            ) : (
              <EmptyState title="No matching results" />
            )
          ) : null}
        </div>
      ) : null}

      {/* ARTICLES TAB */}
      {tab === 'articles' ? (
        <div className="stack">
          <Card>
            <form onSubmit={runArticles} className="stack">
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <div className="field" style={{ flex: 1, minWidth: 220 }}>
                  <label htmlFor="art-q" className="field-label">
                    Query
                  </label>
                  <input
                    id="art-q"
                    className="input"
                    value={artQuery}
                    onChange={(e) => setArtQuery(e.target.value)}
                  />
                </div>
                <div className="field" style={{ width: 90 }}>
                  <label htmlFor="art-k" className="field-label">
                    k
                  </label>
                  <input
                    id="art-k"
                    type="number"
                    min="1"
                    max="50"
                    className="input"
                    value={artK}
                    onChange={(e) => setArtK(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary" disabled={artMut.isPending}>
                  Search articles
                </button>
              </div>

              <div className="grid-2">
                <div className="field">
                  <label htmlFor="art-cuisine" className="field-label">
                    Filter: Cuisine
                  </label>
                  <select
                    id="art-cuisine"
                    className="select"
                    value={artCuisine}
                    onChange={(e) => setArtCuisine(e.target.value)}
                  >
                    <option value="">Any cuisine</option>
                    {(facets?.cuisines || []).map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.value} ({c.count})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="art-location" className="field-label">
                    Filter: Location
                  </label>
                  <select
                    id="art-location"
                    className="select"
                    value={artLocation}
                    onChange={(e) => setArtLocation(e.target.value)}
                  >
                    <option value="">Any location</option>
                    {(facets?.locations || []).map((l) => (
                      <option key={l.value} value={l.value}>
                        {l.value} ({l.count})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </form>
          </Card>

          {artMut.error ? <ErrorBanner error={artMut.error} /> : null}
          {artMut.isPending ? (
            <Spinner label="Searching articles…" />
          ) : artMut.data?.results ? (
            artMut.data.results.length > 0 ? (
              <div className="stack">
                {artMut.data.results.map((hit, idx) => (
                  <HitCard
                    key={`${hit.id}-${idx}`}
                    hit={hit}
                    onOpenRecipe={setModalRecipeId}
                  />
                ))}
              </div>
            ) : (
              <EmptyState title="No matching articles" />
            )
          ) : null}
        </div>
      ) : null}

      {/* IMAGES (TEXT) TAB */}
      {tab === 'images_text' ? (
        <div className="stack">
          <Card>
            <form onSubmit={runImagesText} className="stack">
              <div className="row" style={{ alignItems: 'flex-end' }}>
                <div className="field" style={{ flex: 1, minWidth: 220 }}>
                  <label htmlFor="img-q" className="field-label">
                    Text query (CLIP)
                  </label>
                  <input
                    id="img-q"
                    className="input"
                    value={imgQuery}
                    onChange={(e) => setImgQuery(e.target.value)}
                  />
                </div>
                <div className="field" style={{ width: 90 }}>
                  <label htmlFor="img-k" className="field-label">
                    k
                  </label>
                  <input
                    id="img-k"
                    type="number"
                    min="1"
                    max="50"
                    className="input"
                    value={imgK}
                    onChange={(e) => setImgK(e.target.value)}
                  />
                </div>
                <div className="field" style={{ minWidth: 180 }}>
                  <label htmlFor="img-cuisine" className="field-label">
                    Cuisine
                  </label>
                  <select
                    id="img-cuisine"
                    className="select"
                    value={imgCuisine}
                    onChange={(e) => setImgCuisine(e.target.value)}
                  >
                    <option value="">Any cuisine</option>
                    {(recipeCuisines?.items || []).map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.value} ({c.count})
                      </option>
                    ))}
                  </select>
                </div>
                <button type="submit" className="btn btn-primary" disabled={imgTextMut.isPending}>
                  Search images
                </button>
              </div>
            </form>
          </Card>

          {imgTextMut.error ? <ErrorBanner error={imgTextMut.error} /> : null}
          {imgTextMut.isPending ? (
            <Spinner label="Searching images…" />
          ) : imgTextMut.data?.results ? (
            imgTextMut.data.results.length > 0 ? (
              <div className="stack">
                {imgTextMut.data.results.map((hit, idx) => (
                  <HitCard
                    key={`${hit.id}-${idx}`}
                    hit={hit}
                    onOpenRecipe={setModalRecipeId}
                  />
                ))}
              </div>
            ) : (
              <EmptyState title="No matching images" />
            )
          ) : null}
        </div>
      ) : null}

      {/* SIMILAR IMAGES TAB */}
      {tab === 'similar' ? (
        <div className="stack">
          <div className="grid-2">
            <Card>
              <form onSubmit={runSimilarRecipe} className="stack">
                <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>By existing recipe</h3>
                <div className="field">
                  <label htmlFor="sim-recipe" className="field-label">
                    Select recipe
                  </label>
                  <select
                    id="sim-recipe"
                    className="select"
                    value={similarRecipeId}
                    onChange={(e) => setSimilarRecipeId(e.target.value)}
                  >
                    <option value="">Choose a recipe…</option>
                    {(recipesSample?.items || []).map((r) => (
                      <option key={r.id} value={r.id}>
                        #{r.id} — {r.name} {r.cuisine ? `(${r.cuisine})` : ''}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!similarRecipeId || byRecipeMut.isPending}
                >
                  Find similar to recipe
                </button>
              </form>
            </Card>

            <Card>
              <form onSubmit={runSimilarUpload} className="stack">
                <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>By image upload</h3>
                <div className="field">
                  <label htmlFor="sim-upload" className="field-label">
                    Upload food photo (max 8 MB)
                  </label>
                  <input
                    id="sim-upload"
                    type="file"
                    accept="image/*"
                    className="input"
                    onChange={(e) => {
                      const f = e.target.files?.[0] || null;
                      setUploadFile(f);
                      if (uploadPreviewUrl) URL.revokeObjectURL(uploadPreviewUrl);
                      setUploadPreviewUrl(f ? URL.createObjectURL(f) : null);
                    }}
                  />
                </div>
                <button
                  type="submit"
                  className="btn btn-primary"
                  disabled={!uploadFile || byUploadMut.isPending}
                >
                  <Upload size={14} aria-hidden="true" />
                  Search by upload
                </button>
              </form>
            </Card>
          </div>

          <Card>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="sim-k" className="field-label">
                  k neighbours
                </label>
                <input
                  id="sim-k"
                  type="number"
                  min="1"
                  max="50"
                  className="input"
                  value={similarK}
                  onChange={(e) => setSimilarK(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="sim-cuisine" className="field-label">
                  Filter: Cuisine
                </label>
                <select
                  id="sim-cuisine"
                  className="select"
                  value={similarCuisine}
                  onChange={(e) => setSimilarCuisine(e.target.value)}
                >
                  <option value="">Any cuisine</option>
                  {(recipeCuisines?.items || []).map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.value} ({c.count})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </Card>

          {byRecipeMut.error ? <ErrorBanner error={byRecipeMut.error} /> : null}
          {byUploadMut.error ? <ErrorBanner error={byUploadMut.error} /> : null}

          {similarMode === 'recipe' && selectedRecipeObj ? (
            <Card subtle className="row" style={{ gap: 12 }}>
              {mediaUrl(selectedRecipeObj.image_url) ? (
                <img
                  src={mediaUrl(selectedRecipeObj.image_url)}
                  alt={selectedRecipeObj.name}
                  style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 6 }}
                />
              ) : null}
              <div>
                <div className="small muted">Query recipe</div>
                <strong>{selectedRecipeObj.name}</strong>
              </div>
            </Card>
          ) : null}

          {similarMode === 'upload' && uploadPreviewUrl ? (
            <Card subtle className="row" style={{ gap: 12 }}>
              <img
                src={uploadPreviewUrl}
                alt="Uploaded query"
                style={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 6 }}
              />
              <div>
                <div className="small muted">Uploaded query image</div>
                <strong>{uploadFile?.name}</strong>
              </div>
            </Card>
          ) : null}

          {byRecipeMut.isPending || byUploadMut.isPending ? (
            <Spinner label="Finding similar images…" />
          ) : (
            (() => {
              const results =
                similarMode === 'upload'
                  ? byUploadMut.data?.results
                  : byRecipeMut.data?.results;
              if (!results) return null;
              if (results.length === 0) return <EmptyState title="No similar images found" />;
              return (
                <div className="stack">
                  {results.map((hit, idx) => (
                    <HitCard
                      key={`${hit.id}-${idx}`}
                      hit={hit}
                      onOpenRecipe={setModalRecipeId}
                    />
                  ))}
                </div>
              );
            })()
          )}
        </div>
      ) : null}

      <RecipeModal
        open={Boolean(modalRecipeId)}
        recipeId={modalRecipeId}
        onClose={() => setModalRecipeId(null)}
      />
    </div>
  );
}
