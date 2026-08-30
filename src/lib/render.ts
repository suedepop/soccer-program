import 'server-only';
import type { Browser } from 'puppeteer';
import { PDFDocument } from 'pdf-lib';
import {
  AD_SIZES,
  BLEED_IN,
  CSS_DPI,
  PRINT_SCALE,
  PROGRAM_PLACEHOLDERS,
  SHEET_BLEED_IN,
  SHEET_TRIM_IN,
  type AdSize,
} from './config';
import { addPlaceholderPage } from './pdfPlaceholder';

/**
 * Print rendering works by pointing headless Chrome at our own /print routes
 * and screenshotting them at a 3.125x device scale factor, which turns the
 * 96dpi CSS layout into a 300dpi image. The parent's preview and the printer's
 * file are literally the same DOM.
 */

let browserPromise: Promise<Browser> | null = null;

async function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = (async () => {
      const puppeteer = (await import('puppeteer')).default;
      return puppeteer.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'],
      });
    })().catch((err) => {
      browserPromise = null;
      throw err;
    });
  }
  return browserPromise;
}

export async function closeBrowser() {
  if (browserPromise) {
    const b = await browserPromise.catch(() => null);
    browserPromise = null;
    await b?.close();
  }
}

function baseUrl(): string {
  return (process.env.PRINT_BASE_URL || 'http://127.0.0.1:3000').replace(/\/$/, '');
}

/**
 * Hard ceiling on one render, independent of anything that happens inside
 * `fn`. `settle()` already bounds the waits *within* a loaded page (a stalled
 * font, a stalled image) — see its own comments — but nothing previously
 * bounded the browser-level calls around it: `browser.newPage()`, `page.goto`
 * beyond its own timeout, `page.pdf()`. If headless Chrome itself wedges
 * (typically OOM after enough renders share one process), those hang forever.
 * This is generous enough to sit above a legitimate worst case (a 60s goto
 * plus a ~60s settle) — with room for a genuinely slow machine running
 * several of these at once — without being so long a real hang goes
 * unnoticed.
 */
const RENDER_TIMEOUT_MS = 240_000;

/** One retry, since a lone timeout is now a page problem, not a browser one — see withPage. */
const RENDER_RETRIES = 1;

/**
 * Each render gets its own incognito context — a separate cookie jar and
 * page, torn down as a unit — rather than sharing the browser's single
 * default context. Several renders now run at once for one export (an IDML
 * or PDF book renders every sheet's background/page concurrently), and a
 * context is cheap enough that isolating them costs nothing worth noticing.
 *
 * It also scopes a timeout's fallout: a stuck render's context is closed on
 * its own, and every *other* concurrent render keeps going. Only if closing
 * that one context itself hangs — the sign the browser process, not just this
 * page, has actually wedged — does this fall back to dropping the whole
 * shared browser, which does take every concurrently-running render down
 * with it. That is the rarer case; a single slow page no longer is one.
 *
 * That isolation is also what makes a timeout safe to retry: it used to mean
 * "the shared browser may be dying," which a retry would only have thrown
 * straight back into. Now it usually just means this one render lost a race
 * against real contention — a machine also busy rendering two or three
 * siblings, or a slow disk on a cold image read — so one retry, on a
 * completely fresh context, is given before giving up and surfacing it.
 */
async function withPage<T>(
  sessionCookie: string,
  fn: (page: import('puppeteer').Page) => Promise<T>
): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= RENDER_RETRIES; attempt++) {
    try {
      return await withPageAttempt(sessionCookie, fn);
    } catch (err) {
      lastErr = err;
      if (!(err instanceof Error) || err.message !== 'Render timed out.') throw err;
    }
  }
  throw lastErr;
}

async function withPageAttempt<T>(
  sessionCookie: string,
  fn: (page: import('puppeteer').Page) => Promise<T>
): Promise<T> {
  const browser = await getBrowser();
  const context = await browser.createBrowserContext();
  let timedOut = false;

  try {
    const page = await context.newPage();
    await page.setCookie({
      name: 'whs_session',
      value: sessionCookie,
      domain: new URL(baseUrl()).hostname,
      path: '/',
      httpOnly: true,
    });
    return await Promise.race([
      fn(page),
      new Promise<never>((_, reject) => {
        setTimeout(() => {
          timedOut = true;
          reject(new Error('Render timed out.'));
        }, RENDER_TIMEOUT_MS);
      }),
    ]);
  } finally {
    // A wedged context can make close() itself hang; don't let that turn into
    // one more thing this call never returns from. If it does hang, the
    // browser process itself is the more likely culprit, not just this one
    // context — drop the shared instance so the next render starts a fresh
    // Chrome instead of inheriting one that never recovers.
    const closed = await Promise.race([
      context.close().then(() => true).catch(() => false),
      new Promise<boolean>((res) => setTimeout(() => res(false), 5_000)),
    ]);
    if (!closed && timedOut) {
      await closeBrowser().catch(() => {});
    }
  }
}

/**
 * Trims a page's raw text down to something a one-line error can carry —
 * collapsed whitespace, capped length. Used for both an HTTP error body and a
 * live DOM's content, so whichever one actually has the interesting text
 * (Next.js embeds a server error's message in either, depending on exactly
 * how the page failed) makes it into the thrown error instead of a bare
 * "the print page never became ready".
 */
function snippet(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 400);
}

/**
 * A non-2xx response almost always means the /print/* route itself threw for
 * this specific ad's data, not that the page loaded slowly — and it is worth
 * catching here, before `settle()`'s 30s selector wait, both because it is
 * faster and because the response body still has whatever Next.js said about
 * the failure, which `page.content()` after a client-side error overlay takes
 * over often does not.
 */
async function assertGotoOk(
  response: import('puppeteer').HTTPResponse | null,
  page: import('puppeteer').Page
): Promise<void> {
  const status = response?.status();
  if (status && status < 400) return;
  const body = await response
    ?.text()
    .then(snippet)
    .catch(() => '');
  throw new Error(
    `${page.url()} returned ${status ?? 'no response'}${body ? ` — ${body}` : ''}`
  );
}

async function settle(page: import('puppeteer').Page) {
  try {
    await page.waitForSelector('[data-print-ready]', { timeout: 30_000 });
  } catch (err) {
    // Reaching here despite assertGotoOk means the *initial* response was
    // fine — so this is either a genuinely slow first paint, or something
    // failed after the fact (a client-side exception). Either way, whatever
    // the page actually rendered is more useful than the timeout itself.
    const html = await page.content().catch(() => '');
    const reason = err instanceof Error ? err.message : String(err);
    throw new Error(`${page.url()} never became print-ready (${reason})${html ? ` — ${snippet(html)}` : ''}`);
  }
  await page.evaluate(async () => {
    const FONTS_TIMEOUT_MS = 15_000;
    const IMAGE_TIMEOUT_MS = 15_000;

    // fonts.ready is documented as resolving once every font face is loaded
    // or failed, but in practice it can sit open for as long as anything else
    // on the page has a request in flight — including an image that neither
    // loads nor errors. Every font here is self-hosted and tiny, so 15s of
    // waiting is already generous; past that, proceed with whatever loaded.
    await Promise.race([
      (document as Document & { fonts: FontFaceSet }).fonts.ready,
      new Promise<void>((res) => setTimeout(res, FONTS_TIMEOUT_MS)),
    ]);

    const imgs = Array.from(document.images);
    // A normal broken image still fires 'error' and this moves on. What it
    // doesn't cover is a request that neither loads nor errors — a stalled
    // connection, a server that accepts and never answers — which used to
    // hold this wait open forever and, with it, the whole export. A per-image
    // ceiling treats "never resolved" the same as any other failed image.
    await Promise.all(
      imgs.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((res) => {
              const done = () => res();
              img.addEventListener('load', done, { once: true });
              img.addEventListener('error', done, { once: true });
              setTimeout(done, IMAGE_TIMEOUT_MS);
            })
      )
    );
  });
}

/** One ad as a print-resolution PNG (300 DPI at its trim size). */
export async function renderAdPng(adId: number, size: AdSize, sessionCookie: string) {
  const spec = AD_SIZES[size];
  const width = Math.round(spec.widthIn * CSS_DPI);
  const height = Math.round(spec.heightIn * CSS_DPI);

  return withPage(sessionCookie, async (page) => {
    await page.setViewport({ width, height, deviceScaleFactor: PRINT_SCALE });
    const response = await page.goto(`${baseUrl()}/print/ad/${adId}`, {
      waitUntil: 'networkidle0',
      timeout: 60_000,
    });
    await assertGotoOk(response, page);
    await settle(page);
    const buf = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width, height } });
    return Buffer.from(buf);
  });
}

/**
 * How many sheets to render at once. Each is its own headless-Chrome page
 * navigation, so this is a memory/CPU knob more than a speed one — pushing it
 * up finishes sooner but stacks that many Chrome renderer processes on a
 * small VM at the same time.
 */
const PDF_PAGE_CONCURRENCY = 3;

/** Runs `fn` over 0..n-1 with at most `concurrency` in flight, results in order. */
export async function mapWithConcurrency<T>(
  n: number,
  concurrency: number,
  fn: (i: number) => Promise<T>
): Promise<T[]> {
  const results = new Array<T>(n);
  let next = 0;
  async function worker() {
    while (next < n) {
      const i = next++;
      results[i] = await fn(i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, n) }, worker));
  return results;
}

const BLEED_PT = BLEED_IN * 72;
const TRIM_WIDTH_PT = SHEET_TRIM_IN.widthIn * 72;
const TRIM_HEIGHT_PT = SHEET_TRIM_IN.heightIn * 72;
const BLEED_WIDTH_PT = SHEET_BLEED_IN.widthIn * 72;
const BLEED_HEIGHT_PT = SHEET_BLEED_IN.heightIn * 72;

/**
 * One sheet of the assembled book, as a single-page PDF — trim size plus the
 * printer's bleed on every side (see /print/program's own bleed handling),
 * with the trim line marked in the page's TrimBox so the file still says
 * exactly where the finished edge is.
 */
export async function renderProgramPagePdf(
  pageIndex: number,
  sessionCookie: string,
  opts?: { paidOnly?: boolean }
) {
  const qs = new URLSearchParams({ page: String(pageIndex), bleed: '1' });
  if (opts?.paidOnly) qs.set('paidOnly', '1');

  const buf = await withPage(sessionCookie, async (page) => {
    await page.setViewport({
      width: Math.round(SHEET_BLEED_IN.widthIn * CSS_DPI),
      height: Math.round(SHEET_BLEED_IN.heightIn * CSS_DPI),
      deviceScaleFactor: 1,
    });
    const response = await page.goto(`${baseUrl()}/print/program?${qs}`, {
      waitUntil: 'networkidle0',
      timeout: 60_000,
    });
    await assertGotoOk(response, page);
    await settle(page);
    const pdf = await page.pdf({
      width: `${SHEET_BLEED_IN.widthIn}in`,
      height: `${SHEET_BLEED_IN.heightIn}in`,
      printBackground: true,
      preferCSSPageSize: false,
      margin: { top: '0', bottom: '0', left: '0', right: '0' },
    });
    return Buffer.from(pdf);
  });

  // Chrome's page.pdf() sizes the page to exactly what was asked for, but has
  // no notion of "trim line inside this sheet" — that's stamped in here.
  const doc = await PDFDocument.load(buf);
  const sheet = doc.getPage(0);
  sheet.setMediaBox(0, 0, BLEED_WIDTH_PT, BLEED_HEIGHT_PT);
  sheet.setBleedBox(0, 0, BLEED_WIDTH_PT, BLEED_HEIGHT_PT);
  sheet.setTrimBox(BLEED_PT, BLEED_PT, TRIM_WIDTH_PT, TRIM_HEIGHT_PT);
  return Buffer.from(await doc.save({ useObjectStreams: false }));
}

/**
 * The assembled book: every ad packed onto 8.5x11 sheets, as one PDF.
 *
 * Rendered one sheet at a time and merged, rather than a single Chrome
 * navigation producing every page at once. A book long enough to be worth
 * mailing to a printer is also long enough that "wait for every image on
 * every page to settle, then produce the whole PDF" can run past any timeout
 * worth setting. A sheet at a time keeps each render small and bounded, so a
 * slow ad only ever costs that one sheet instead of the whole book — and the
 * caller can report progress per sheet, which a single opaque request can't.
 *
 * The full run (not paid-only) also gets a placeholder page for every
 * non-ad section — see PROGRAM_PLACEHOLDERS — stamped in before and after the
 * ad sheets so the file handed to the printer already has a page to hold.
 */
export async function renderProgramPdf(
  sessionCookie: string,
  opts: { paidOnly?: boolean; pageCount: number }
) {
  const merged = await PDFDocument.create();
  // pdf-lib defaults to packing objects into compressed object streams, which
  // a printer's RIP or a quick `strings`/grep on the file may not expect —
  // Chrome's own page.pdf() never produces one. Keeping objects uncompressed
  // trades a bit of file size for a PDF that reads exactly like the
  // single-shot render this replaced.
  const saveOpts = { useObjectStreams: false };
  const placeholders = opts.paidOnly ? null : PROGRAM_PLACEHOLDERS;

  if (placeholders) {
    for (const label of placeholders.before) await addPlaceholderPage(merged, label, baseUrl());
  }

  if (opts.pageCount > 0) {
    const pages = await mapWithConcurrency(opts.pageCount, PDF_PAGE_CONCURRENCY, (i) =>
      renderProgramPagePdf(i, sessionCookie, { paidOnly: opts.paidOnly })
    );
    for (const buf of pages) {
      const src = await PDFDocument.load(buf);
      const [copied] = await merged.copyPages(src, [0]);
      merged.addPage(copied);
    }
  }

  if (placeholders) {
    for (const label of placeholders.after) await addPlaceholderPage(merged, label, baseUrl());
  }

  return Buffer.from(await merged.save(saveOpts));
}

/** A single sheet of the assembled book, as a 300 DPI PNG. */
export async function renderProgramPagePng(
  pageIndex: number,
  sessionCookie: string,
  opts?: { paidOnly?: boolean }
) {
  const width = 816;
  const height = 1056;
  const qs = new URLSearchParams({ page: String(pageIndex) });
  if (opts?.paidOnly) qs.set('paidOnly', '1');

  return withPage(sessionCookie, async (page) => {
    await page.setViewport({ width, height, deviceScaleFactor: PRINT_SCALE });
    const response = await page.goto(`${baseUrl()}/print/program?${qs}`, {
      waitUntil: 'networkidle0',
      timeout: 60_000,
    });
    await assertGotoOk(response, page);
    await settle(page);
    const buf = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width, height } });
    return Buffer.from(buf);
  });
}

/**
 * One sheet's flattened background — base fill, art, overlay, and decorative
 * frame, for every ad on it — as a 300 DPI PNG at bleed size (see
 * AdCanvas's `backgroundOnly` and /print/program's `part=bg`).
 *
 * The IDML book export (lib/idml.ts) is the only caller. It rebuilds a page's
 * player name, message, attribution, and photos as real InDesign objects, but
 * has no native equivalent for two dozen hand-tuned CSS gradients, patterns,
 * and photographic scrims — so those get flattened into one raster per sheet,
 * sized and positioned to bleed past the trim edge exactly the way the PDF
 * export's own bleed layer does, and everything editable is drawn on top of
 * it in InDesign instead of in this render.
 */
export async function renderProgramPageBackgroundPng(
  pageIndex: number,
  sessionCookie: string,
  opts?: { paidOnly?: boolean }
) {
  const width = Math.round(SHEET_BLEED_IN.widthIn * CSS_DPI);
  const height = Math.round(SHEET_BLEED_IN.heightIn * CSS_DPI);
  const qs = new URLSearchParams({ page: String(pageIndex), part: 'bg' });
  if (opts?.paidOnly) qs.set('paidOnly', '1');

  return withPage(sessionCookie, async (page) => {
    await page.setViewport({ width, height, deviceScaleFactor: PRINT_SCALE });
    const response = await page.goto(`${baseUrl()}/print/program?${qs}`, {
      waitUntil: 'networkidle0',
      timeout: 60_000,
    });
    await assertGotoOk(response, page);
    await settle(page);
    const buf = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width, height } });
    return Buffer.from(buf);
  });
}
