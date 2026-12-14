import 'server-only';
import { serverGet } from '@/lib/server-api';
import { usableAi, type AiSettings } from './types';

/** The AI features this company can use now (spec §16), for server pages. */
export async function aiFeatures() {
  return usableAi(await serverGet<AiSettings>('/ai/settings'));
}
