import { cookies } from 'next/headers';
import { requireAdmin } from '@/lib/auth';
import { listProgramAds } from '@/lib/ads';
import { imposeSheets } from '@/lib/impose';
import { renderProgramPdf } from '@/lib/render';
import { fail, handler } from '@/lib/http';

export const runtime = 'nodejs';
// Rendered sheet by sheet now (see lib/render.ts), so this is mostly headroom
// for a big book rather than the thing standing between it and a timeout.
export const maxDuration = 600;

export const GET = handler(async (req: Request) => {
  await requireAdmin();
  const session = (await cookies()).get('whs_session')?.value;
  if (!session) return fail('Session missing.', 401);

  const paidOnly = new URL(req.url).searchParams.get('paidOnly') === '1';
  const pageCount = imposeSheets(listProgramAds(paidOnly)).length;
  const pdf = await renderProgramPdf(session, { paidOnly, pageCount });

  return new Response(new Uint8Array(pdf), {
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="weir-high-soccer-program${paidOnly ? '-paid' : ''}.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
});
