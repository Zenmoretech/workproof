import { startAutomations } from './modules/automation/automation.engine';
import { startSweeps } from './modules/notifications/sweep';
import { startRetention } from './modules/retention/retention.service';

/**
 * Timed background work (spec §17, §20 "background worker service"). It runs
 * either inside the API (BACKGROUND_TASKS=on, the simple single-server set-up)
 * or in the separate worker process (src/worker.ts, BACKGROUND_TASKS=off on
 * every API server). Each task is safe if it ever runs in two places at once:
 * events are claimed before they are handled and notifications are de-duplicated.
 */
export function startBackgroundTasks() {
  return [
    // Overdue-job notifications, delivery retries, thumbnails, location clean-up (spec §17).
    startSweeps(),
    // Workflow automation rules: new events are picked up every few seconds.
    startAutomations(),
    // Retention (docs/legal/retention-schedule.md): deleted files, old rows, closed accounts.
    startRetention(),
  ];
}
