import { PDFDocument } from 'pdf-lib';
import { requireAdmin } from '@/lib/auth';
import { addPlaceholderPage } from '@/lib/pdfPlaceholder';
import { PROGRAM_PLACEHOLDERS } from '@/lib/config';
import { fail, handler } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 30;

type Ctx = { params: Promise<{ kind: string; n: string }> };

/**
 * One non-ad section of the book — a cover, a roster page, whatever's in
 * PROGRAM_PLACEHOLDERS — as its own single-page PDF. No Chrome involved (see
 * lib/pdfPlaceholder.ts), so unlike the ad-sheet PDFs this has nothing in it
 * that can hang; it exists so the admin/pdfs list can offer every page of the
 * book, not just the ad sheets, for individual download.
 */
export const GET = handler(async (req: Request, ctx: Ctx) => {
  await requireAdmin();
  const { kind, n } = await ctx.params;
  if (kind !== 'before' && kind !== 'after') return fail('Bad placeholder section.');

  const list = PROGRAM_PLACEHOLDERS[kind];
  const index = Number(n);
  if (!Number.isInteger(index) || index < 0 || index >= list.length) {
    return fail('Bad page number.');
  }
  const label = list[index];

  const doc = await PDFDocument.create();
  await addPlaceholderPage(doc, label, new URL(req.url).origin);
  const bytes = await doc.save({ useObjectStreams: false });

  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  return new Response(new Uint8Array(bytes), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="program-${slug}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
});
