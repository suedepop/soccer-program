import 'server-only';
import fs from 'node:fs/promises';
import path from 'node:path';
import { db, DATA_DIR, now } from './db';
import { renderProgramIdml } from './idml';

/**
 * Long-running exports tracked in the background instead of held open on one
 * HTTP request. The IDML book export is the first (only, for now) kind: it
 * screenshots every sheet's background and resamples every photo, which for
 * a real book takes minutes — long enough that a plain "wait for the
 * response" download either times out somewhere between the browser and the
 * server, or just reads as a hang with a duplicate click waiting to happen.
 * See /admin's export card and IdmlExportPanel.tsx for the UI this backs.
 *
 * Only ever one job per type, by design (see the export_jobs table's own
 * comment in db.ts): starting a new export replaces whatever the last one
 * of that type left behind, win or lose, rather than accumulating a history
 * to prune.
 *
 * This app is a persistent Node process (next dev / next start), not a
 * serverless function — so code that keeps running after an API route
 * returns its response is not at risk of being killed mid-render the way it
 * would be on a cold-starting platform. A job's async work is simply started
 * and never awaited by the route that kicked it off.
 */

export type ExportJobType = 'idml';
export type ExportJobStatus = 'running' | 'succeeded' | 'failed';

export interface ExportJob {
  type: ExportJobType;
  status: ExportJobStatus;
  paidOnly: boolean;
  progressCurrent: number;
  progressTotal: number;
  progressLabel: string;
  errorMessage: string | null;
  resultBytes: number | null;
  createdBy: number | null;
  createdAt: string;
  finishedAt: string | null;
}

interface JobRow {
  type: string;
  status: string;
  paid_only: number;
  progress_current: number;
  progress_total: number;
  progress_label: string;
  error_message: string | null;
  result_path: string | null;
  result_bytes: number | null;
  created_by: number | null;
  created_at: string;
  finished_at: string | null;
}

function toJob(row: JobRow): ExportJob {
  return {
    type: row.type as ExportJobType,
    status: row.status as ExportJobStatus,
    paidOnly: !!row.paid_only,
    progressCurrent: row.progress_current,
    progressTotal: row.progress_total,
    progressLabel: row.progress_label,
    errorMessage: row.error_message,
    resultBytes: row.result_bytes,
    createdBy: row.created_by,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  };
}

export function getExportJob(type: ExportJobType): ExportJob | null {
  const row = db().prepare('SELECT * FROM export_jobs WHERE type = ?').get(type) as JobRow | undefined;
  return row ? toJob(row) : null;
}

/** The finished file's path on disk, or null if this job never succeeded (or was replaced by a later one). */
export function exportResultPath(type: ExportJobType): string | null {
  const row = db()
    .prepare(`SELECT result_path FROM export_jobs WHERE type = ? AND status = 'succeeded'`)
    .get(type) as { result_path: string | null } | undefined;
  return row?.result_path ? path.join(DATA_DIR, row.result_path) : null;
}

export class ExportJobConflictError extends Error {}

const EXPORTS_DIR = path.join(DATA_DIR, 'exports');

function resultFilePath(type: ExportJobType): string {
  return path.join(EXPORTS_DIR, `${type}.zip`);
}

/**
 * Starts an IDML export in the background and returns as soon as it is
 * recorded as running — see the module doc comment for why this does not
 * (and does not need to) wait for it to finish.
 *
 * Throws {@link ExportJobConflictError} if one is already running: the UI
 * disables its own start button while running, but the guard belongs here
 * too, since two admins in two tabs are exactly the kind of race a client
 * disabled-state alone would not catch.
 */
export function startIdmlExportJob(opts: {
  userId: number;
  sessionCookie: string;
  paidOnly: boolean;
  /** See renderProgramIdml — a fast, one-or-few-sheet round trip for debugging whether InDesign accepts the file at all. */
  maxSheets?: number;
}): void {
  const existing = getExportJob('idml');
  if (existing?.status === 'running') {
    throw new ExportJobConflictError('An IDML export is already running.');
  }

  db()
    .prepare(
      `INSERT INTO export_jobs
         (type, status, paid_only, progress_current, progress_total, progress_label,
          error_message, result_path, result_bytes, created_by, created_at, finished_at)
       VALUES ('idml', 'running', ?, 0, 0, 'Starting…', NULL, NULL, NULL, ?, ?, NULL)
       ON CONFLICT(type) DO UPDATE SET
         status = 'running', paid_only = excluded.paid_only,
         progress_current = 0, progress_total = 0, progress_label = 'Starting…',
         error_message = NULL, result_path = NULL, result_bytes = NULL,
         created_by = excluded.created_by, created_at = excluded.created_at, finished_at = NULL`
    )
    .run(opts.paidOnly ? 1 : 0, opts.userId, now());

  runIdmlExportJob(opts).catch((err) => {
    // runIdmlExportJob catches everything it can attribute to the render
    // itself and records it on the job row — reaching here means something
    // broke in the bookkeeping around that (a DB write failing, say), which
    // otherwise would have vanished as an unhandled rejection with the job
    // stuck showing 'running' forever.
    console.error('[exportJobs] idml export job failed outside its own error handling:', err);
    db()
      .prepare(
        `UPDATE export_jobs SET status = 'failed', error_message = ?, finished_at = datetime('now') WHERE type = 'idml'`
      )
      .run(err instanceof Error ? err.message : String(err));
  });
}

async function runIdmlExportJob(opts: {
  userId: number;
  sessionCookie: string;
  paidOnly: boolean;
  maxSheets?: number;
}): Promise<void> {
  const setProgress = (current: number, total: number, label: string) => {
    db()
      .prepare(`UPDATE export_jobs SET progress_current = ?, progress_total = ?, progress_label = ? WHERE type = 'idml'`)
      .run(current, total, label);
  };

  try {
    const buffer = await renderProgramIdml(opts.sessionCookie, {
      paidOnly: opts.paidOnly,
      maxSheets: opts.maxSheets,
      onProgress: setProgress,
    });

    await fs.mkdir(EXPORTS_DIR, { recursive: true });
    const filePath = resultFilePath('idml');
    // Old file (if any) is only ever replaced once the new one is actually
    // ready — a failed re-export should not cost the admin the last good one
    // any earlier than the job row itself already does.
    await fs.writeFile(filePath, buffer);

    db()
      .prepare(
        `UPDATE export_jobs
           SET status = 'succeeded', progress_label = 'Done', result_path = ?, result_bytes = ?,
               finished_at = datetime('now')
         WHERE type = 'idml'`
      )
      .run(path.relative(DATA_DIR, filePath), buffer.length);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    db()
      .prepare(
        `UPDATE export_jobs SET status = 'failed', error_message = ?, finished_at = datetime('now') WHERE type = 'idml'`
      )
      .run(message);
  }
}
