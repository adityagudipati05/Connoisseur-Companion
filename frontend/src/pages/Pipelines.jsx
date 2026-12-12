import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Database, Download, Play, Sparkles } from 'lucide-react';
import {
  queryKeys,
  useHealth,
  useIndexStatus,
  useJobs,
  useStartCaptionRecipes,
  useStartCaptionReviews,
  useStartExtractPipeline,
  useStartFetchAssets,
  useStartIndexBuild,
} from '../api/hooks.js';
import { Badge } from '../components/Badge.jsx';
import { Card } from '../components/Card.jsx';
import { ErrorBanner } from '../components/ErrorBanner.jsx';
import { JobProgress } from '../components/JobProgress.jsx';
import { Spinner } from '../components/Spinner.jsx';

export function Pipelines() {
  const qc = useQueryClient();
  const { data: health, error: healthError, refetch: refetchHealth } = useHealth();
  const { data: indexStatus, error: idxError, refetch: refetchIdx } = useIndexStatus();
  const { data: jobsData, error: jobsError, refetch: refetchJobs } = useJobs();

  const fetchAssetsMut = useStartFetchAssets();
  const buildIndexMut = useStartIndexBuild();
  const captionRecipesMut = useStartCaptionRecipes();
  const captionReviewsMut = useStartCaptionReviews();
  const extractMut = useStartExtractPipeline();

  const [trackedJobs, setTrackedJobs] = useState({});
  const [actionError, setActionError] = useState(null);

  // Options state
  const [selectedAssets, setSelectedAssets] = useState(['images_zip']);
  const [capRecLimit, setCapRecLimit] = useState('10');
  const [capRecForce, setCapRecForce] = useState(false);
  const [capRevLimit, setCapRevLimit] = useState('10');
  const [capRevForce, setCapRevForce] = useState(false);
  const [extLimit, setExtLimit] = useState('10');
  const [extWorkers, setExtWorkers] = useState('1');
  const [extMerge, setExtMerge] = useState(true);

  const jobs = jobsData?.items || [];
  const runningKinds = new Set(
    jobs
      .filter((j) => j.status === 'queued' || j.status === 'running')
      .map((j) => j.kind)
  );

  const startJob = async (kind, fn) => {
    setActionError(null);
    try {
      const job = await fn();
      setTrackedJobs((prev) => ({ ...prev, [kind]: job }));
    } catch (err) {
      setActionError(err);
    }
  };

  const handleJobComplete = useCallback(
    (job) => {
      qc.invalidateQueries({ queryKey: queryKeys.jobs });
      qc.invalidateQueries({ queryKey: queryKeys.health });
      qc.invalidateQueries({ queryKey: queryKeys.indexStatus });
      if (job.kind === 'index_build' || job.kind === 'assets_fetch') {
        qc.invalidateQueries({ queryKey: ['recipes'] });
      }
      if (job.kind === 'restaurants_extract') {
        qc.invalidateQueries({ queryKey: ['restaurants'] });
      }
    },
    [qc]
  );

  const toggleAsset = (name) => {
    setSelectedAssets((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  const imgPresent = indexStatus?.recipe_images?.present ?? health?.data?.images_present ?? 0;
  const imgExpected = indexStatus?.recipe_images?.expected ?? health?.data?.images_expected ?? 0;
  const imgPct = imgExpected > 0 ? Math.round((imgPresent / imgExpected) * 100) : 0;

  return (
    <div className="stack">
      <h2 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>Operator Console</h2>

      {healthError ? <ErrorBanner error={healthError} onRetry={refetchHealth} /> : null}
      {idxError ? <ErrorBanner error={idxError} onRetry={refetchIdx} /> : null}
      {jobsError ? <ErrorBanner error={jobsError} onRetry={refetchJobs} /> : null}
      {actionError ? (
        <ErrorBanner error={actionError} onDismiss={() => setActionError(null)} />
      ) : null}

      {/* Status Cards */}
      <div className="grid-3">
        <Card className="stack" style={{ gap: 6 }}>
          <div className="between">
            <span className="small muted">Vector index</span>
            <Badge variant={indexStatus?.built ? 'ok' : 'warn'}>
              {indexStatus?.built ? 'Built' : 'Not built'}
            </Badge>
          </div>
          <div style={{ fontSize: 20, fontWeight: 600 }}>
            {indexStatus?.articles ?? 0} articles · {indexStatus?.images ?? 0} images
          </div>
          <div className="small muted">
            Embedder: <span className="mono">{indexStatus?.embedder || '—'}</span>
          </div>
        </Card>

        <Card className="stack" style={{ gap: 6 }}>
          <div className="between">
            <span className="small muted">Recipe images</span>
            <span className="mono small">
              {imgPresent}/{imgExpected} ({imgPct}%)
            </span>
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${imgPct}%` }} />
          </div>
          <div className="small muted">
            Stored in <code className="mono">data/images/recipes</code>
          </div>
        </Card>

        <Card className="stack" style={{ gap: 6 }}>
          <div className="small muted">Dataset counts</div>
          <div style={{ fontSize: 20, fontWeight: 600 }}>
            {health?.data?.restaurants ?? '—'} restaurants
          </div>
          <div className="small muted">
            {health?.data?.recipes ?? '—'} recipes · {health?.data?.reviews ?? '—'} reviews
          </div>
        </Card>
      </div>

      {/* Pipeline Actions */}
      <div className="grid-2">
        {/* Fetch assets */}
        <Card className="stack">
          <div className="between">
            <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Fetch assets</h3>
            <Download size={16} className="muted" aria-hidden="true" />
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Download upstream course datasets and recipe images zip into <code>data/</code>.
          </p>
          <div className="row" style={{ gap: 12 }}>
            {['images_zip', 'culinary_map', 'recipes_raw', 'reviews_raw'].map((a) => (
              <label key={a} className="row small" style={{ cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={selectedAssets.includes(a)}
                  onChange={() => toggleAsset(a)}
                />
                <span className="mono">{a}</span>
              </label>
            ))}
          </div>
          <button
            type="button"
            className="btn btn-primary"
            disabled={
              selectedAssets.length === 0 ||
              runningKinds.has('assets_fetch') ||
              fetchAssetsMut.isPending
            }
            onClick={() =>
              startJob('assets_fetch', () => fetchAssetsMut.mutateAsync(selectedAssets))
            }
          >
            {runningKinds.has('assets_fetch') ? (
              <Spinner size={14} label="Fetching…" />
            ) : (
              'Fetch selected assets'
            )}
          </button>
          {trackedJobs.assets_fetch ? (
            <JobProgress
              jobId={trackedJobs.assets_fetch.id}
              initialJob={trackedJobs.assets_fetch}
              onComplete={handleJobComplete}
            />
          ) : null}
        </Card>

        {/* Build index */}
        <Card className="stack">
          <div className="between">
            <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Build / Rebuild index</h3>
            <Database size={16} className="muted" aria-hidden="true" />
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            Embeds all restaurants and available recipe images into ChromaDB using{' '}
            <code className="mono">{indexStatus?.embedder || 'configured'}</code> embedder.
          </p>
          <button
            type="button"
            className="btn btn-primary"
            disabled={runningKinds.has('index_build') || buildIndexMut.isPending}
            onClick={() => startJob('index_build', () => buildIndexMut.mutateAsync())}
          >
            {runningKinds.has('index_build') ? (
              <Spinner size={14} label="Building index…" />
            ) : (
              <>
                <Play size={14} aria-hidden="true" />
                Build index
              </>
            )}
          </button>
          {trackedJobs.index_build ? (
            <JobProgress
              jobId={trackedJobs.index_build.id}
              initialJob={trackedJobs.index_build}
              onComplete={handleJobComplete}
            />
          ) : null}
        </Card>

        {/* Caption recipes */}
        <Card className="stack">
          <div className="between">
            <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Caption recipes</h3>
            <Sparkles size={16} className="muted" aria-hidden="true" />
          </div>
          <div className="row">
            <div className="field" style={{ width: 120 }}>
              <label htmlFor="cap-rec-limit" className="field-label">
                Limit
              </label>
              <input
                id="cap-rec-limit"
                type="number"
                min="1"
                className="input"
                value={capRecLimit}
                onChange={(e) => setCapRecLimit(e.target.value)}
              />
            </div>
            <label className="row small" style={{ marginTop: 18, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={capRecForce}
                onChange={(e) => setCapRecForce(e.target.checked)}
              />
              Force recaption
            </label>
          </div>
          <button
            type="button"
            className="btn"
            disabled={runningKinds.has('recipes_caption') || captionRecipesMut.isPending}
            onClick={() =>
              startJob('recipes_caption', () =>
                captionRecipesMut.mutateAsync({
                  limit: capRecLimit ? Number(capRecLimit) : null,
                  force: capRecForce,
                })
              )
            }
          >
            Caption recipes
          </button>
          {trackedJobs.recipes_caption ? (
            <JobProgress
              jobId={trackedJobs.recipes_caption.id}
              initialJob={trackedJobs.recipes_caption}
              onComplete={handleJobComplete}
            />
          ) : null}
        </Card>

        {/* Caption reviews */}
        <Card className="stack">
          <div className="between">
            <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>Caption reviews</h3>
            <Sparkles size={16} className="muted" aria-hidden="true" />
          </div>
          <div className="row">
            <div className="field" style={{ width: 120 }}>
              <label htmlFor="cap-rev-limit" className="field-label">
                Limit
              </label>
              <input
                id="cap-rev-limit"
                type="number"
                min="1"
                className="input"
                value={capRevLimit}
                onChange={(e) => setCapRevLimit(e.target.value)}
              />
            </div>
            <label className="row small" style={{ marginTop: 18, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={capRevForce}
                onChange={(e) => setCapRevForce(e.target.checked)}
              />
              Force recaption
            </label>
          </div>
          <button
            type="button"
            className="btn"
            disabled={runningKinds.has('reviews_caption') || captionReviewsMut.isPending}
            onClick={() =>
              startJob('reviews_caption', () =>
                captionReviewsMut.mutateAsync({
                  limit: capRevLimit ? Number(capRevLimit) : null,
                  force: capRevForce,
                })
              )
            }
          >
            Caption reviews
          </button>
          {trackedJobs.reviews_caption ? (
            <JobProgress
              jobId={trackedJobs.reviews_caption.id}
              initialJob={trackedJobs.reviews_caption}
              onComplete={handleJobComplete}
            />
          ) : null}
        </Card>
      </div>

      {/* Extract restaurants */}
      <Card className="stack">
        <div className="between">
          <h3 style={{ fontSize: 15, fontWeight: 600, margin: 0 }}>
            Extract restaurants (M1L1 batch pipeline)
          </h3>
          <Badge variant="warn">Many LLM calls</Badge>
        </div>
        <div className="card-subtle row" style={{ gap: 8, borderColor: 'var(--warn)' }}>
          <AlertTriangle size={16} style={{ color: 'var(--warn)', flexShrink: 0 }} aria-hidden="true" />
          <span className="small">
            Running extraction over the full California Culinary Map issues many LLM calls and
            requires a real LLM provider for meaningful extraction. Use a small limit for testing.
          </span>
        </div>
        <div className="row">
          <div className="field" style={{ width: 120 }}>
            <label htmlFor="ext-limit" className="field-label">
              Limit
            </label>
            <input
              id="ext-limit"
              type="number"
              min="1"
              className="input"
              value={extLimit}
              onChange={(e) => setExtLimit(e.target.value)}
            />
          </div>
          <div className="field" style={{ width: 120 }}>
            <label htmlFor="ext-workers" className="field-label">
              Workers (1–8)
            </label>
            <input
              id="ext-workers"
              type="number"
              min="1"
              max="8"
              className="input"
              value={extWorkers}
              onChange={(e) => setExtWorkers(e.target.value)}
            />
          </div>
          <label className="row small" style={{ marginTop: 18, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={extMerge}
              onChange={(e) => setExtMerge(e.target.checked)}
            />
            Merge into store
          </label>
          <button
            type="button"
            className="btn"
            style={{ marginTop: 18 }}
            disabled={runningKinds.has('restaurants_extract') || extractMut.isPending}
            onClick={() =>
              startJob('restaurants_extract', () =>
                extractMut.mutateAsync({
                  limit: extLimit ? Number(extLimit) : null,
                  workers: Number(extWorkers) || 1,
                  merge: extMerge,
                })
              )
            }
          >
            Run extraction
          </button>
        </div>
        {trackedJobs.restaurants_extract ? (
          <JobProgress
            jobId={trackedJobs.restaurants_extract.id}
            initialJob={trackedJobs.restaurants_extract}
            onComplete={handleJobComplete}
          />
        ) : null}
      </Card>

      {/* Job History */}
      <section className="stack" aria-label="Job history">
        <h3 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>
          Job history ({jobs.length})
        </h3>
        {jobs.length === 0 ? (
          <Card subtle className="small muted">
            No pipeline jobs have been run in this server session yet.
          </Card>
        ) : (
          <div className="stack">
            {jobs.map((job) => (
              <JobProgress
                key={job.id}
                jobId={job.id}
                initialJob={job}
                onComplete={handleJobComplete}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
