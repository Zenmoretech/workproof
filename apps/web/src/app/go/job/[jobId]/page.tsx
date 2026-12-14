import { notFound, redirect } from 'next/navigation';
import { homeFor } from '@/lib/session';
import { requireSession } from '@/lib/require-session';

/**
 * Where a push alert about a job leads (spec §17): the job in the staff app for
 * field staff, in the console for everyone else.
 */
export default async function GoToJob({ params }: { params: Promise<{ jobId: string }> }) {
  const me = await requireSession();
  const { jobId } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(jobId)) notFound();
  redirect(homeFor(me) === '/staff' ? `/staff/jobs/${jobId}` : `/app/jobs/${jobId}`);
}
