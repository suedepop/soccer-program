import 'server-only';
import sharp from 'sharp';
import JSZip from 'jszip';
import { AD_SIZES, BLEED_IN, CSS_DPI, PRINT_DPI, PROGRAM_PLACEHOLDERS, SHEET_TRIM_IN } from './config';
import { listProgramAds } from './ads';
import { imposeSheets, type Sheet } from './impose';
import { getBackground } from './backgrounds';
import { getLayout, placePhoto, TYPE_BASE, type Box } from './layouts';
import { resolveFont, type AdFont } from './fonts';
import { fitBodyText, fitHeading } from './fit';
import { boldFraction, parseRich, preventOrphans, stripMarkup, MARK_BOLD, MARK_ITALIC, MARK_UNDERLINE } from './richtext';
import { getFileRow, filePath } from './files';
import { renderProgramPageBackgroundPng, mapWithConcurrency } from './render';
import { buildIdml, type PageSpec, type TextFrameSpec, type ImageFrameSpec, type TextRunSpec } from './idml/build';
import type { AdView } from './types';

/**
 * The whole book as an IDML package, for a booster who wants to keep editing
 * it in InDesign rather than just print the PDF.
 *
 * What "porting a CSS-drawn ad into InDesign" means here, concretely: the
 * player name, message, attribution, and every uploaded photo become real,
 * editable InDesign objects — text frames in the right font/size/color, and
 * picture frames cropped exactly the way the parent framed them. Everything
 * else about a background (the ~24 hand-tuned gradients, patterns, and
 * photographic scrims in src/lib/backgrounds.ts, plus each one's decorative
 * frame) has no native InDesign equivalent worth attempting, so it is
 * rendered once per sheet and placed as a single full-bleed image — see
 * AdCanvas's `backgroundOnly` and renderProgramPageBackgroundPng.
 *
 * A name's chosen *effect* (src/lib/effects.ts — drop shadows, glows,
 * outlines) is CSS text-shadow trickery with no InDesign character-format
 * equivalent, so it is the one piece of editable content this does not
 * reproduce: names come across in their plain heading color.
 *
 * Uploaded photos travel as real, relinkable picture frames rather than
 * flattened into the background image, exactly as wide as the ad frame
 * needs them and no wider — resampled down to 300 DPI *at the size they are
 * actually placed*, never up, so a phone photo dropped into a small quarter
 * page slot does not ship at full sensor resolution for no reason. They are
 * delivered as a sibling Links/ folder rather than embedded in the .idml —
 * see {@link renderProgramIdml}'s own doc comment for why, and what that
 * means for opening the file.
 */

/**
 * Puppeteer concurrency for the background renders specifically — gentler
 * than the PDF export's PDF_PAGE_CONCURRENCY (3): a bled, 300 DPI PNG
 * screenshot of every ad on a sheet is heavier per render than that path's
 * page.pdf() call, so the same fan-out leans harder on a machine that's also
 * running everything else this book export needs.
 */
const BACKGROUND_CONCURRENCY = 2;
/** buildSheetPage's own work (sharp + file reads, no Puppeteer) can run wider. */
const SHEET_CONCURRENCY = 3;

function desktopFamily(font: AdFont): string {
  // fonts.ts's `stack` is a CSS font-family list; its first entry is always
  // the exact family name scripts/fetch-desktop-fonts.mjs downloads as a
  // desktop-installable file, so this is the name InDesign needs too — not
  // `font.name`, which is the friendlier label shown in the picker.
  const first = font.stack.split(',')[0].trim();
  return first.replace(/^['"]|['"]$/g, '');
}

/** Mirrors AdCanvas's private helper of the same name. */
function effectiveGlyph(font: AdFont, source: string): number {
  return font.avgGlyph * (1 + (font.boldRatio - 1) * boldFraction(source));
}

/** Mirrors AdCanvas's private helper of the same name. */
function glueLimit(boxWidthPx: number, fontSize: number, bodyFont: AdFont): number {
  return Math.floor((boxWidthPx / (fontSize * bodyFont.avgGlyph)) * 0.85);
}

/**
 * Splits already-orphan-glued source text into IDML paragraphs (one per line
 * break) of runs (one per bold/italic/underline span, per the markup rules in
 * richtext.ts) — see {@link TextFrameSpec.paragraphs} for why a paragraph
 * break has to be structural rather than a character in the text.
 */
function splitParagraphs(source: string): TextRunSpec[][] {
  return source
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) =>
      parseRich(line).map((run) => ({
        text: run.text,
        bold: !!(run.marks & MARK_BOLD),
        italic: !!(run.marks & MARK_ITALIC),
        underline: !!(run.marks & MARK_UNDERLINE),
      }))
    );
}

/** A photo, resampled to no more than 300 DPI at its placed size, ready to embed as a Link. */
async function resamplePhoto(
  srcPath: string,
  drawWIn: number,
  drawHIn: number
): Promise<{ buffer: Buffer; pxW: number; pxH: number }> {
  const targetW = Math.max(1, Math.round(drawWIn * PRINT_DPI));
  const targetH = Math.max(1, Math.round(drawHIn * PRINT_DPI));
  const buffer = await sharp(srcPath)
    .resize(targetW, targetH, { fit: 'inside', withoutEnlargement: true })
    .jpeg({ quality: 90, chromaSubsampling: '4:4:4' })
    .toBuffer();
  const meta = await sharp(buffer).metadata();
  return { buffer, pxW: meta.width ?? targetW, pxH: meta.height ?? targetH };
}

interface AdItems {
  images: ImageFrameSpec[];
  texts: TextFrameSpec[];
  links: { name: string; buffer: Buffer }[];
}

/**
 * Everything one ad contributes to its sheet: its text frames and picture
 * frames, positioned in points on the sheet (not the ad's own trim size —
 * `originXIn`/`originYIn` is where impose.ts placed this ad on the physical
 * page).
 *
 * The geometry mirrors AdCanvas almost line for line — same layout box, same
 * `placePhoto()` call — just carried through in inches/points instead of a
 * CSS percentage inside a scaled <div>. The one thing duplicated outright
 * rather than imported is the type-fitting call sequence (`fitHeading`,
 * `fitBodyText`, `effectiveGlyph`, `glueLimit`): those have to run in the
 * exact same unit family AdCanvas uses (CSS px at 96 DPI) to land on the same
 * font size, so this recomputes them in that unit and only converts to
 * points at the very end, rather than re-deriving the fit math in inches.
 */
async function buildAdItems(ad: AdView, originXIn: number, originYIn: number): Promise<AdItems> {
  const spec = AD_SIZES[ad.size];
  const W = spec.widthIn * CSS_DPI;
  const H = spec.heightIn * CSS_DPI;
  const widthIn = spec.widthIn;
  const heightIn = spec.heightIn;

  const layout = getLayout(ad.layoutId, ad.size);
  const bg = getBackground(ad.backgroundId, ad.size);
  const type = TYPE_BASE[ad.size];
  const headingFont = resolveFont(ad.headingFont, bg.fonts.heading);
  const bodyFont = resolveFont(ad.bodyFont, bg.fonts.body);

  const nameSource = ad.playerName || 'Player Name';
  const messageSource = ad.message || 'Your message will appear here.';
  const attributionSource = ad.attribution || 'Love, Mom and Dad';
  const namePlain = stripMarkup(nameSource);
  const messagePlain = stripMarkup(messageSource);
  const attributionPlain = stripMarkup(attributionSource);

  const nameFit = fitHeading(
    namePlain,
    (layout.playerName.w / 100) * W,
    (layout.playerName.h / 100) * H * (layout.rule ? 0.76 : 1),
    type.name * (layout.nameScale ?? 1) * headingFont.scale,
    { avgGlyph: headingFont.headingGlyph, maxRatio: layout.nameMaxScale ?? 1 }
  );
  const textScale = ad.textScale ?? 1;
  const messageFit = fitBodyText(
    messagePlain,
    (layout.message.w / 100) * W,
    (layout.message.h / 100) * H,
    type.message * (layout.messageScale ?? 1) * bodyFont.scale,
    { avgGlyph: effectiveGlyph(bodyFont, messageSource), lineHeight: bodyFont.lineHeight, scale: textScale }
  );
  const attributionFit = fitBodyText(
    attributionPlain,
    (layout.attribution.w / 100) * W,
    (layout.attribution.h / 100) * H,
    type.attribution * (layout.attributionScale ?? 1) * bodyFont.scale,
    {
      avgGlyph: effectiveGlyph(bodyFont, attributionSource),
      lineHeight: bodyFont.lineHeight,
      minRatio: 0.6,
      maxRatio: 1.1,
      scale: textScale,
    }
  );

  const messageGlue = glueLimit((layout.message.w / 100) * W, messageFit.fontSize, bodyFont);
  const attributionGlue = glueLimit((layout.attribution.w / 100) * W, attributionFit.fontSize, bodyFont);

  // CSS px (96 DPI) -> points (72 DPI).
  const PX_TO_PT = 72 / 96;
  function boxToPt(box: Box): { x: number; y: number; w: number; h: number } {
    return {
      x: (originXIn + (box.x / 100) * widthIn) * 72,
      y: (originYIn + (box.y / 100) * heightIn) * 72,
      w: ((box.w / 100) * widthIn) * 72,
      h: ((box.h / 100) * heightIn) * 72,
    };
  }

  const texts: TextFrameSpec[] = [
    {
      ...boxToPt(layout.playerName),
      align: layout.align,
      vAlign: 'center',
      fontFamily: desktopFamily(headingFont),
      pointSize: nameFit.fontSize * PX_TO_PT,
      leading: nameFit.fontSize * nameFit.lineHeight * PX_TO_PT,
      colorHex: bg.colors.heading,
      paragraphs: splitParagraphs(nameSource),
    },
    {
      ...boxToPt(layout.message),
      align: layout.align,
      vAlign: 'center',
      fontFamily: desktopFamily(bodyFont),
      pointSize: messageFit.fontSize * PX_TO_PT,
      leading: messageFit.fontSize * messageFit.lineHeight * PX_TO_PT,
      colorHex: bg.colors.text,
      paragraphs: splitParagraphs(preventOrphans(messageSource, messageGlue)),
    },
    {
      ...boxToPt(layout.attribution),
      align: layout.align,
      vAlign: 'top',
      fontFamily: desktopFamily(bodyFont),
      pointSize: attributionFit.fontSize * PX_TO_PT,
      leading: attributionFit.fontSize * attributionFit.lineHeight * PX_TO_PT,
      colorHex: bg.colors.accent,
      paragraphs: splitParagraphs(preventOrphans(attributionSource, attributionGlue)),
    },
  ];

  const images: ImageFrameSpec[] = [];
  const links: { name: string; buffer: Buffer }[] = [];
  const bySlot = new Map(ad.photos.map((p) => [p.slot, p]));

  for (let i = 0; i < layout.photos.length; i++) {
    const slot = layout.photos[i];
    const photo = bySlot.get(i);
    if (!photo) continue;
    const row = getFileRow(photo.fileId);
    if (!row) continue; // deleted from under a submitted ad — nothing to place

    const slotXIn = originXIn + (slot.x / 100) * widthIn;
    const slotYIn = originYIn + (slot.y / 100) * heightIn;
    const slotWIn = (slot.w / 100) * widthIn;
    const slotHIn = (slot.h / 100) * heightIn;

    const place = placePhoto(slotWIn, slotHIn, photo.width, photo.height, photo.focalX, photo.focalY, photo.zoom ?? 1);
    const { buffer, pxW, pxH } = await resamplePhoto(filePath(row), place.drawW, place.drawH);
    const linkName = `ad${ad.id}-slot${i}.jpg`;
    links.push({ name: linkName, buffer });

    images.push({
      x: slotXIn * 72,
      y: slotYIn * 72,
      w: slotWIn * 72,
      h: slotHIn * 72,
      shape: slot.shape === 'circle' ? 'circle' : 'rect',
      linkUri: `Links/${linkName}`,
      pxW,
      pxH,
      imgX: (slotXIn + place.left) * 72,
      imgY: (slotYIn + place.top) * 72,
      imgW: place.drawW * 72,
      imgH: place.drawH * 72,
      stroke: slot.bleed
        ? undefined
        : { colorHex: bg.colors.photoFrame, weightPt: Math.max(2, W * 0.005) * PX_TO_PT },
    });
  }

  return { images, texts, links };
}

/** One physical sheet — every ad on it, laid over its flattened background. */
async function buildSheetPage(sheet: Sheet, backgroundPng: Buffer, sheetIndex: number): Promise<{
  page: PageSpec;
  links: { name: string; buffer: Buffer }[];
}> {
  const bgLinkName = `bg-page${sheetIndex + 1}.jpg`;
  const bgBuffer = await sharp(backgroundPng).jpeg({ quality: 88 }).toBuffer();
  const bgMeta = await sharp(bgBuffer).metadata();

  const images: ImageFrameSpec[] = [];
  const texts: TextFrameSpec[] = [];
  const links: { name: string; buffer: Buffer }[] = [{ name: bgLinkName, buffer: bgBuffer }];

  for (const placement of sheet) {
    const originXIn = (placement.x / 100) * SHEET_TRIM_IN.widthIn;
    const originYIn = (placement.y / 100) * SHEET_TRIM_IN.heightIn;
    const items = await buildAdItems(placement.ad, originXIn, originYIn);
    images.push(...items.images);
    texts.push(...items.texts);
    links.push(...items.links);
  }

  return {
    page: {
      background: {
        linkUri: `Links/${bgLinkName}`,
        pxW: bgMeta.width ?? 1,
        pxH: bgMeta.height ?? 1,
        x: -BLEED_IN * 72,
        y: -BLEED_IN * 72,
        w: (SHEET_TRIM_IN.widthIn + 2 * BLEED_IN) * 72,
        h: (SHEET_TRIM_IN.heightIn + 2 * BLEED_IN) * 72,
      },
      images,
      texts,
    },
    links,
  };
}

/**
 * Renders the whole book as an IDML package, zipped up alongside every photo
 * and background image it links to.
 *
 * IDML links to external files by path rather than embedding them in the
 * package — that is how InDesign expects a linked picture frame to work, and
 * it is what lets a photo stay swappable/re-croppable after import instead of
 * becoming a flattened picture. So the deliverable here is not a bare .idml:
 * it is a .zip containing `weir-high-soccer-program.idml` and a sibling
 * `Links/` folder of every image it places. **Unzip it fully, then open the
 * .idml from inside that same folder** — InDesign resolves the relative link
 * paths (and, failing that, auto-searches a `Links/` folder next to the
 * document) against wherever the .idml file itself is sitting, not against
 * this zip.
 */
export async function renderProgramIdml(
  sessionCookie: string,
  opts?: {
    paidOnly?: boolean;
    /**
     * Caps the export to the first N sheets and drops the front/back-matter
     * placeholder pages, for a fast round-trip while debugging whether
     * InDesign accepts the file at all — a whole book costs minutes per
     * attempt; one real sheet costs seconds and still exercises the exact
     * same render, geometry, and zip-assembly code the full export does.
     */
    maxSheets?: number;
    /**
     * Called after each sheet's background render and again after each
     * sheet's page build, so `current` climbs from 0 to `total` twice as
     * fast as sheets themselves complete — the two phases run one after the
     * other (see below), not interleaved, but progress is still meant to
     * read as one steadily climbing number rather than resetting partway
     * through. Never awaited; a slow or throwing callback must not affect
     * the export itself.
     */
    onProgress?: (current: number, total: number, label: string) => void;
  }
): Promise<Buffer> {
  const paidOnly = !!opts?.paidOnly;
  const allSheets = imposeSheets(listProgramAds(paidOnly));
  const sheets = opts?.maxSheets ? allSheets.slice(0, opts.maxSheets) : allSheets;
  const placeholders = paidOnly || opts?.maxSheets ? null : PROGRAM_PLACEHOLDERS;

  // Both phases count toward one combined total, so the reported progress
  // is monotonic across both instead of restarting at the halfway point.
  const totalUnits = sheets.length * 2;
  let doneUnits = 0;
  const reportProgress = (label: string) => {
    doneUnits += 1;
    opts?.onProgress?.(doneUnits, totalUnits, label);
  };

  const backgroundPngs = await mapWithConcurrency(sheets.length, BACKGROUND_CONCURRENCY, (i) =>
    renderProgramPageBackgroundPng(i, sessionCookie, { paidOnly })
      .then((buf) => {
        reportProgress(`Rendered background ${i + 1} of ${sheets.length}`);
        return buf;
      })
      .catch((err) => {
        // Sheet index alone is useless to report back — nobody counts sheets
        // by hand. Naming the ads on it turns "render timed out" into
        // something a bug report (or a retry after trimming that ad's
        // photos) can act on.
        const names = sheets[i].map((p) => p.ad.playerName || `ad #${p.ad.id}`).join(', ');
        const reason = err instanceof Error ? err.message : String(err);
        throw new Error(`Sheet ${i + 1} of ${sheets.length} (${names}): ${reason}`);
      })
  );

  const sheetResults = await mapWithConcurrency(sheets.length, SHEET_CONCURRENCY, (i) =>
    buildSheetPage(sheets[i], backgroundPngs[i], i)
      .then((result) => {
        reportProgress(`Built page ${i + 1} of ${sheets.length}`);
        return result;
      })
      .catch((err) => {
        const names = sheets[i].map((p) => p.ad.playerName || `ad #${p.ad.id}`).join(', ');
        const reason = err instanceof Error ? err.message : String(err);
        throw new Error(`Sheet ${i + 1} of ${sheets.length} (${names}): ${reason}`);
      })
  );

  const pages: PageSpec[] = [];
  const links: { name: string; buffer: Buffer }[] = [];

  for (const label of placeholders?.before ?? []) {
    pages.push({ images: [], texts: [], placeholderLabel: label });
  }
  for (const result of sheetResults) {
    pages.push(result.page);
    links.push(...result.links);
  }
  for (const label of placeholders?.after ?? []) {
    pages.push({ images: [], texts: [], placeholderLabel: label });
  }

  opts?.onProgress?.(totalUnits, totalUnits, 'Assembling the package…');

  const idmlBuffer = await buildIdml(pages, {
    trimWIn: SHEET_TRIM_IN.widthIn,
    trimHIn: SHEET_TRIM_IN.heightIn,
    bleedIn: BLEED_IN,
  });

  const zip = new JSZip();
  zip.file('weir-high-soccer-program.idml', idmlBuffer);
  for (const link of links) zip.file(`Links/${link.name}`, link.buffer);
  zip.file(
    'README.txt',
    'Unzip this folder completely, then open weir-high-soccer-program.idml from\n' +
      'inside it — the photos and page backgrounds are linked files in the Links/\n' +
      'folder next to it, not embedded in the .idml itself. If InDesign reports any\n' +
      'as missing, use Links panel > Relink and point it at this Links/ folder.\n'
  );

  return zip.generateAsync({ type: 'nodebuffer' });
}
