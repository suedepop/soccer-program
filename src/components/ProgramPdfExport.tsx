'use client';

import { useState } from 'react';
import { PROGRAM_PLACEHOLDERS } from '@/lib/config';

/** A handful of sheets in flight at once: fast enough to matter, gentle
 *  enough not to pile up Chrome renderer processes behind the request. */
const CONCURRENCY = 3;

type State =
  | { status: 'idle' }
  | { status: 'working'; done: number }
  | { status: 'error'; message: string };

/**
 * Downloads the assembled program PDF one sheet at a time and stitches the
 * pages together in the browser, instead of asking the server for the whole
 * book in a single request.
 *
 * A book long enough to be worth mailing to a printer is also long enough
 * that "render every page, then send the file" can run past any timeout
 * worth setting, with nothing to show for it while it runs. Fetching it
 * sheet by sheet keeps each request small — see the per-sheet route under
 * api/admin/program/pdf/page — and turns the wait into a progress bar
 * instead of a spinner that might be stuck or might just be slow.
 *
 * The full run (`paidOnly` unset) also stamps in a placeholder page for
 * every non-ad section — see PROGRAM_PLACEHOLDERS — around the fetched ad
 * sheets, same as the server-side render in lib/render.ts.
 */
export default function ProgramPdfExport({
  pageCount,
  paidOnly,
  filename,
  label,
  variant,
}: {
  pageCount: number;
  paidOnly?: boolean;
  filename: string;
  label: string;
  variant?: 'primary' | 'secondary';
}) {
  const [state, setState] = useState<State>({ status: 'idle' });
  const busy = state.status === 'working';

  // The paid-only export has nothing to show for 0 ads. The full export
  // still has its placeholder pages even then, so it stays enabled.
  const disabled = busy || (paidOnly && pageCount === 0);

  async function run() {
    if (disabled) return;
    setState({ status: 'working', done: 0 });

    try {
      const [{ PDFDocument }, { addPlaceholderPage }] = await Promise.all([
        import('pdf-lib'),
        import('@/lib/pdfPlaceholder'),
      ]);
      const qs = paidOnly ? '?paidOnly=1' : '';
      const buffers = new Array<ArrayBuffer>(pageCount);
      let next = 0;
      let done = 0;

      async function worker() {
        while (next < pageCount) {
          const i = next++;
          const res = await fetch(`/api/admin/program/pdf/page/${i}${qs}`);
          if (!res.ok) throw new Error(`Page ${i + 1} of ${pageCount} failed (${res.status}).`);
          buffers[i] = await res.arrayBuffer();
          done += 1;
          setState({ status: 'working', done });
        }
      }
      if (pageCount > 0) {
        await Promise.all(Array.from({ length: Math.min(CONCURRENCY, pageCount) }, worker));
      }

      const merged = await PDFDocument.create();
      if (!paidOnly) {
        for (const label of PROGRAM_PLACEHOLDERS.before) await addPlaceholderPage(merged, label);
      }
      for (const buf of buffers) {
        const src = await PDFDocument.load(buf);
        const [copied] = await merged.copyPages(src, [0]);
        merged.addPage(copied);
      }
      if (!paidOnly) {
        for (const label of PROGRAM_PLACEHOLDERS.after) await addPlaceholderPage(merged, label);
      }

      // Uncompressed object structure, to match what lib/render.ts produces
      // server-side — see the comment there.
      const bytes = await merged.save({ useObjectStreams: false });
      const blob = new Blob([new Uint8Array(bytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      setState({ status: 'idle' });
    } catch (err) {
      setState({
        status: 'error',
        message: err instanceof Error ? err.message : 'Export failed.',
      });
    }
  }

  const percent = pageCount > 0 && state.status === 'working' ? Math.round((100 * state.done) / pageCount) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <button
        type="button"
        className={`btn${variant === 'secondary' ? ' btn-secondary' : ''}`}
        onClick={run}
        disabled={disabled}
      >
        {busy
          ? pageCount > 0
            ? `Rendering… (${state.done}/${pageCount})`
            : 'Rendering…'
          : label}
      </button>
      {busy && (
        <div className="upload-progress" style={{ margin: 0, width: 180 }}>
          <div
            className="upload-bar"
            role="progressbar"
            aria-label={`Rendering ${label}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
          >
            <span style={{ width: `${Math.max(3, percent)}%` }} />
          </div>
        </div>
      )}
      {state.status === 'error' && (
        <div style={{ fontSize: 12, color: 'var(--bad)' }}>{state.message}</div>
      )}
    </div>
  );
}
