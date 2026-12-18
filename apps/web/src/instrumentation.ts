import { reportError } from './lib/error-reporting';

/**
 * Server-side rendering and route handler errors (spec §20). Next.js calls this
 * for every error it catches on the server. Only the route pattern is sent
 * (e.g. /approve/[token]), never the real path with its link key.
 */
export function onRequestError(
  err: unknown,
  request: { method: string },
  context: { routePath: string; routeType: string },
) {
  reportError(err, {
    tags: { area: context.routeType, route: context.routePath },
    request: { method: request.method, url: context.routePath },
  });
}
