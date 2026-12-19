// Builds the study queue: due reviews first, then new items, interleaved by exercise type.

import { ANSWER_GAP_MS, DAILY_NEW_CAP, SESSION_MAX_RUN } from './config';
import { compareIds } from './compare';
import {
  isNameItemId,
  itemKey,
  nameItemId,
  newItems,
  unlockedItems,
  type Curriculum,
} from './curriculum';
import type { Rng } from './rng';
import { dueRung, isIntroduced, nextDue, type ProgressMap, type Rung } from './srs';

/** What a question asks: its rung, or `name` for a name card. */
type ExerciseType = Rung | 'name';

export interface SessionQuestion {
  itemId: string;
  rung: Rung;
}

export interface SessionInput {
  curriculum: Curriculum;
  progress: ProgressMap;
  now: Date;
  /**
   * New items already introduced today: the number of progress records whose `introducedAt` falls on
   * today's local day. The new-item slots are `dailyCap - introducedToday`.
   */
  introducedToday: number;
  /** Defaults to DAILY_NEW_CAP. Caps new items only, never due reviews. */
  dailyCap?: number | undefined;
  /**
   * maptap `type` values to keep; undefined means every type. Places of other types are left out,
   * and so are regions with no place of a kept type (their due reviews pause too, until the filter
   * changes). Countries are always kept.
   */
  placeTypes?: ReadonlySet<string> | undefined;
  /** Accepted for future use; the queue is currently fully deterministic. */
  rng?: Rng | undefined;
}

/**
 * Due reviews first (`dueQuestions`). Then new items (`newItems`: no
 * progress, or progress never answered, such as a placement seed) in `newItems`' order (flagged items first), at most
 * `dailyCap - introducedToday`; each is asked at `dueRung` when it has progress (a seed at L2) and
 * at L1 otherwise. No item appears twice. The result is then interleaved so no `SESSION_MAX_RUN + 1`
 * questions in a row are of one type (a rung, or a name card) whenever some ordering avoids that; otherwise its longest run is
 * the smallest any ordering can reach. Known trade-off: when the due
 * reviews alone cannot avoid a long same-type run, new items are pulled forward to break it, so they
 * can precede overdue reviews.
 */
export function buildSession(input: SessionInput): SessionQuestion[] {
  const { curriculum, progress, introducedToday, placeTypes } = input;
  const dailyCap = input.dailyCap ?? DAILY_NEW_CAP;

  const taken = new Set<string>();
  const due = keepFirstOfPartners(curriculum, dueQuestions(input), taken);

  const slots = Math.max(0, dailyCap - introducedToday);
  const nowMs = input.now.getTime();
  const candidates = newItems(curriculum, progress, { placeTypes })
    .filter((item) => !partnerRecent(curriculum, progress, item.id, nowMs))
    .map((item): SessionQuestion => {
      const p = progress[item.id];
      return { itemId: item.id, rung: p ? dueRung(p) : 1 };
    });
  // A partner of a due question is dropped before the new items are cut to the free slots, so it
  // does not use one up.
  const fresh = keepFirstOfPartners(curriculum, candidates, taken).slice(0, slots);

  return interleave([...due, ...fresh]);
}

/** The item a name card is asked apart from: a name card's country, a country's name card; else undefined. */
function partnerOf(curriculum: Curriculum, itemId: string): string | undefined {
  const item = curriculum.items.get(itemId);
  if (item?.tier === 'name') return item.countryId;
  if (item?.tier === 'country') {
    const nameId = nameItemId(itemKey(itemId));
    return curriculum.items.has(nameId) ? nameId : undefined;
  }
  return undefined;
}

/** Whether the item's partner was answered (any card) less than ANSWER_GAP_MS before `nowMs`. */
function partnerRecent(
  curriculum: Curriculum,
  progress: ProgressMap,
  itemId: string,
  nowMs: number,
): boolean {
  const partner = partnerOf(curriculum, itemId);
  const cards = partner === undefined ? undefined : progress[partner]?.cards;
  return Object.values(cards ?? {}).some(
    (c) => c.last_review !== undefined && nowMs - c.last_review < ANSWER_GAP_MS,
  );
}

/** The questions in order, without any whose partner is already in `seen` (which collects each one kept). */
export function keepFirstOfPartners(
  curriculum: Curriculum,
  questions: SessionQuestion[],
  seen: Set<string>,
): SessionQuestion[] {
  return questions.filter(({ itemId }) => {
    const partner = partnerOf(curriculum, itemId);
    if (partner !== undefined && seen.has(partner)) return false;
    seen.add(itemId);
    return true;
  });
}

/**
 * The due reviews `buildSession` puts first: unlocked items that have been answered
 * (`isIntroduced`) and are due at or before `now`, at `dueRung`, most overdue first, ties by item id. An item whose partner (a country's name card, a name card's country) was
 * answered within ANSWER_GAP_MS is left out.
 */
export function dueQuestions(
  input: Pick<SessionInput, 'curriculum' | 'progress' | 'now' | 'placeTypes'>,
): SessionQuestion[] {
  const { curriculum, progress, now, placeTypes } = input;
  const nowMs = now.getTime();
  return unlockedItems(curriculum, progress, { placeTypes })
    .flatMap((item) => {
      const p = progress[item.id];
      const due =
        p &&
        isIntroduced(p) &&
        nextDue(p) <= nowMs &&
        !partnerRecent(curriculum, progress, item.id, nowMs);
      return due ? [{ p, at: nextDue(p) }] : [];
    })
    .sort((a, b) => a.at - b.at || compareIds(a.p.itemId, b.p.itemId))
    .map(({ p }): SessionQuestion => ({ itemId: p.itemId, rung: dueRung(p) }));
}

/**
 * Keeps priority order as the preference. Each pick is the highest-priority remaining question
 * that (a) does not extend the current run past the target run and (b) leaves a remainder that
 * can still be arranged without a longer run. The target is SESSION_MAX_RUN, or the smallest
 * longest run any order can reach when that is larger (so minority rungs are spread, not spent
 * early). Failing that, the highest-priority one satisfying (a); failing that, the
 * highest-priority one (an unavoidable run).
 */
function interleave(priority: SessionQuestion[]): SessionQuestion[] {
  const typeOf = (q: SessionQuestion): ExerciseType => (isNameItemId(q.itemId) ? 'name' : q.rung);
  const remaining = [...priority];
  const counts = new Map<ExerciseType, number>();
  for (const q of remaining) counts.set(typeOf(q), (counts.get(typeOf(q)) ?? 0) + 1);
  if (remaining.length === 0) return [];

  // The target longest run: SESSION_MAX_RUN when some order achieves it, else the smallest run any
  // order can achieve (the biggest rung split by the other questions into at most n - cMax + 1 runs).
  const cMax = Math.max(...counts.values());
  const maxRun = Math.max(SESSION_MAX_RUN, Math.ceil(cMax / (remaining.length - cMax + 1)));

  // Can `n` questions with per-rung `counts` follow a tail of `runLength` questions at `tail`?
  // Rung r needs a separator between runs of maxRun, and may use up the tail's run first.
  const feasible = (n: number, tail: ExerciseType, runLength: number): boolean => {
    for (const [r, c] of counts) {
      if (c > maxRun * (n - c + 1) - (r === tail ? runLength : 0)) return false;
    }
    return true;
  };

  const out: SessionQuestion[] = [];
  let runType: ExerciseType | undefined;
  let runLength = 0;
  while (remaining.length > 0) {
    let withinRun = -1;
    let pick = -1;
    for (let i = 0; i < remaining.length && pick < 0; i++) {
      const q = remaining[i]!;
      const length = typeOf(q) === runType ? runLength + 1 : 1;
      if (length > maxRun) continue;
      if (withinRun < 0) withinRun = i;
      counts.set(typeOf(q), counts.get(typeOf(q))! - 1);
      if (feasible(remaining.length - 1, typeOf(q), length)) pick = i;
      counts.set(typeOf(q), counts.get(typeOf(q))! + 1);
    }
    if (pick < 0) pick = withinRun >= 0 ? withinRun : 0;

    const [q] = remaining.splice(pick, 1);
    counts.set(typeOf(q!), counts.get(typeOf(q!))! - 1);
    runLength = typeOf(q!) === runType ? runLength + 1 : 1;
    runType = typeOf(q!);
    out.push(q!);
  }
  return out;
}
