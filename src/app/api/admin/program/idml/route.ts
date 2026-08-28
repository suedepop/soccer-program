import { cookies } from 'next/headers';
import { requireAdmin } from '@/lib/auth';
import { renderProgramIdml } from '@/lib/idml';
import { fail, handler } from '@/lib/http';

export const runtime = 'nodejs';
// One Puppeteer render per sheet (for its flattened background) plus a sharp
// resample per photo, same shape of work as the whole-book PDF export next to
// it — see the maxDuration note there.
export const maxDuration = 600;

export const GET = handler(async (req: Request) => {
  await requireAdmin();
  const session = (await cookies()).get('whs_session')?.value;
  if (!session) return fail('Session missing.', 401);

  const paidOnly = new URL(req.url).searchParams.get('paidOnly') === '1';
  const zip = await renderProgramIdml(session, { paidOnly });

  return new Response(new Uint8Array(zip), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="weir-high-soccer-program${paidOnly ? '-paid' : ''}-idml.zip"`,
      'Cache-Control': 'no-store',
    },
  });
});
