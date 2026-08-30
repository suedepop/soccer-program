'use client';

import { useEffect, useRef, useState } from 'react';

/** Mirrors lib/exportJobs.ts's ExportJob — kept separate so this file has no server-only import. */
interface ExportJob {
  status: 'running' | 'succeeded' | 'failed';
  progressCurrent: number;
  progressTotal: number;
  progressLabel: string;
  errorMessage: string | null;
  resultBytes: number | null;
  finishedAt: string | null;
}

const POLL_MS = 2_000;

/**
 * The IDML export used to be a single `<a href>` link holding one HTTP
 * request open for however long the whole book took to render — no
 * indication it was working rather than stuck, and nothing to stop a second
 * click (or a second admin, in another tab) from starting a second render
 * alongside the first, right when the shared Puppeteer browser can least
 * afford the extra load.
 *
 * This polls the job lib/exportJobs.ts tracks server-side instead: a click
 * starts the render in the background and returns immediately, and this
 * panel polls its progress until it finishes, whichever tab or reload
 * happens to be watching when it does.
 */
export default function IdmlExportPanel() {
  const [job, setJob] = useState<ExportJob | null | 'loading'>('loading');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);
  // For a quick round trip while checking whether InDesign accepts the file
  // at all: one real sheet, no front/back matter, seconds instead of minutes
  // — see renderProgramIdml's `maxSheets`.
  const [testMode, setTestMode] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  async function poll() {
    try {
      const res = await fetch('/api/admin/exports/idml', { cache: 'no-store' });
      const data = await res.json();
      if (!mountedRef.current) return;
      const next: ExportJob | null = data.job ?? null;
      setJob(next);
      if (next?.status === 'running') {
        timerRef.current = setTimeout(poll, POLL_MS);
      }
    } catch {
      // A dropped poll is not worth surfacing — the next one, or the next
      // manual refresh, catches up. Only a failed *start* gets its own error.
      if (mountedRef.current) timerRef.current = setTimeout(poll, POLL_MS);
    }
  }

  useEffect(() => {
    poll();
    // Only on mount — poll() re-schedules itself for as long as a job stays running.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start() {
    setStarting(true);
    setStartError(null);
    try {
      const qs = testMode ? '?maxSheets=1' : '';
      const res = await fetch(`/api/admin/exports/idml${qs}`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `Failed to start (${res.status}).`);
      setJob(data.job);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(poll, POLL_MS);
    } catch (err) {
      setStartError(err instanceof Error ? err.message : 'Failed to start.');
    } finally {
      setStarting(false);
    }
  }

  if (job === 'loading') {
    return <div style={{ fontSize: 13, color: 'var(--muted)' }}>Loading…</div>;
  }

  const running = job?.status === 'running';
  const percent =
    job && job.progressTotal > 0 ? Math.round((100 * job.progressCurrent) / job.progressTotal) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="row" style={{ gap: 8, alignItems: 'center' }}>
        <button type="button" className="btn btn-secondary" onClick={start} disabled={running || starting}>
          {running ? 'Rendering…' : starting ? 'Starting…' : job?.status === 'succeeded' ? 'Start new export' : 'Start export'}
        </button>
        {job?.status === 'succeeded' && !running && (
          <a className="btn" href="/api/admin/exports/idml/download">
            Download (
            {job.resultBytes ? `${(job.resultBytes / (1024 * 1024)).toFixed(1)} MB` : '…'}
            )
          </a>
        )}
      </div>

      <label style={{ fontSize: 12, color: 'var(--muted)', display: 'flex', gap: 6, alignItems: 'center' }}>
        <input
          type="checkbox"
          checked={testMode}
          onChange={(e) => setTestMode(e.target.checked)}
          disabled={running || starting}
        />
        Test with 1 page only (faster — for checking InDesign opens the file at all)
      </label>

      {running && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div className="upload-progress" style={{ margin: 0, width: 240 }}>
            <div
              className="upload-bar"
              role="progressbar"
              aria-label="Rendering IDML export"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent}
            >
              <span style={{ width: `${Math.max(3, percent)}%` }} />
            </div>
          </div>
          <div style={{ fontSize: 12, color: 'var(--muted)' }}>{job.progressLabel}</div>
        </div>
      )}

      {job?.status === 'succeeded' && !running && (
        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
          Finished {job.finishedAt ? new Date(`${job.finishedAt}Z`).toLocaleString() : ''}. Starting a
          new export replaces this download.
        </div>
      )}

      {job?.status === 'failed' && (
        <div className="notice notice-bad" style={{ fontSize: 13 }}>
          {job.errorMessage || 'Export failed.'}
        </div>
      )}

      {startError && (
        <div className="notice notice-bad" style={{ fontSize: 13 }}>
          {startError}
        </div>
      )}
    </div>
  );
}
