import { prisma, withTenant } from '@workproof/db';
import { toE164 } from '../../adapters/http';
import { geocode, type MapPoint } from '../../adapters/maps/google';
import { sendSms } from '../../adapters/messaging/sms';
import { sendWhatsApp } from '../../adapters/messaging/whatsapp';
import { logger } from '../../common/logger';
import {
  describeFailure,
  markWorking,
  reportFailure,
  secretsFor,
  smsSettings,
  whatsAppSettings,
} from './integrations.service';

/**
 * What the rest of WorkProof asks of the connected services. Each one is a
 * no-op when the company has not connected the service, and none of them ever
 * throws: a failing provider is shown on the Integrations page and the admins
 * are told, but the job, invoice or approval carries on (email still goes).
 */

export type TextChannel = 'SMS' | 'WHATSAPP';

/**
 * Sends a short message to a customer who prefers SMS or WhatsApp, through the
 * company's own connection. Returns the channel used, or null if none.
 */
export async function textCustomer(
  tenantId: string,
  customerId: string,
  text: string,
): Promise<TextChannel | null> {
  try {
    const [tenant, customer] = await Promise.all([
      prisma.tenant.findUnique({ where: { id: tenantId }, select: { countryCode: true } }),
      withTenant(tenantId, (tx) =>
        tx.customer.findUnique({
          where: { id: customerId },
          select: {
            phone: true,
            preferredChannel: true,
            anonymizedAt: true,
            contacts: { where: { isPrimary: true }, select: { phone: true }, take: 1 },
          },
        }),
      ),
    ]);
    if (!tenant || !customer || customer.anonymizedAt) return null;
    const channel = customer.preferredChannel;
    if (channel !== 'SMS' && channel !== 'WHATSAPP') return null;
    const to = toE164(customer.phone ?? customer.contacts[0]?.phone, tenant.countryCode);
    if (!to) return null;
    const provider = channel === 'SMS' ? 'sms' : 'whatsapp';
    const conn = await secretsFor(tenantId, provider);
    if (!conn) return null;
    try {
      if (provider === 'sms') await sendSms(smsSettings(conn), to, text);
      else await sendWhatsApp(whatsAppSettings(conn), to, text);
    } catch (err) {
      await reportFailure(tenantId, provider, describeFailure(err));
      return null;
    }
    await markWorking(tenantId, provider);
    return channel;
  } catch (err) {
    logger.warn({ err, tenantId }, 'customer text not sent');
    return null;
  }
}

/** A map point for an address when Maps is connected; otherwise (or on failure) null. */
export async function locate(tenantId: string, address: string): Promise<MapPoint | null> {
  try {
    const conn = await secretsFor(tenantId, 'maps');
    if (!conn?.secrets.apiKey) return null;
    const tenant = await prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { countryCode: true },
    });
    try {
      const point = await geocode(conn.secrets.apiKey, address, tenant?.countryCode);
      await markWorking(tenantId, 'maps');
      return point;
    } catch (err) {
      await reportFailure(tenantId, 'maps', describeFailure(err));
      return null;
    }
  } catch (err) {
    logger.warn({ err, tenantId }, 'address lookup failed');
    return null;
  }
}
