import { redirect } from 'next/navigation';
import { homeFor } from '@/lib/session';
import { requireSession } from '@/lib/require-session';

/** Where a general push alert leads: the person's own notifications page. */
export default async function GoToNotifications() {
  const me = await requireSession();
  redirect(homeFor(me) === '/staff' ? '/staff/notifications' : '/app/notifications');
}
