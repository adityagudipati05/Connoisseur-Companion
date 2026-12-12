"""Tiny in-process job runner for the long-running notebook pipelines (extraction ~20 min, captioning, indexing)."""
from __future__ import annotations

import threading
import time
import traceback
import uuid
from typing import Any, Callable, Optional

from .errors import ApiError


class Job:
    def __init__(self, kind: str):
        self.id = uuid.uuid4().hex[:12]
        self.kind = kind
        self.status = "queued"          # queued | running | succeeded | failed | cancelled
        self.done = 0
        self.total = 0
        self.message = ""
        self.result: Optional[dict] = None
        self.error: Optional[str] = None
        self.created_at = time.time()
        self.started_at: Optional[float] = None
        self.finished_at: Optional[float] = None
        self._cancel = threading.Event()

    def report(self, done: int, total: int, message: str = "") -> None:
        self.done, self.total, self.message = done, total, message

    def cancelled(self) -> bool:
        return self._cancel.is_set()

    def to_dict(self) -> dict:
        return {"id": self.id, "kind": self.kind, "status": self.status,
                "progress": {"done": self.done, "total": self.total,
                             "percent": round(100 * self.done / self.total) if self.total else None},
                "message": self.message, "result": self.result, "error": self.error,
                "created_at": self.created_at, "started_at": self.started_at, "finished_at": self.finished_at}


class JobManager:
    def __init__(self, keep: int = 50):
        self._jobs: dict[str, Job] = {}
        self._lock = threading.Lock()
        self._keep = keep

    def submit(self, kind: str, fn: Callable[[Job], dict]) -> Job:
        with self._lock:
            if any(j.kind == kind and j.status in ("queued", "running") for j in self._jobs.values()):
                raise ApiError(409, "job_already_running", f"A '{kind}' job is already running")
            job = Job(kind)
            self._jobs[job.id] = job
            if len(self._jobs) > self._keep:
                for jid in sorted(self._jobs, key=lambda i: self._jobs[i].created_at)[: len(self._jobs) - self._keep]:
                    if self._jobs[jid].status not in ("queued", "running"):
                        del self._jobs[jid]

        def run():
            job.status, job.started_at = "running", time.time()
            try:
                job.result = fn(job) or {}
                job.status = "cancelled" if job.cancelled() else "succeeded"
            except Exception as e:  # noqa: BLE001
                job.status, job.error = "failed", f"{type(e).__name__}: {e}"
                job.result = {"traceback": traceback.format_exc()[-1500:]}
            finally:
                job.finished_at = time.time()

        threading.Thread(target=run, name=f"job-{kind}-{job.id}", daemon=True).start()
        return job

    def get(self, jid: str) -> Job:
        job = self._jobs.get(jid)
        if not job:
            raise ApiError(404, "job_not_found", f"No job '{jid}'")
        return job

    def list(self) -> list[Job]:
        return sorted(self._jobs.values(), key=lambda j: j.created_at, reverse=True)
