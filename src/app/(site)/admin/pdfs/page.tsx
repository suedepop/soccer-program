import { currentUser } from '@/lib/auth';
import { listProgramAds } from '@/lib/ads';
import { imposeSheets } from '@/lib/impose';
import { BLEED_IN, PROGRAM_PLACEHOLDERS, SHEET_BLEED_IN } from '@/lib/config';

export const metadata = { title: 'PDFs' };
export const dynamic = 'force-dynamic';

/**
 * Every page of the printed book, each with its own "export this one" link,
 * instead of only the all-at-once download on the dashboard. That download
 * already renders and reports progress a sheet at a time (see
 * ProgramPdfExport.tsx) — this is the fallback for when even that gets stuck
 * on one page: come here and export everything else individually, then
 * re-export just the page that failed once whatever caused it (a stalled
 * photo, a wedged render — see lib/render.ts) clears.
 */
export default async function AdminPdfsPage() {
  const user = await currentUser();
  if (!user?.is_admin) return null;

  const sheets = imposeSheets(listProgramAds());
  const before = PROGRAM_PLACEHOLDERS.before;
  const after = PROGRAM_PLACEHOLDERS.after;
  const total = before.length + sheets.length + after.length;

  return (
    <>
      <div className="card" style={{ marginBottom: 20 }}>
        <h3>PDFs</h3>
        <p style={{ fontSize: 14, color: 'var(--muted)' }}>
          Every page of the book ({total} in all), each downloadable on its own. Every export here
          is sized {SHEET_BLEED_IN.widthIn}×{SHEET_BLEED_IN.heightIn}in — the 8.5×11 trim plus the
          printer&apos;s requested {BLEED_IN}in bleed on all sides, with the trim line marked in
          the file — and has its fonts embedded, ready to hand off page by page if the full-book
          export ever gets stuck on one of them.
        </p>
      </div>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="data">
          <thead>
            <tr>
              <th>#</th>
              <th>Page</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {before.map((label, i) => (
              <PlaceholderRow key={`before-${i}`} n={i + 1} kind="before" index={i} label={label} />
            ))}
            {sheets.map((sheet, i) => (
              <tr key={`sheet-${i}`}>
                <td>{before.length + i + 1}</td>
                <td>
                  Sheet {i + 1} of {sheets.length}
                  <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                    {sheet.map((p) => p.ad.playerName || `Ad #${p.ad.id}`).join(' · ')}
                  </div>
                </td>
                <td>
                  <a className="btn btn-sm btn-secondary" href={`/api/admin/program/pdf/page/${i}`}>
                    Export PDF
                  </a>
                </td>
              </tr>
            ))}
            {after.map((label, i) => (
              <PlaceholderRow
                key={`after-${i}`}
                n={before.length + sheets.length + i + 1}
                kind="after"
                index={i}
                label={label}
              />
            ))}
            {total === 0 && (
              <tr>
                <td colSpan={3} style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>
                  Nothing to export yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function PlaceholderRow({
  n,
  kind,
  index,
  label,
}: {
  n: number;
  kind: 'before' | 'after';
  index: number;
  label: string;
}) {
  return (
    <tr>
      <td>{n}</td>
      <td>
        {label} <span className="badge badge-muted">placeholder</span>
      </td>
      <td>
        <a
          className="btn btn-sm btn-secondary"
          href={`/api/admin/program/pdf/placeholder/${kind}/${index}`}
        >
          Export PDF
        </a>
      </td>
    </tr>
  );
}
