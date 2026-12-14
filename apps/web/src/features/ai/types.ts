export interface AiSettings {
  connected: boolean;
  service: 'openai' | 'anthropic' | null;
  model: string | null;
  features: string[];
  catalogue: { key: string; needsModel: boolean }[];
}

/** Features that will work right now: switched on, and with a model when they need one. */
export function usableAi(s: AiSettings | null): Set<string> {
  if (!s) return new Set();
  return new Set(
    s.features.filter((f) => {
      const c = s.catalogue.find((x) => x.key === f);
      return c && (!c.needsModel || s.connected);
    }),
  );
}
