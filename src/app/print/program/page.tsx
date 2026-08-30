import { notFound } from 'next/navigation';
import AdCanvas, { type AdCanvasProps } from '@/components/AdCanvas';
import { requireAdmin } from '@/lib/auth';
import { listProgramAds } from '@/lib/ads';
import { imposeSheets } from '@/lib/impose';
import { BLEED_IN, CSS_DPI, SHEET_TRIM_IN, SHEET_BLEED_IN } from '@/lib/config';

/**
 * Calls AdCanvas directly rather than writing `<AdCanvas {...props} />` —
 * still a plain function call React can render the returned tree from
 * normally, but one that happens *now*, in this try, instead of later inside
 * React's own reconciliation, where a throw could not be caught here at all.
 * Safe only because AdCanvas itself calls no hooks (confirmed: it is a pure
 * function down to its own return); anything it renders via ordinary JSX —
 * BackgroundArt, RichText — still goes through React's normal render path
 * once this returns.
 *
 * One ad's data should not cost the whole sheet its `data-print-ready`,
 * taking every other ad on it — and, via the per-sheet render this fronts,
 * nothing else in the book — down over a single bad field. The failure
 * still needs to be loud, though: this ad prints exactly as a red box saying
 * so, in the book itself, rather than silently going blank.
 */
function renderAdSafely(adId: number, props: AdCanvasProps) {
  try {
    return AdCanvas(props);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return (
      <div
        style={{
          position: 'absolute',
          inset: 0,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          textAlign: 'center',
          padding: 10,
          background: '#fceaea',
          color: '#7a1414',
          fontSize: 11,
          fontFamily: 'monospace',
          overflow: 'hidden',
        }}
      >
        Ad #{adId} failed to render: {message}
      </div>
    );
  }
}

export const dynamic = 'force-dynamic';

const SHEET_W = SHEET_TRIM_IN.widthIn * CSS_DPI; // 816
const SHEET_H = SHEET_TRIM_IN.heightIn * CSS_DPI; // 1056
const BLEED_SHEET_W = SHEET_BLEED_IN.widthIn * CSS_DPI; // 840
const BLEED_SHEET_H = SHEET_BLEED_IN.heightIn * CSS_DPI; // 1080
const BLEED_PX = BLEED_IN * CSS_DPI; // 12

/**
 * A single scale factor, not one per axis, so the background is enlarged
 * rather than stretched. `max` means the shorter axis overshoots the bleed
 * box slightly — harmless, since the outer wrapper below clips to it — while
 * the longer axis (width, here) lands exactly on it.
 */
const BLEED_SCALE = Math.max(BLEED_SHEET_W / SHEET_W, BLEED_SHEET_H / SHEET_H);

export default async function PrintProgramPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; paidOnly?: string; bleed?: string; part?: string }>;
}) {
  await requireAdmin();
  const sp = await searchParams;

  const paidOnly = sp.paidOnly === '1';
  // 'bg' is the IDML export's own use of this route (see lib/idml.ts): it
  // wants a screenshot of just the enlarged background layer below, with none
  // of the real content over it, so it always implies bleed sizing — there
  // would be nothing to see past the trim edge otherwise.
  const bgOnly = sp.part === 'bg';
  const bleed = bgOnly || sp.bleed === '1';
  const sheets = imposeSheets(listProgramAds(paidOnly));
  const only = sp.page !== undefined ? Number(sp.page) : null;
  if (only !== null && (!Number.isInteger(only) || only < 0 || only >= sheets.length)) {
    notFound();
  }
  const visible = only === null ? sheets : [sheets[only]];

  return (
    <>
      {/*
        print/layout.tsx declares `@page { size: 8.5in 11in }` for every
        /print/* route. Puppeteer's page.pdf() call passes
        `preferCSSPageSize: false`, which is documented to make Chrome use
        the requested width/height instead — but empirically the @page size
        still drives the print layout's own page box, so a bled render (a
        bigger physical page, 8.75x11.25in) got laid out as if it were still
        8.5x11in: the sheet, scaled up expecting the extra room, had nowhere
        to bleed into and rendered with a blank margin where the bleed should
        have been. A later @page rule for the same (unqualified) page
        selector overrides an earlier one, so this one — sized to whatever
        this render actually asked Chrome to produce — wins.
      */}
      {bleed && (
        <style>{`@page { size: ${BLEED_SHEET_W}px ${BLEED_SHEET_H}px; margin: 0; }`}</style>
      )}
      <div data-print-ready>
      {visible.map((sheet, i) => {
        // Skipped entirely for a bg-only render: it costs a fit/text pass and
        // a set of <img> loads that settle() would then wait on, for a layer
        // that render never uses.
        const ads = bgOnly
          ? null
          : sheet.map((p) => (
              <div
                key={p.ad.id}
                // Exposed so scripts/smoke.mjs can check the imposition
                // without re-implementing it: which ads share a sheet, and
                // what they look like.
                data-ad-id={p.ad.id}
                data-ad-size={p.ad.size}
                data-ad-background={p.ad.backgroundId}
                data-ad-layout={p.ad.layoutId}
                style={{
                  position: 'absolute',
                  left: `${p.x}%`,
                  top: `${p.y}%`,
                  width: `${p.w}%`,
                  height: `${p.h}%`,
                  overflow: 'hidden',
                }}
              >
                {/* Same as /print/ad: this is the book itself, not a preview
                    of it, so no watermark goes on a licensed photo. */}
                {renderAdSafely(p.ad.id, { ad: p.ad, scale: 1, print: true })}
              </div>
            ));

        if (!bleed) {
          return (
            <div
              key={i}
              className="sheet"
              style={{ width: SHEET_W, height: SHEET_H, position: 'relative', background: '#fff' }}
            >
              {ads}
            </div>
          );
        }

        return (
          <div
            key={i}
            className="sheet"
            style={{
              width: BLEED_SHEET_W,
              height: BLEED_SHEET_H,
              position: 'relative',
              overflow: 'hidden',
              background: '#fff',
            }}
          >
            {/*
              Nothing in this design is drawn with a bleed-aware margin — ad
              content already runs edge-to-edge at trim size (see AD_SIZES's
              "finished trim size" comment) — so bleed is faked by drawing each
              ad's background twice: once here, uniformly enlarged around the
              sheet's centre so it reaches past the trim line, and once more
              at true size in the real ads below, which sit on top and cover
              the interior completely. Only the sliver of enlarged background
              that pokes out past the trim edge is ever visible, so this is
              the only part of the render that grows into the bleed area —
              photos, text, and frames stay exactly the size they print at.
            */}
            <div
              aria-hidden
              style={{
                position: 'absolute',
                left: BLEED_PX,
                top: BLEED_PX,
                width: SHEET_W,
                height: SHEET_H,
                transform: `scale(${BLEED_SCALE})`,
              }}
            >
              {sheet.map((p) => (
                <div
                  key={p.ad.id}
                  style={{
                    position: 'absolute',
                    left: `${p.x}%`,
                    top: `${p.y}%`,
                    width: `${p.w}%`,
                    height: `${p.h}%`,
                    overflow: 'hidden',
                  }}
                >
                  {renderAdSafely(p.ad.id, { ad: p.ad, scale: 1, print: true, backgroundOnly: true })}
                </div>
              ))}
            </div>
            {!bgOnly && (
              <div
                style={{
                  position: 'absolute',
                  left: BLEED_PX,
                  top: BLEED_PX,
                  width: SHEET_W,
                  height: SHEET_H,
                  background: '#fff',
                }}
              >
                {ads}
              </div>
            )}
          </div>
        );
      })}
      </div>
    </>
  );
}
