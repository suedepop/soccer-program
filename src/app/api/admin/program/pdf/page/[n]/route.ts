import { cookies } from 'next/headers';
import { requireAdmin } from '@/lib/auth';
import { renderProgramPagePdf } from '@/lib/render';
import { fail, handler } from '@/lib/http';

export const runtime = 'nodejs';
export const maxDuration = 120;

type Ctx = { params: Promise<{ n: string }> };

/**
 * One sheet of the assembled book, as a single-page PDF. What the admin
 * screen fetches page by page to build the full download with a progress bar
 * — see components/ProgramPdfExport.tsx — and also what lib/render.ts's
 * whole-book PDF is assembled from server-side.
 */
export const GET = handler(async (req: Request, ctx: Ctx) => {
  await requireAdmin();
  const { n } = await ctx.params;
  const index = Number(n);
  if (!Number.isInteger(index) || index < 0) return fail('Bad page number.');

  const session = (await cookies()).get('whs_session')?.value;
  if (!session) return fail('Session missing.', 401);

  const paidOnly = new URL(req.url).searchParams.get('paidOnly') === '1';
  const pdf = await renderProgramPagePdf(index, session, { paidOnly });

  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="program-page-${String(index + 1).padStart(3, '0')}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
});
