import net from 'node:net';
import type { Readable } from 'node:stream';
import { env } from '../../config/env';
import { logger } from '../../common/logger';

/**
 * Virus scanning for uploads (spec §19 "malware scanning where supported"),
 * behind an adapter so the scanner can be swapped. This one speaks ClamAV's
 * clamd INSTREAM protocol over TCP. With no CLAMAV_HOST set, files are not
 * scanned and say so; a scan that fails is recorded as FAILED, never as clean.
 */
export type ScanResult =
  | { status: 'CLEAN' }
  | { status: 'INFECTED'; signature: string }
  | { status: 'FAILED' }
  | { status: 'NOT_SCANNED' };

export interface VirusScanner {
  readonly enabled: boolean;
  scan(stream: Readable): Promise<ScanResult>;
}

const CHUNK = 64 * 1024;
const TIMEOUT_MS = 30_000;

function clamd(host: string, port: number): VirusScanner {
  return {
    enabled: true,
    scan(stream) {
      return new Promise<ScanResult>((resolve) => {
        let reply = '';
        let settled = false;
        const done = (r: ScanResult) => {
          if (settled) return;
          settled = true;
          socket.destroy();
          resolve(r);
        };
        const socket = net.connect({ host, port });
        socket.setTimeout(TIMEOUT_MS, () => done({ status: 'FAILED' }));
        socket.on('error', (err) => {
          logger.warn({ err: err.message }, 'virus scan failed');
          done({ status: 'FAILED' });
        });
        socket.on('data', (d) => (reply += d.toString('utf8')));
        socket.on('end', () => {
          // "stream: OK" or "stream: <signature> FOUND"
          const text = reply.replace(/\0/g, '').trim();
          if (/:\s*OK$/.test(text)) done({ status: 'CLEAN' });
          else if (/FOUND$/.test(text)) {
            done({
              status: 'INFECTED',
              signature: text.replace(/^.*?:\s*/, '').replace(/\s*FOUND$/, ''),
            });
          } else done({ status: 'FAILED' });
        });
        socket.on('connect', async () => {
          try {
            socket.write('zINSTREAM\0');
            for await (const chunk of stream) {
              const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
              for (let i = 0; i < buf.length; i += CHUNK) {
                const part = buf.subarray(i, i + CHUNK);
                const len = Buffer.alloc(4);
                len.writeUInt32BE(part.length);
                socket.write(len);
                socket.write(part);
              }
            }
            socket.end(Buffer.alloc(4)); // zero length: end of stream
          } catch {
            done({ status: 'FAILED' });
          }
        });
      });
    },
  };
}

const none: VirusScanner = {
  enabled: false,
  async scan() {
    return { status: 'NOT_SCANNED' };
  },
};

export const scanner: VirusScanner = env.CLAMAV_HOST
  ? clamd(env.CLAMAV_HOST, env.CLAMAV_PORT)
  : none;
