import Link from 'next/link';
import AdCanvas from '@/components/AdCanvas';
import AdminAdControls from '@/components/AdminAdControls';
import AdminPrice from '@/components/AdminPrice';
import ProgramPdfExport from '@/components/ProgramPdfExport';
import StatusBadge from '@/components/StatusBadge';
import { currentUser } from '@/lib/auth';
import { listAllAds, listProgramAds } from '@/lib/ads';
import { fourUpSheetCount, imposeSheets } from '@/lib/impose';
import { getLayout, photoQuality } from '@/lib/layouts';
import {
  AD_SIZES,
  AD_STATUS,
  CSS_DPI,
  formatMoney,
  PROGRAM_PLACEHOLDERS,
  type AdStatus,
} from '@/lib/config';

export const metadata = { title: 'Admin' };
export const dynamic = 'force-dynamic';

export default async function AdminPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>;
}) {
  // The layout already shows the gate; this is here because declining to
  // render children does not stop them running, and everything below reads the
  // whole database.
  const user = await currentUser();
  if (!user?.is_admin) return null;

  const sp = await searchParams;
  const filter = (sp.status && sp.status in AD_STATUS ? sp.status : undefined) as
    | AdStatus
    | undefined;

  const all = listAllAds();
  const ads = filter ? all.filter((a) => a.status === filter) : all;

  const totals = {
    submitted: all.filter((a) => a.status === 'submitted'),
    paid: all.filter((a) => a.status === 'paid'),
    draft: all.filter((a) => a.status === 'draft'),
  };
  const owed = totals.submitted.reduce((s, a) => s + a.priceCents, 0);
  const collected = totals.paid.reduce((s, a) => s + a.priceCents, 0);

  const bookAds = listProgramAds();
  const sheets = imposeSheets(bookAds);
  const paidSheets = imposeSheets(listProgramAds(true));
  const fourUp = fourUpSheetCount(sheets);
  // Front matter, back matter — the Program PDF's placeholder pages, on top
  // of the ad sheets. See PROGRAM_PLACEHOLDERS and ProgramPdfExport.
  const placeholderCount = PROGRAM_PLACEHOLDERS.before.length + PROGRAM_PLACEHOLDERS.after.length;

  return (
    <>
      <div className="pricing" style={{ marginBottom: 20 }}>
        <Stat label="Payment due" value={formatMoney(owed)} sub={`${totals.submitted.length} ads`} tone="warn" />
        <Stat label="Collected" value={formatMoney(collected)} sub={`${totals.paid.length} ads`} tone="ok" />
        <Stat
          label="Program length"
          value={`${sheets.length} page${sheets.length === 1 ? '' : 's'}`}
          sub={`${bookAds.length} ads placed · ${totals.draft.length} still drafts`}
          tone="muted"
        />
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <h3>Print files</h3>
        <p style={{ fontSize: 14, color: 'var(--muted)' }}>
          Everything renders at 300 DPI from the same layout the parent previewed. The PDF is the
          assembled book — full pages get their own sheet, and half pages are paired with two
          quarters where possible so the book isn’t a grid of small boxes. Similar backgrounds and
          layouts are kept off the same sheet. The Program PDF also gets a labelled placeholder
          page for covers, rosters, schedules, and the rest of the non-ad content, around the ad
          sheets — swap those out before it goes to the printer.
        </p>
        {fourUp > 0 && (
          <div className="notice notice-info" style={{ marginBottom: 12 }}>
            {fourUp} sheet{fourUp === 1 ? '' : 's'} still {fourUp === 1 ? 'has' : 'have'} four
            quarter-page ads. There aren’t enough half-page ads left to pair them with — selling a
            few more half pages would break them up.
          </div>
        )}
        <div className="row">
          <ProgramPdfExport
            pageCount={sheets.length}
            filename="weir-high-soccer-program.pdf"
            label={`Program PDF (${sheets.length + placeholderCount} pages)`}
          />
          <ProgramPdfExport
            pageCount={paidSheets.length}
            paidOnly
            filename="weir-high-soccer-program-paid.pdf"
            label={`Paid ads only (${paidSheets.length} pages)`}
            variant="secondary"
          />
          <a
            className="btn btn-ghost"
            href="/print/program"
            target="_blank"
            rel="noreferrer"
          >
            Preview in browser
          </a>
        </div>
        {sheets.length > 0 && (
          <details style={{ marginTop: 12 }}>
            <summary style={{ cursor: 'pointer', fontSize: 14, fontWeight: 600 }}>
              Download individual pages as 300 DPI PNGs (2550×3300)
            </summary>
            <div className="row" style={{ marginTop: 10, gap: 6 }}>
              {sheets.map((_, i) => (
                <a
                  key={i}
                  className="btn btn-sm btn-secondary"
                  href={`/api/admin/program/page/${i}`}
                >
                  Page {i + 1}
                </a>
              ))}
            </div>
          </details>
        )}
      </div>

      <div className="card" style={{ marginBottom: 20 }}>
        <h3>InDesign file</h3>
        <p style={{ fontSize: 14, color: 'var(--muted)' }}>
          The whole book as an IDML package, for editing further in InDesign rather than just
          printing the PDF: the player name, message, attribution, and every uploaded photo come
          in as real, editable text and picture frames. Everything else about a background — its
          gradient, pattern, or photo, plus its decorative frame — has no InDesign equivalent, so
          it comes in as one flattened image per page underneath. A name’s chosen shadow/glow/
          outline effect is CSS-only and does not carry over either; the name itself still does.
          This can take a few minutes to render — it screenshots every sheet's background and
          resamples every photo.
        </p>
        <div className="row">
          <a className="btn btn-secondary" href="/api/admin/program/idml">
            Program IDML (.zip)
          </a>
        </div>
        <p style={{ fontSize: 12, color: 'var(--muted)', marginTop: 8, marginBottom: 0 }}>
          The download is a .zip, not a bare .idml — InDesign links to photos and page backgrounds
          by file path rather than embedding them, so they ship in a sibling Links/ folder. Unzip
          it fully and open weir-high-soccer-program.idml from inside that same folder.
        </p>
      </div>

      <div className="row" style={{ marginBottom: 12 }}>
        <FilterLink current={filter} value={undefined} label={`All (${all.length})`} />
        {(Object.keys(AD_STATUS) as AdStatus[]).map((s) => (
          <FilterLink
            key={s}
            current={filter}
            value={s}
            label={`${AD_STATUS[s].label} (${all.filter((a) => a.status === s).length})`}
          />
        ))}
      </div>

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table className="data">
          <thead>
            <tr>
              <th>Ad</th>
              <th>Ordered by</th>
              <th>Size</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {ads.map((ad) => {
              const layout = getLayout(ad.layoutId, ad.size);
              const lowRes = layout.photos.filter((slot, i) => {
                const p = ad.photos.find((x) => x.slot === i);
                return p && photoQuality(ad.size, slot, p, p.zoom ?? 1).quality !== 'good';
              }).length;

              return (
                <tr key={ad.id}>
                  <td>
                    <div style={{ display: 'flex', gap: 10 }}>
                      <div style={{ flex: '0 0 auto' }}>
                        <AdCanvas ad={ad} scale={110 / (AD_SIZES[ad.size].widthIn * CSS_DPI)} />
                      </div>
                      <div>
                        <strong>{ad.playerName || '(no name yet)'}</strong>
                        <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                          #{ad.id} · {layout.name}
                        </div>
                        {lowRes > 0 && (
                          <div className="badge badge-warn" style={{ marginTop: 4 }}>
                            {lowRes} low-res photo{lowRes > 1 ? 's' : ''}
                          </div>
                        )}
                        {ad.adminNotes && (
                          <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                            📝 {ad.adminNotes.slice(0, 80)}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td>
                    <div>{ad.ownerName}</div>
                    <div style={{ fontSize: 12.5, color: 'var(--muted)' }}>
                      <a href={`mailto:${ad.ownerEmail}`}>{ad.ownerEmail}</a>
                      {ad.ownerPhone && <div>{ad.ownerPhone}</div>}
                    </div>
                  </td>
                  <td>
                    {AD_SIZES[ad.size].label}
                    <AdminPrice
                      adId={ad.id}
                      size={ad.size}
                      priceCents={ad.priceCents}
                      status={ad.status}
                    />
                  </td>
                  <td>
                    <StatusBadge status={ad.status} />
                    <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 4 }}>
                      {ad.paidAt
                        ? `paid ${ad.paidAt.slice(0, 10)}`
                        : ad.submittedAt
                          ? `submitted ${ad.submittedAt.slice(0, 10)}`
                          : `started ${ad.createdAt.slice(0, 10)}`}
                    </div>
                  </td>
                  <td style={{ minWidth: 230 }}>
                    <AdminAdControls
                      adId={ad.id}
                      status={ad.status}
                      notes={ad.adminNotes}
                      playerName={ad.playerName}
                      priceCents={ad.priceCents}
                    />
                  </td>
                </tr>
              );
            })}
            {ads.length === 0 && (
              <tr>
                <td colSpan={5} style={{ padding: 30, textAlign: 'center', color: 'var(--muted)' }}>
                  Nothing here yet.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Stat({
  label,
  value,
  sub,
  tone,
}: {
  label: string;
  value: string;
  sub: string;
  tone: 'ok' | 'warn' | 'muted';
}) {
  const color = tone === 'ok' ? 'var(--ok)' : tone === 'warn' ? 'var(--warn)' : 'var(--ink)';
  return (
    <div className="card">
      <div className="kicker">{label}</div>
      <div style={{ fontSize: 30, fontWeight: 800, color, lineHeight: 1.2 }}>{value}</div>
      <div style={{ fontSize: 13, color: 'var(--muted)' }}>{sub}</div>
    </div>
  );
}

function FilterLink({
  current,
  value,
  label,
}: {
  current?: AdStatus;
  value?: AdStatus;
  label: string;
}) {
  const active = current === value;
  return (
    <Link
      className={`btn btn-sm ${active ? '' : 'btn-secondary'}`}
      href={value ? `/admin?status=${value}` : '/admin'}
    >
      {label}
    </Link>
  );
}
