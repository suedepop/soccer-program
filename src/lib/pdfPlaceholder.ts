import type { PDFDocument } from 'pdf-lib';
import { StandardFonts, rgb } from 'pdf-lib';

/**
 * Draws one placeholder page — a plain 8.5x11 sheet stamped with a section
 * name — into `doc` for the Program PDF's non-ad pages (covers, rosters,
 * schedules...). See config.ts's PROGRAM_PLACEHOLDERS for the list and order.
 *
 * Pure pdf-lib, no Chrome involved: it runs both server-side, merged in with
 * the Puppeteer-rendered ad sheets in lib/render.ts, and client-side in
 * ProgramPdfExport.tsx, so a placeholder page never costs a browser render.
 */
export async function addPlaceholderPage(doc: PDFDocument, label: string): Promise<void> {
  const width = 8.5 * 72;
  const height = 11 * 72;
  const page = doc.addPage([width, height]);

  const titleFont = await doc.embedFont(StandardFonts.HelveticaBold);
  const kickerFont = await doc.embedFont(StandardFonts.Helvetica);

  // Inset dashed border, so a stray placeholder is obvious even flipping
  // through a printed stack, not just on screen.
  page.drawRectangle({
    x: 36,
    y: 36,
    width: width - 72,
    height: height - 72,
    borderColor: rgb(0.75, 0.75, 0.75),
    borderWidth: 1,
    borderDashArray: [6, 4],
  });

  const kicker = 'PLACEHOLDER — REPLACE BEFORE PRINTING';
  const kickerSize = 10;
  page.drawText(kicker, {
    x: (width - kickerFont.widthOfTextAtSize(kicker, kickerSize)) / 2,
    y: height / 2 + 36,
    size: kickerSize,
    font: kickerFont,
    color: rgb(0.55, 0.53, 0.51),
  });

  const titleSize = 28;
  page.drawText(label, {
    x: (width - titleFont.widthOfTextAtSize(label, titleSize)) / 2,
    y: height / 2 - titleSize / 2,
    size: titleSize,
    font: titleFont,
    color: rgb(0.08, 0.07, 0.06),
  });
}
