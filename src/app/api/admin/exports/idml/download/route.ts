import fs from 'node:fs/promises';
import { requireAdmin } from '@/lib/auth';
import { exportResultPath } from '@/lib/exportJobs';
import { fail, handler } from '@/lib/http';

export const runtime = 'nodejs';

export const GET = handler(async () => {
  await requireAdmin();

  const filePath = exportResultPath('idml');
  if (!filePath) return fail('No finished IDML export to download.', 404);

  const buf = await fs.readFile(filePath).catch(() => null);
  // The job row can outlive the file it points at (the exports/ folder
  // cleared by hand, say) — report that plainly rather than serving a
  // Content-Length for a body that never arrives.
  if (!buf) return fail('The export file is missing on disk. Start a new export.', 404);

  return new Response(new Uint8Array(buf), {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="weir-high-soccer-program-idml.zip"',
      'Cache-Control': 'no-store',
    },
  });
});
