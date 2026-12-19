// The session in progress, kept in this tab's sessionStorage so a reload resumes the session where it
// was (its queue and counter) instead of building a new one. Per tab and short-lived: progress
// itself lives in IndexedDB; this only remembers the run's place. Storage can be missing or throw
// (private windows, blocked site data): every access is guarded, and a failure means a fresh run.

import type { SessionQuestion } from '../engine/session';
import type { SessionRun } from '../engine/sessionRun';
import { isMastered, type ProgressMap } from '../engine/srs';

const KEY = 'geography-trainer:session-run';

/** What a reload resumes: the run, and what the session has mastered (the summary's unlock lines and Test out links). */
export interface SavedSession {
  run: SessionRun;
  /** Ids of the items that passed from not mastered to mastered in the session, in answer order. */
  mastered: readonly string[];
  /** Those of `mastered` whose unlock line links to a test-out, as judged when each was mastered. */
  testable: readonly string[];
}

interface SavedRun extends SavedSession {
  dayKey: string;
}

const isIdList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((id) => typeof id === 'string');

const isCount = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n >= 0;

function isQuestion(q: unknown): q is SessionQuestion {
  if (typeof q !== 'object' || q === null) return false;
  const { itemId, rung } = q as Record<string, unknown>;
  return typeof itemId === 'string' && (rung === 1 || rung === 2 || rung === 3);
}

function isRun(r: unknown): r is SessionRun {
  if (typeof r !== 'object' || r === null) return false;
  const run = r as Record<string, unknown>;
  const asks = run['asks'];
  return (
    Array.isArray(run['queue']) &&
    run['queue'].every(isQuestion) &&
    ['answered', 'graded', 'correct', 'itemTotal'].every((k) => isCount(run[k])) &&
    typeof asks === 'object' &&
    asks !== null &&
    Object.values(asks).every(isCount)
  );
}

/**
 * The session saved as `text` for `dayKey`, or null: for another day, malformed, with nothing left
 * to ask and nothing answered, or with a question the progress can no longer answer (an item
 * `isKnown` rejects, or a rung with no card: progress was reset or imported since). An item with no
 * progress row can only be asked at L1. An empty queue (the day's last summary) is
 * dropped too when an id in `run.asks` has no progress: progress was reset or imported since, or an
 * answer was never recorded. Otherwise an empty queue after answers is returned. A `mastered` id
 * whose progress is missing or not mastered (its answer was not saved before the reload) is left out
 * of `mastered` and `testable`, and the rest is returned. A missing `mastered` or `testable` reads as empty.
 */
export function parseSavedRun(
  text: string | null,
  dayKey: string,
  progress: ProgressMap,
  isKnown: (itemId: string) => boolean,
): SavedSession | null {
  if (text === null) return null;
  let saved: unknown;
  try {
    saved = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof saved !== 'object' || saved === null) return null;
  const { dayKey: savedDay, run, mastered = [], testable = [] } = saved as Partial<SavedRun>;
  if (savedDay !== dayKey || !isRun(run)) return null;
  if (run.queue.length === 0 && run.answered === 0) return null;
  if (!isIdList(mastered) || !isIdList(testable)) return null;
  if (!mastered.every(isKnown) || !testable.every((id) => mastered.includes(id))) return null;
  if (run.queue.length === 0 && !Object.keys(run.asks).every((id) => progress[id] !== undefined))
    return null;
  const answerable = run.queue.every(({ itemId, rung }) => {
    if (!isKnown(itemId)) return false;
    const p = progress[itemId];
    return p ? p.cards[rung] !== undefined && rung <= p.highestRung : rung === 1;
  });
  if (!answerable) return null;
  const backed = (id: string) => progress[id] !== undefined && isMastered(progress[id]);
  return { run, mastered: mastered.filter(backed), testable: testable.filter(backed) };
}

/** The saved run for today, if it can still be resumed (see `parseSavedRun`). */
export function loadSessionRun(
  dayKey: string,
  progress: ProgressMap,
  isKnown: (itemId: string) => boolean,
): SavedSession | null {
  try {
    return parseSavedRun(sessionStorage.getItem(KEY), dayKey, progress, isKnown);
  } catch {
    return null;
  }
}

export function saveSessionRun(
  dayKey: string,
  run: SessionRun,
  mastered: readonly string[],
  testable: readonly string[],
): void {
  try {
    sessionStorage.setItem(
      KEY,
      JSON.stringify({ dayKey, run, mastered, testable } satisfies SavedRun),
    );
  } catch {
    // A run that cannot be saved just starts afresh after a reload.
  }
}

export function clearSessionRun(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nothing saved, or nothing to clear.
  }
}

/** Clears the kept run when its saved queue is empty (a summary), so the Session page builds a fresh session (PLC-C10). A run with questions left is kept. */
export function clearFinishedSessionRun(): void {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as {
      run?: { queue?: unknown };
    } | null;
    const queue = saved?.run?.queue;
    if (Array.isArray(queue) && queue.length === 0) clearSessionRun();
  } catch {
    // Nothing saved, or not readable: the Session page ignores it.
  }
}
