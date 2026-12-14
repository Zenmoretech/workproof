import { providerFetch, ProviderError, readJson } from '../http';

/** Google Geocoding (spec F14 "Maps"): a site address to a map point. */

export interface MapPoint {
  latitude: number;
  longitude: number;
}

/** The best match for an address, or null when Google finds nothing. */
export async function geocode(
  apiKey: string,
  address: string,
  region?: string,
): Promise<MapPoint | null> {
  const q = new URLSearchParams({ address, key: apiKey });
  if (region) q.set('region', region.toLowerCase());
  const res = await providerFetch(`https://maps.googleapis.com/maps/api/geocode/json?${q}`, {
    method: 'GET',
  });
  const out = await readJson<{
    status: string;
    error_message?: string;
    results?: { geometry: { location: { lat: number; lng: number } } }[];
  }>(res, (b) => (b as { error_message?: string } | null)?.error_message);
  if (out.status === 'ZERO_RESULTS') return null;
  if (out.status !== 'OK') {
    // REQUEST_DENIED: a wrong key or the Geocoding API is not enabled for it.
    throw new ProviderError(
      `Google Maps: ${out.status}${out.error_message ? ` (${out.error_message})` : ''}`,
      out.status === 'REQUEST_DENIED' ? 403 : undefined,
    );
  }
  const loc = out.results?.[0]?.geometry.location;
  if (!loc) return null;
  return { latitude: round(loc.lat), longitude: round(loc.lng) };
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;
