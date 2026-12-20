/**
 * Result messages for forms that call Server Actions (audit task M6).
 *
 * Every action result carries the server time it was produced (`at`). A
 * component with more than one form (the game page's Add / Remove toggle)
 * then shows the result of the action that was submitted LAST, instead of
 * guessing from which button happens to be on screen. The initial state has
 * no `at`, so nothing is shown before the first submit.
 */

export type ActionResult = {
  ok: boolean;
  message?: string;
  /** When the server produced this result (ms since 1970). Absent before the first submit. */
  at?: number;
};

/** A result with a message and the current time. Used by every Server Action return. */
export function actionResult(ok: boolean, message: string): ActionResult {
  return { ok, message, at: Date.now() };
}

/** The most recent of several action results, or null if no action has run yet. */
export function latestResult<T extends ActionResult>(...results: T[]): T | null {
  let latest: T | null = null;
  for (const result of results) {
    if (result.at === undefined) continue;
    if (latest === null || result.at >= (latest.at ?? 0)) latest = result;
  }
  return latest;
}
