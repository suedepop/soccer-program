import type { PDFDocument, PDFFont } from 'pdf-lib';
import { rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { BLEED_IN, SHEET_TRIM_IN, SHEET_BLEED_IN } from './config';

/**
 * Draws one placeholder page — a plain sheet stamped with a section name —
 * into `doc` for the Program PDF's non-ad pages (covers, rosters,
 * schedules...). See config.ts's PROGRAM_PLACEHOLDERS for the list and order.
 *
 * Pure pdf-lib, no Chrome involved: it runs both server-side, merged in with
 * the Puppeteer-rendered ad sheets in lib/render.ts, and client-side in
 * ProgramPdfExport.tsx, so a placeholder page never costs a browser render.
 *
 * Sized and boxed the same as the ad sheets around it — trim size plus the
 * printer's bleed on every side, with a TrimBox marking the cut line — and
 * set in a real embedded font rather than pdf-lib's StandardFonts, which
 * reference the 14 built-in PDF fonts by name instead of embedding a font
 * program. A "no fonts embedded" check from the printer's RIP would flag
 * those even though every reader has them.
 *
 * `fontBaseUrl` is where to fetch the font files from: an absolute origin
 * server-side (see baseUrl() in lib/render.ts, which has no page of its own
 * to resolve a relative URL against), or left as `''` in the browser, where a
 * relative fetch resolves against the admin page already loaded.
 */
export async function addPlaceholderPage(
  doc: PDFDocument,
  label: string,
  fontBaseUrl = ''
): Promise<void> {
  const bleedPt = BLEED_IN * 72;
  const trimWidth = SHEET_TRIM_IN.widthIn * 72;
  const trimHeight = SHEET_TRIM_IN.heightIn * 72;
  const mediaWidth = SHEET_BLEED_IN.widthIn * 72;
  const mediaHeight = SHEET_BLEED_IN.heightIn * 72;

  const page = doc.addPage([mediaWidth, mediaHeight]);
  // The artwork (just the dashed border and two lines of text below) stays
  // inside the trim box — this is a marker page, not something that needs to
  // bleed — but the box metadata still has to match every other page in the
  // book, or a merged PDF ends up with sheets of two different physical sizes.
  page.setBleedBox(0, 0, mediaWidth, mediaHeight);
  page.setTrimBox(bleedPt, bleedPt, trimWidth, trimHeight);

  const { titleFont, kickerFont } = await getFonts(doc, fontBaseUrl);

  // Inset dashed border, so a stray placeholder is obvious even flipping
  // through a printed stack, not just on screen. Measured from the trim box,
  // not the sheet edge.
  page.drawRectangle({
    x: bleedPt + 36,
    y: bleedPt + 36,
    width: trimWidth - 72,
    height: trimHeight - 72,
    borderColor: rgb(0.75, 0.75, 0.75),
    borderWidth: 1,
    borderDashArray: [6, 4],
  });

  const kicker = 'PLACEHOLDER — REPLACE BEFORE PRINTING';
  const kickerSize = 10;
  page.drawText(kicker, {
    x: bleedPt + (trimWidth - kickerFont.widthOfTextAtSize(kicker, kickerSize)) / 2,
    y: bleedPt + trimHeight / 2 + 36,
    size: kickerSize,
    font: kickerFont,
    color: rgb(0.55, 0.53, 0.51),
  });

  const titleSize = 28;
  page.drawText(label, {
    x: bleedPt + (trimWidth - titleFont.widthOfTextAtSize(label, titleSize)) / 2,
    y: bleedPt + trimHeight / 2 - titleSize / 2,
    size: titleSize,
    font: titleFont,
    color: rgb(0.08, 0.07, 0.06),
  });
}

/**
 * Embedding is per-document (pdf-lib fonts aren't shareable across
 * PDFDocument instances) but every placeholder page in the same document
 * needs the same two weights, so this fetches and embeds them once per `doc`
 * and reuses the result — otherwise a full Program PDF's nine placeholder
 * pages would each redo the same font fetch and subset.
 */
const fontCache = new WeakMap<PDFDocument, Promise<{ titleFont: PDFFont; kickerFont: PDFFont }>>();

function getFonts(doc: PDFDocument, fontBaseUrl: string) {
  let pending = fontCache.get(doc);
  if (!pending) {
    pending = loadFonts(doc, fontBaseUrl);
    fontCache.set(doc, pending);
  }
  return pending;
}

async function loadFonts(doc: PDFDocument, fontBaseUrl: string) {
  doc.registerFontkit(fontkit);
  const [boldBytes, regularBytes] = await Promise.all([
    fetch(`${fontBaseUrl}/fonts/roboto-bold.ttf`).then((r) => r.arrayBuffer()),
    fetch(`${fontBaseUrl}/fonts/roboto-regular.ttf`).then((r) => r.arrayBuffer()),
  ]);
  const [titleFont, kickerFont] = await Promise.all([
    doc.embedFont(boldBytes, { subset: true }),
    doc.embedFont(regularBytes, { subset: true }),
  ]);
  return { titleFont, kickerFont };
}
