import { useEffect, useRef } from 'react';
import { useCancelJob, useJob } from '../api/hooks.js';
import { Badge } from './Badge.jsx';
import { ErrorBanner } from './ErrorBanner.jsx';
import { JsonViewer } from './JsonViewer.jsx';
import { Spinner } from './Spinner.jsx';

function statusVariant(status) {
  switch (status) {
    case 'succeeded':
      return 'ok';
    case 'failed':
      return 'danger';
    case 'cancelled':
      return 'warn';
    case 'running':
      return 'accent';
    default:
      return 'neutral';
  }
}

export function JobProgress({ jobId, initialJob, onComplete }) {
  const { data: fetchedJob, error } = useJob(jobId);
  const cancelMutation = useCancelJob();
  const job = fetchedJob || initialJob;
  const notifiedRef = useRef(null);

  useEffect(() => {
    if (!job || !onComplete) return;
    const terminal = job.status === 'succeeded' || job.status === 'failed' || job.status === 'cancelled';
    if (terminal && notifiedRef.current !== `${job.id}:${job.status}`) {
      notifiedRef.current = `${job.id}:${job.status}`;
      onComplete(job);
    }
  }, [job, onComplete]);

  if (error) return <ErrorBanner error={error} />;
  if (!job) return null;

  const isActive = job.status === 'queued' || job.status === 'running';
  const pct = job.progress?.percent;
  const done = job.progress?.done ?? 0;
  const total = job.progress?.total ?? 0;

  return (
    <div className="card-subtle stack" aria-live="polite">
      <div className="between">
        <div className="row">
          <span className="mono small" style={{ fontWeight: 600 }}>
            {job.kind}
          </span>
          <Badge variant={statusVariant(job.status)}>{job.status}</Badge>
          {isActive ? <Spinner size={14} /> : null}
        </div>
        <div className="row">
          {total > 0 ? (
            <span className="small muted mono">
              {done}/{total} {pct != null ? `(${Math.round(pct)}%)` : ''}
            </span>
          ) : null}
          {isActive ? (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => cancelMutation.mutate(job.id)}
              disabled={cancelMutation.isPending}
            >
              Cancel
            </button>
          ) : null}
        </div>
      </div>

      <div
        className="progress-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct != null ? Math.round(pct) : isActive ? undefined : job.status === 'succeeded' ? 100 : 0}
        aria-label={`${job.kind} progress`}
      >
        <div
          className="progress-fill"
          style={{
            width:
              pct != null
                ? `${Math.min(100, Math.max(0, pct))}%`
                : job.status === 'succeeded'
                  ? '100%'
                  : isActive
                    ? '35%'
                    : '0%',
          }}
        />
      </div>

      {job.message ? <div className="small">{job.message}</div> : null}

      {job.error ? (
        <ErrorBanner
          error={
            typeof job.error === 'string'
              ? { code: 'job_failed', message: job.error }
              : job.error
          }
        />
      ) : null}

      {job.result ? <JsonViewer data={job.result} maxHeight={180} /> : null}
    </div>
  );
}
