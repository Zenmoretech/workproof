import 'server-only';
import { redirect } from 'next/navigation';
import { getMe, homeFor, type Me } from './session';

/**
 * For signed-in layouts: returns the session, or sends the visitor to sign in
 * when the cookie is missing, expired or revoked.
 */
export async function requireSession(): Promise<
  Me & { activeTenant: NonNullable<Me['activeTenant']> }
> {
  const me = await getMe();
  // Customers have no company workspace: their place is the portal.
  if (me && !me.activeTenant && me.portal) redirect('/portal');
  if (!me?.activeTenant) redirect('/login');
  return me as Me & { activeTenant: NonNullable<Me['activeTenant']> };
}

/** For the customer portal: a signed-in customer, or a redirect to where the visitor belongs. */
export async function requirePortal(): Promise<Me & { portal: NonNullable<Me['portal']> }> {
  const me = await getMe();
  if (!me) redirect('/login');
  if (!me.portal) redirect(me.activeTenant ? homeFor(me) : '/login');
  return me as Me & { portal: NonNullable<Me['portal']> };
}
