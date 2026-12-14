import { describe, expect, it } from 'vitest';
import { isPushServiceUrl } from './provider';

describe('push addresses (no server-side request forgery)', () => {
  it('accepts the browser push services', () => {
    for (const u of [
      'https://fcm.googleapis.com/fcm/send/abc',
      'https://updates.push.services.mozilla.com/wpush/v2/abc',
      'https://web.push.apple.com/QGx',
      'https://wns2-par02p.notify.windows.com/w/?token=abc',
    ]) {
      expect(isPushServiceUrl(u), u).toBe(true);
    }
  });

  it('refuses internal and look-alike addresses', () => {
    for (const u of [
      'https://169.254.169.254/latest/meta-data',
      'https://localhost/push',
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://fcm.googleapis.com:8443/x',
      'https://fcm.googleapis.com.evil.example/x',
      'https://evilfcm.googleapis.com.attacker.net/x',
      'https://user:pw@fcm.googleapis.com/x',
      'not a url',
    ]) {
      expect(isPushServiceUrl(u), u).toBe(false);
    }
  });
});
