import { AppError } from './errors/app-error';

/**
 * Optimistic locking (spec §12): jobs, quotes, invoices and projects carry a
 * version that goes up with every edit. An editor sends the version it loaded;
 * if the record changed since, the edit is refused rather than silently
 * overwriting the other person's changes.
 */
export function staleEdit() {
  return new AppError(
    'CONFLICT',
    'Someone else changed this while you were editing. Reload to see their changes, then try again.',
    [{ field: 'version', issue: 'stale' }],
  );
}

/** Throws when the editor's version is not the current one. No version given: no check. */
export function assertVersion(expected: number | undefined, current: number) {
  if (expected !== undefined && expected !== current) throw staleEdit();
}

/** For updateMany({ where: { id, version } }): zero rows means another edit got in first. */
export function assertOneUpdated(count: number) {
  if (count !== 1) throw staleEdit();
}
