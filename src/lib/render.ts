import 'server-only';
import type { Browser } from 'puppeteer';
import { PDFDocument } from 'pdf-lib';
import { AD_SIZES, CSS_DPI, PRINT_SCALE, PROGRAM_PLACEHOLDERS, type AdSize } from './config';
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

async function withPage<T>(
  sessionCookie: string,
  fn: (page: import('puppeteer').Page) => Promise<T>
): Promise<T> {
  const browser = await getBrowser();
  const page = await browser.newPage();
  try {
    const { hostname } = new URL(baseUrl());
    await browser.setCookie({
      name: 'whs_session',
      value: sessionCookie,
      domain: hostname,
      path: '/',
      httpOnly: true,
    });
    return await fn(page);
  } finally {
    await page.close();
  }
}

async function settle(page: import('puppeteer').Page) {
  await page.waitForSelector('[data-print-ready]', { timeout: 30_000 });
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
    await page.goto(`${baseUrl()}/print/ad/${adId}`, {
      waitUntil: 'networkidle0',
      timeout: 60_000,
    });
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
async function mapWithConcurrency<T>(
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

/** One sheet of the assembled book, as a single-page PDF. */
export async function renderProgramPagePdf(
  pageIndex: number,
  sessionCookie: string,
  opts?: { paidOnly?: boolean }
) {
  const qs = new URLSearchParams({ page: String(pageIndex) });
  if (opts?.paidOnly) qs.set('paidOnly', '1');

  return withPage(sessionCookie, async (page) => {
    await page.setViewport({ width: 816, height: 1056, deviceScaleFactor: 1 });
    await page.goto(`${baseUrl()}/print/program?${qs}`, {
      waitUntil: 'networkidle0',
      timeout: 60_000,
    });
    await settle(page);
    const buf = await page.pdf({
      width: '8.5in',
      height: '11in',
      printBackground: true,
      preferCSSPageSize: false,
      margin: { top: '0', bottom: '0', left: '0', right: '0' },
    });
    return Buffer.from(buf);
  });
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
    for (const label of placeholders.before) await addPlaceholderPage(merged, label);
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
    for (const label of placeholders.after) await addPlaceholderPage(merged, label);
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
    await page.goto(`${baseUrl()}/print/program?${qs}`, {
      waitUntil: 'networkidle0',
      timeout: 60_000,
    });
    await settle(page);
    const buf = await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width, height } });
    return Buffer.from(buf);
  });
}
