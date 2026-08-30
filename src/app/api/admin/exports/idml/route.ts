import { cookies } from 'next/headers';
import { requireAdmin } from '@/lib/auth';
import { ExportJobConflictError, getExportJob, startIdmlExportJob } from '@/lib/exportJobs';
import { fail, handler, ok } from '@/lib/http';

export const runtime = 'nodejs';

/** Current status of the (single, most-recent) IDML export job, or null if none has ever run. */
export const GET = handler(async () => {
  await requireAdmin();
  return ok({ job: getExportJob('idml') });
});

/**
 * Starts an IDML export in the background and returns immediately — see
 * lib/exportJobs.ts. The route itself only lives long enough to record the
 * job as running; IdmlExportPanel.tsx polls GET for its progress.
 */
export const POST = handler(async (req: Request) => {
  const user = await requireAdmin();
  const session = (await cookies()).get('whs_session')?.value;
  if (!session) return fail('Session missing.', 401);

  const params = new URL(req.url).searchParams;
  const paidOnly = params.get('paidOnly') === '1';
  const maxSheetsParam = params.get('maxSheets');
  const maxSheets = maxSheetsParam ? Math.max(1, Number(maxSheetsParam) || 1) : undefined;

  try {
    startIdmlExportJob({ userId: user.id, sessionCookie: session, paidOnly, maxSheets });
  } catch (err) {
    if (err instanceof ExportJobConflictError) return fail(err.message, 409);
    throw err;
  }

  return ok({ job: getExportJob('idml') });
});
