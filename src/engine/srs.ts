// Spaced repetition: one FSRS card per (item, rung), and the L1 -> L3 exercise ladder: L1
// highlighted -> name (multiple choice), L2 name -> tap with borders, L3 name -> tap with no borders.
// Two counted passes in a row climb a rung (two Easy picks at L1 go straight to L3), and two
// counted misses in a row drop one; an answer counts only at least ANSWER_GAP_MS after the last.
// Progress is plain JSON-serialisable data; every function returns new data and never mutates.

import {
  createEmptyCard,
  fsrs,
  generatorParameters,
  Rating,
  State,
  type Card,
  type Grade,
} from 'ts-fsrs';
import {
  ANSWER_GAP_MS,
  LADDER_CLIMB_PASSES,
  LADDER_DROP_MISSES,
  MASTERY_DISTINCT_DAYS,
  PLACEMENT_SEED_STABILITY_DAYS,
} from './config';
import { isPass } from './grading';

export type Rung = 1 | 2 | 3;

/** A ts-fsrs `Card` with its dates as epoch milliseconds, so it survives JSON. */
export interface StoredCard {
  due: number;
  stability: number;
  difficulty: number;
  scheduled_days: number;
  learning_steps: number;
  reps: number;
  lapses: number;
  state: State;
  last_review?: number;
}

/** The run of counted answers at the item's current rung since it last moved. */
export interface LadderCount {
  /** Epoch ms of the last counted answer. */
  at: number;
  /** Counted passes in a row at the current rung; 0 at L3. */
  passes: number;
  /** Counted Easy answers in a row at the current rung (at most `passes`). */
  easy: number;
  /** Counted misses in a row at the current rung; 0 at L1. */
  misses: number;
}

export interface ItemProgress {
  itemId: string;
  /** The rung the item is asked at next. */
  rung: Rung;
  /** The highest rung ever reached. */
  highestRung: Rung;
  /** One card per rung the item has reached. */
  cards: Partial<Record<Rung, StoredCard>>;
  /** Sorted, distinct local days (`YYYY-MM-DD`) on which the item passed L3. */
  l3PassDays: string[];
  /** True from a drop from L3 until the item climbs back to L3 (the climb sets `l3Relearn`). */
  inL3Lapse: boolean;
  /** True from a climb back to L3 out of a lapse until the next pass at L3; absent otherwise. */
  l3Relearn?: boolean;
  /**
   * Epoch ms of the item's first answer as a new item (an answer while `!isIntroduced`), else null.
   * A placement seed is null until then, and a `passed` seed (already introduced) stays null forever.
   * A caller computes `introducedToday` as the number of progress records whose `introducedAt` falls
   * on today's local day.
   */
  introducedAt: number | null;
  /**
   * Epoch ms of the latest flag for study while the item was not introduced (CUR-27); absent
   * otherwise. Kept, and ignored, once the item is introduced.
   */
  flaggedAt?: number;
  /** The run at the current rung; absent until the first counted answer, which reads as an empty run. */
  ladder?: LadderCount;
}

/** Every item's progress by item id. */
export type ProgressMap = Readonly<Record<string, ItemProgress>>;

/**
 * How a placement test left an item: `passed` (answered correctly), `close` (a close miss),
 * `failed` (tested and missed far off), `likelyKnown` (untested, very likely known: an L3 review
 * to confirm), `untestedAtOrBelow` (untested, probably known) or `aboveEstimate` (untested, likely
 * not known). `close` and `untestedAtOrBelow` skip ahead to L2.
 */
export type PlacementOutcome =
  'passed' | 'close' | 'failed' | 'likelyKnown' | 'aboveEstimate' | 'untestedAtOrBelow';

export const MS_PER_DAY = 86_400_000;

// Fuzz is off so scheduling is deterministic and nothing calls Math.random.
const scheduler = fsrs(generatorParameters({ enable_fuzz: false }));

function toStored(card: Card): StoredCard {
  const { last_review, due, ...rest } = card;
  return {
    ...rest,
    due: due.getTime(),
    ...(last_review ? { last_review: last_review.getTime() } : {}),
  };
}

function fromStored(card: StoredCard): Card {
  const { last_review, due, ...rest } = card;
  return {
    ...rest,
    due: new Date(due),
    ...(last_review === undefined ? {} : { last_review: new Date(last_review) }),
  };
}

function newCard(now: Date): StoredCard {
  return toStored(createEmptyCard(now));
}

/**
 * The learner's local calendar date as `YYYY-MM-DD`.
 * `tzOffsetMinutes` is minutes EAST of UTC (NZ summer is +780): the negation of JS `getTimezoneOffset()`.
 */
export function localDayKey(now: Date, tzOffsetMinutes: number): string {
  return new Date(now.getTime() + tzOffsetMinutes * 60_000).toISOString().slice(0, 10);
}

export function createProgress(itemId: string, now: Date): ItemProgress {
  return {
    itemId,
    rung: 1,
    highestRung: 1,
    cards: { 1: newCard(now) },
    l3PassDays: [],
    inL3Lapse: false,
    introducedAt: null,
  };
}

export function applyAnswer(
  progress: ItemProgress,
  rung: Rung,
  rating: Grade,
  now: Date,
  dayKey: string,
): ItemProgress {
  if (rung > progress.highestRung) {
    throw new Error(`Rung ${rung} is above the highest rung reached (${progress.highestRung})`);
  }
  const card = progress.cards[rung];
  if (!card) throw new Error(`No card for rung ${rung}`);

  const cards = {
    ...progress.cards,
    [rung]: toStored(scheduler.next(fromStored(card), now, rating).card),
  };

  let l3PassDays = progress.l3PassDays;
  if (rung === 3 && progress.rung === 3 && isPass(rating) && !l3PassDays.includes(dayKey)) {
    l3PassDays = [...l3PassDays, dayKey].sort();
  }

  const introducedAt = isIntroduced(progress) ? progress.introducedAt : now.getTime();
  const answered = { ...progress, cards, l3PassDays, introducedAt };
  // `l3Relearn` is written only when true: an imported `false` is dropped, a pass at L3 clears it.
  if (answered.l3Relearn !== true || (rung === 3 && progress.rung === 3 && isPass(rating)))
    delete answered.l3Relearn;
  if (!isCounted(progress, rung, now)) return answered;

  let { rung: current, highestRung, inL3Lapse } = progress;
  let l3Relearn = answered.l3Relearn;
  const ladder = nextRun(progress.ladder, current, rating, now.getTime());
  if (ladder.passes >= LADDER_CLIMB_PASSES) {
    // Two Easy picks skip a rung: a country plainly known by name goes straight from L1 to L3.
    current = Math.min(3, current + (ladder.easy >= LADDER_CLIMB_PASSES ? 2 : 1)) as Rung;
    if (current === 3) {
      if (inL3Lapse) l3Relearn = true;
      inL3Lapse = false;
    }
  } else if (ladder.misses >= LADDER_DROP_MISSES) {
    if (current === 3) inL3Lapse = true;
    current = (current - 1) as Rung;
  } else {
    return { ...answered, ladder };
  }

  // The item moved: a new, empty run at the new rung, from now.
  if (current > highestRung) highestRung = current;
  const target = cards[current];
  // Stepping down to a rung with an old card: make it due now, keeping its FSRS state; `nextDue`
  // still holds the item ANSWER_GAP_MS after the drop.
  cards[current] = target
    ? current < rung
      ? { ...target, due: now.getTime() }
      : target
    : newCard(now);
  return {
    ...answered,
    rung: current,
    highestRung,
    inL3Lapse,
    ...(l3Relearn === undefined ? {} : { l3Relearn }),
    ladder: { at: now.getTime(), passes: 0, easy: 0, misses: 0 },
  };
}

/**
 * A name card's answer (GRD-30): schedules its one card (rung 1) with FSRS at `now` and sets
 * `introducedAt` as `applyAnswer` does. The ladder is never touched: the rungs, run, pass days,
 * lapse flags and `l3Relearn` stay as they were. Throws when there is no card for rung 1.
 */
export function applyNameAnswer(progress: ItemProgress, rating: Grade, now: Date): ItemProgress {
  const card = progress.cards[1];
  if (!card) throw new Error('No card for rung 1');
  return {
    ...progress,
    cards: { ...progress.cards, 1: toStored(scheduler.next(fromStored(card), now, rating).card) },
    introducedAt: isIntroduced(progress) ? progress.introducedAt : now.getTime(),
  };
}

/**
 * A flag for study on a not-yet-introduced item (CUR-27): a copy with `flaggedAt` set to `now`,
 * nothing else changed. Throws when the item is introduced: a flag then is `applyAnswer` with
 * Again at the item's rung (GRD-31).
 */
export function flagNew(progress: ItemProgress, now: Date): ItemProgress {
  if (isIntroduced(progress))
    throw new Error(`${progress.itemId} is introduced: flag it with an Again answer`);
  return { ...progress, flaggedAt: now.getTime() };
}

/** An answer counts on the ladder when it is at the item's rung, ANSWER_GAP_MS or more after its last counted answer. */
function isCounted(progress: ItemProgress, rung: Rung, now: Date): boolean {
  return (
    rung === progress.rung &&
    (!progress.ladder || now.getTime() - progress.ladder.at >= ANSWER_GAP_MS)
  );
}

/**
 * The run after a counted answer at `rung`. A pass is Good or Easy, and Hard too at L1 (a slow but
 * correct pick); Hard at L2 and L3 is a near-miss tap, which ends both runs. Nothing climbs from
 * L3, so a pass there only ends the misses; nothing drops from L1, so an Again there only ends the
 * passes.
 */
function nextRun(run: LadderCount | undefined, rung: Rung, rating: Grade, at: number): LadderCount {
  const { passes, easy, misses } = run ?? { passes: 0, easy: 0, misses: 0 };
  if (isPass(rating) || (rating === Rating.Hard && rung === 1)) {
    if (rung === 3) return { at, passes, easy, misses: 0 };
    return { at, passes: passes + 1, easy: rating === Rating.Easy ? easy + 1 : 0, misses: 0 };
  }
  if (rating === Rating.Again) {
    if (rung === 1) return { at, passes: 0, easy: 0, misses };
    return { at, passes: 0, easy: 0, misses: misses + 1 };
  }
  return { at, passes: 0, easy: 0, misses: 0 };
}

/**
 * True once some stored card has `reps > 0`: the item was answered, or placement seeded it at L3
 * (a passed or likely-known seed is built with one rep). A "not introduced" item (fresh, or a
 * placement seed that starts at L2 with no rep) is still new: the session caps how many arrive per
 * day and asks them at `dueRung`.
 */
export function isIntroduced(progress: ItemProgress): boolean {
  return Object.values(progress.cards).some((card) => card.reps > 0);
}

/**
 * Whether the item has been studied: answered in a study session. That is `introducedAt` set, or
 * a card past one rep. A passed or likely-known placement seed is built at L3 with one rep and
 * keeps `introducedAt` null (setting it would count the seed against the daily new-item cap), so
 * its first answer in a session shows only as a second rep. A placement seed alone is not studied.
 */
export function isStudied(progress: ItemProgress): boolean {
  return progress.introducedAt !== null || Object.values(progress.cards).some((c) => c.reps > 1);
}

/**
 * A placement review seed (`passed` or `likelyKnown`) never answered: introduced by its seed card
 * but not studied. It counts as mastered until its first answer (its confirmation review).
 */
export function isUnconfirmedSeed(progress: ItemProgress): boolean {
  return isIntroduced(progress) && !isStudied(progress);
}

/**
 * True once L3 has been passed on enough different days (a later lapse never undoes that), or
 * while the item is an unconfirmed placement seed: its first answer ends that, and leaves it
 * mastered only when the answer adds its second pass day.
 */
export function isMastered(progress: ItemProgress): boolean {
  return progress.l3PassDays.length >= MASTERY_DISTINCT_DAYS || isUnconfirmedSeed(progress);
}

/** True from a lapse at L3 until the item is passed at L3 again after climbing back (a mastered item keeps its mastery meanwhile). */
export function isRelearning(progress: ItemProgress): boolean {
  return progress.inL3Lapse || progress.l3Relearn === true;
}

/** Mastered as the learner sees it: mastered and not relearning. Unlocking reads `isMastered`, not this. */
export function isLearned(progress: ItemProgress): boolean {
  return isMastered(progress) && !isRelearning(progress);
}

/**
 * Progress saved before a `likelyKnown` seed credited its test day: an unconfirmed L3 seed (rung
 * and highest rung 3, an L3 card with a `last_review`) with no pass day gets the day of that
 * review, from `dayKeyOf`. Any other progress comes back as the same object.
 */
export function creditSeedTestDay(
  progress: ItemProgress,
  dayKeyOf: (epochMs: number) => string,
): ItemProgress {
  const lastReview = progress.cards[3]?.last_review;
  if (
    !isUnconfirmedSeed(progress) ||
    progress.rung !== 3 ||
    progress.highestRung !== 3 ||
    lastReview === undefined ||
    progress.l3PassDays.length > 0
  ) {
    return progress;
  }
  return { ...progress, l3PassDays: [dayKeyOf(lastReview)] };
}

/** The rung the item should be asked at next: always the current rung (L2 during an L3 lapse). */
export function dueRung(progress: ItemProgress): Rung {
  return progress.rung;
}

/**
 * When the item is next due, in epoch ms: the current rung's card, held back until ANSWER_GAP_MS
 * after its last answer at that rung (the card's `last_review`, counted or not) and after the last
 * counted answer (`ladder.at`).
 */
export function nextDue(progress: ItemProgress): number {
  const card = progress.cards[progress.rung];
  if (!card) throw new Error(`No card for rung ${progress.rung}`);
  let due = card.due;
  if (card.last_review !== undefined) due = Math.max(due, card.last_review + ANSWER_GAP_MS);
  if (progress.ladder) due = Math.max(due, progress.ladder.at + ANSWER_GAP_MS);
  return due;
}

/**
 * Progress for an item as a placement test leaves it. `dayKey` is the learner's local day (see
 * `localDayKey`): a `passed` or `likelyKnown` seed counts it as the first L3 pass day, so one
 * later L3 pass on a different day masters the item for good. Other outcomes ignore it. Such a
 * seed counts as mastered until it is first answered (`isMastered`).
 * It builds fresh progress, so use it only for items that have no progress yet: storing a seed
 * replaces the record. A caller re-running placement (testing out of a newly unlocked tier) must
 * skip items that already have progress.
 *
 * A `likelyKnown` seed is an L3 review card like a `passed` one, due at `due` (default: in
 * PLACEMENT_SEED_STABILITY_DAYS days), with its stability the days until then.
 */
export function seedFromPlacement(
  itemId: string,
  outcome: PlacementOutcome,
  now: Date,
  dayKey: string,
  due?: Date,
): ItemProgress {
  const base = createProgress(itemId, now);
  const review = (dueMs: number): StoredCard => {
    const days = Math.max(
      PLACEMENT_SEED_STABILITY_DAYS,
      Math.round((dueMs - now.getTime()) / MS_PER_DAY),
    );
    // ts-fsrs's initial difficulty for a first Good.
    const initial = scheduler.next(createEmptyCard(now), now, Rating.Good).card;
    return {
      due: now.getTime() + days * MS_PER_DAY,
      stability: days,
      difficulty: initial.difficulty,
      scheduled_days: days,
      learning_steps: 0,
      reps: 1,
      lapses: 0,
      state: State.Review,
      last_review: now.getTime(),
    };
  };
  const defaultDue = now.getTime() + PLACEMENT_SEED_STABILITY_DAYS * MS_PER_DAY;
  switch (outcome) {
    case 'aboveEstimate':
    case 'failed':
      return base;
    case 'close':
    case 'untestedAtOrBelow':
      return { ...base, rung: 2, highestRung: 2, cards: { 2: newCard(now) } };
    case 'passed':
      return {
        ...base,
        rung: 3,
        highestRung: 3,
        cards: { 3: review(defaultDue) },
        l3PassDays: [dayKey],
      };
    case 'likelyKnown':
      return {
        ...base,
        rung: 3,
        highestRung: 3,
        cards: { 3: review(due?.getTime() ?? defaultDue) },
        l3PassDays: [dayKey],
      };
  }
}
