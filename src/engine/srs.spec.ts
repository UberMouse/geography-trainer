import { describe, expect, it } from 'vitest';
import { Rating, State, type Grade } from 'ts-fsrs';
import { MASTERY_DISTINCT_DAYS, PLACEMENT_SEED_STABILITY_DAYS } from './config';
import {
  applyAnswer,
  createProgress,
  creditSeedTestDay,
  dueRung,
  isIntroduced,
  isMastered,
  isStudied,
  isUnconfirmedSeed,
  localDayKey,
  nextDue,
  seedFromPlacement,
  type ItemProgress,
  type Rung,
} from './srs';

const T0 = new Date('2026-03-01T00:00:00Z');
const DAY = 86_400_000;
const DK = '2026-03-01';
const at = (days: number) => new Date(T0.getTime() + days * DAY);

function answer(p: ItemProgress, rung: Rung, rating: Grade, d = 0) {
  return applyAnswer(p, rung, rating, at(d), localDayKey(at(d), 0));
}

/** Climb a fresh item to rung 3 with Good answers on day 0. */
function atRung3(): ItemProgress {
  let p = createProgress('x', T0);
  for (const r of [1, 2] as const) p = answer(p, r, Rating.Good);
  return p;
}

describe('[GRD-16] localDayKey', () => {
  it('uses minutes east of UTC', () => {
    const now = new Date('2026-12-31T20:00:00Z');
    expect(localDayKey(now, 0)).toBe('2026-12-31');
    expect(localDayKey(now, 780)).toBe('2027-01-01');
    expect(localDayKey(now, -300)).toBe('2026-12-31');
  });
});

describe('[GRD-08] createProgress', () => {
  it('starts at rung 1 with a new card due now', () => {
    const p = createProgress('a', T0);
    expect(p).toMatchObject({
      itemId: 'a',
      rung: 1,
      highestRung: 1,
      l3PassDays: [],
      inL3Lapse: false,
      introducedAt: null,
    });
    expect(p.cards[1]).toMatchObject({ state: State.New, due: T0.getTime() });
    expect(isMastered(p)).toBe(false);
  });
});

describe('FSRS scheduling', () => {
  it('[GRD-20] schedules Good later than Again on a new card', () => {
    const p = createProgress('a', T0);
    const good = answer(p, 1, Rating.Good).cards[1];
    const again = answer(p, 1, Rating.Again).cards[1];
    expect(good?.due).toBeGreaterThan(again?.due ?? Infinity);
  });

  it('[GRD-20] increments lapses on Again for a review card', () => {
    const p = seedFromPlacement('a', 'passed', T0, DK);
    const lapsed = answer(p, 3, Rating.Again, 3);
    expect(lapsed.cards[3]?.lapses).toBe(1);
    expect(lapsed.cards[3]?.state).toBe(State.Relearning);
  });

  it('[GRD-21] does not mutate its input', () => {
    const p = createProgress('a', T0);
    const frozen = JSON.stringify(p);
    answer(p, 1, Rating.Good);
    expect(JSON.stringify(p)).toBe(frozen);
  });
});

describe('ladder', () => {
  it('[GRD-09] moves up on Good and Easy, up to rung 3', () => {
    let p = createProgress('a', T0);
    p = answer(p, 1, Rating.Good);
    expect(p).toMatchObject({ rung: 2, highestRung: 2 });
    p = answer(p, 2, Rating.Easy);
    expect(p).toMatchObject({ rung: 3, highestRung: 3 });
    p = answer(p, 3, Rating.Good);
    expect(p).toMatchObject({ rung: 3, highestRung: 3 });
  });

  it('[GRD-09, GRD-11] skips a rung on Easy: L1 Easy goes straight to L3 with a new L3 card and no L2 card', () => {
    const p = answer(createProgress('a', T0), 1, Rating.Easy, 2);
    expect(p).toMatchObject({ rung: 3, highestRung: 3, inL3Lapse: false });
    expect(p.cards[2]).toBeUndefined();
    expect(p.cards[3]).toMatchObject({ state: State.New, due: at(2).getTime() });
    expect(dueRung(p)).toBe(3);
  });

  it('[GRD-11] a skipped L2 is created fresh when an L3 lapse first needs it', () => {
    let p = answer(createProgress('a', T0), 1, Rating.Easy);
    p = answer(p, 3, Rating.Again, 1);
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true });
    expect(p.cards[2]).toMatchObject({ state: State.New, due: at(1).getTime() });
  });

  it('[GRD-09] climbs on Hard at L1, a slow but correct multiple-choice answer', () => {
    const p = answer(createProgress('a', T0), 1, Rating.Hard);
    expect(p).toMatchObject({ rung: 2, highestRung: 2 });
    expect(p.cards[1]?.reps).toBe(1);
  });

  it('[GRD-09] Hard at L2 and L3, a near-miss tap, stays put', () => {
    const l2 = answer(createProgress('a', T0), 1, Rating.Good);
    expect(answer(l2, 2, Rating.Hard)).toMatchObject({ rung: 2, highestRung: 2 });
    expect(answer(atRung3(), 3, Rating.Hard)).toMatchObject({ rung: 3, inL3Lapse: false, l3PassDays: [] });
  });

  it('[GRD-09] Again at L1 stays at L1', () => {
    expect(answer(createProgress('a', T0), 1, Rating.Again)).toMatchObject({ rung: 1, highestRung: 1 });
  });

  it('[GRD-09, GRD-10] Again at L2 drops to L1 with no lapse flag', () => {
    const p = answer(answer(createProgress('a', T0), 1, Rating.Good), 2, Rating.Again);
    expect(p).toMatchObject({ rung: 1, highestRung: 2, inL3Lapse: false });
  });

  it('[GRD-11] creates a rung card when first reached, due immediately', () => {
    const p = answer(createProgress('a', T0), 1, Rating.Good, 5);
    expect(p.cards[2]).toMatchObject({ state: State.New, due: at(5).getTime() });
  });

  it('[GRD-10, GRD-14] lapses at L3 to L2 and returns to L3 on the next L2 pass', () => {
    let p = answer(atRung3(), 3, Rating.Again, 10);
    expect(p).toMatchObject({ rung: 2, highestRung: 3, inL3Lapse: true });
    expect(dueRung(p)).toBe(2);
    expect(nextDue(p)).toBe(p.cards[2]?.due);
    p = answer(p, 2, Rating.Good, 11);
    expect(p).toMatchObject({ rung: 3, inL3Lapse: false });
  });

  it('[GRD-10] keeps the lapse through Hard and Again at L2', () => {
    let p = answer(atRung3(), 3, Rating.Again, 10);
    p = answer(p, 2, Rating.Hard, 11);
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true });
    p = answer(p, 2, Rating.Again, 12);
    expect(p).toMatchObject({ rung: 1, highestRung: 3, inL3Lapse: true });
    p = answer(answer(p, 1, Rating.Good, 13), 2, Rating.Good, 14);
    expect(p).toMatchObject({ rung: 3, inL3Lapse: false });
  });

  it('[GRD-10] Hard at L1 during a lapse climbs back to L2, keeping the flag', () => {
    let p = answer(answer(atRung3(), 3, Rating.Again, 10), 2, Rating.Again, 11);
    p = answer(p, 1, Rating.Hard, 12);
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true });
  });

  it('[GRD-13] schedules a lower rung without moving the ladder', () => {
    const before = atRung3();
    const p = answer(before, 1, Rating.Good, 3);
    expect(p.rung).toBe(3);
    expect(p.cards[1]?.due).not.toBe(before.cards[1]?.due);
  });

  it('[GRD-09, GRD-15] Easy at L3 records a pass day and stays at 3', () => {
    expect(answer(atRung3(), 3, Rating.Easy)).toMatchObject({ rung: 3, l3PassDays: ['2026-03-01'] });
  });

  it('[GRD-10] Easy at L2 during a lapse returns to L3 and clears the flag', () => {
    const p = answer(answer(atRung3(), 3, Rating.Again, 10), 2, Rating.Easy, 11);
    expect(p).toMatchObject({ rung: 3, inL3Lapse: false });
  });

  it('[GRD-12] a lapse at L3 is due again at once at L2, keeping the old L2 card otherwise', () => {
    let p = answer(createProgress('a', T0), 1, Rating.Good);
    p = answer(p, 2, Rating.Easy);
    const oldL2 = p.cards[2];
    expect(oldL2?.due).toBeGreaterThan(at(1).getTime());
    p = applyAnswer(p, 3, Rating.Again, at(0.0007), '2026-03-01');
    expect(p.rung).toBe(2);
    expect(nextDue(p)).toBe(at(0.0007).getTime());
    expect(p.cards[2]).toEqual({ ...oldL2, due: at(0.0007).getTime() });
  });

  it('[GRD-12] every step down brings the lower rung due now (L2 to L1 during a lapse)', () => {
    let p = answer(createProgress('a', T0), 1, Rating.Easy);
    p = answer(p, 3, Rating.Again, 1);
    p = answer(p, 2, Rating.Good, 1);
    p = answer(p, 3, Rating.Again, 1);
    const oldL1 = p.cards[1];
    expect(oldL1?.due).toBeGreaterThan(at(2).getTime());
    p = answer(p, 2, Rating.Again, 2);
    expect(p).toMatchObject({ rung: 1, inL3Lapse: true });
    expect(nextDue(p)).toBe(at(2).getTime());
    expect(p.cards[1]).toEqual({ ...oldL1, due: at(2).getTime() });
  });

  it('[GRD-13] throws for a rung above the highest reached', () => {
    expect(() => answer(createProgress('a', T0), 3, Rating.Good)).toThrow();
  });
});

describe('[GRD-15] mastery', () => {
  it('needs L3 passes on two different days', () => {
    let p = atRung3();
    p = answer(p, 3, Rating.Good, 0);
    p = answer(p, 3, Rating.Easy, 0);
    expect(p.l3PassDays).toEqual(['2026-03-01']);
    expect(isMastered(p)).toBe(false);
    p = answer(p, 3, Rating.Good, 3);
    expect(p.l3PassDays).toEqual(['2026-03-01', '2026-03-04']);
    expect(isMastered(p)).toBe(true);
  });

  it('does not count Hard or Again at L3', () => {
    let p = atRung3();
    p = answer(p, 3, Rating.Hard, 1);
    p = answer(p, 3, Rating.Again, 2);
    expect(p.l3PassDays).toEqual([]);
  });

  it('does not count a pass at L2 or L1, even after L3 was reached', () => {
    let p = answer(atRung3(), 3, Rating.Again, 1);
    p = answer(p, 1, Rating.Good, 2);
    p = answer(p, 2, Rating.Good, 3);
    expect(p).toMatchObject({ rung: 3, l3PassDays: [] });
  });

  it('stays mastered through a later lapse', () => {
    let p = answer(answer(atRung3(), 3, Rating.Good, 1), 3, Rating.Good, 5);
    expect(isMastered(p)).toBe(true);
    p = answer(p, 3, Rating.Again, 20);
    expect(p.inL3Lapse).toBe(true);
    expect(isMastered(p)).toBe(true);
  });
});

describe('[GRD-21] serialisation', () => {
  it('round-trips through JSON and behaves identically', () => {
    const p = answer(atRung3(), 3, Rating.Good, 1);
    const copy = JSON.parse(JSON.stringify(p)) as ItemProgress;
    expect(copy).toEqual(p);
    expect(answer(copy, 3, Rating.Good, 4)).toEqual(answer(p, 3, Rating.Good, 4));
  });
});

describe('[GRD-17] introducedAt', () => {
  it('is null for a fresh item and every seed outcome', () => {
    expect(createProgress('a', T0).introducedAt).toBeNull();
    for (const o of ['passed', 'failed', 'aboveEstimate', 'untestedAtOrBelow'] as const) {
      expect(seedFromPlacement('a', o, T0, DK).introducedAt).toBeNull();
    }
  });

  it('is set by the first answer and unchanged by the second', () => {
    const first = answer(createProgress('a', T0), 1, Rating.Good, 1);
    expect(first.introducedAt).toBe(at(1).getTime());
    expect(answer(first, 2, Rating.Good, 2).introducedAt).toBe(at(1).getTime());
  });

  it('is set by the first answer to an untested seed', () => {
    const p = answer(seedFromPlacement('a', 'untestedAtOrBelow', T0, DK), 2, Rating.Good, 1);
    expect(p.introducedAt).toBe(at(1).getTime());
  });

  it('stays null when a passed seed is answered', () => {
    expect(answer(seedFromPlacement('a', 'passed', T0, DK), 3, Rating.Good, 1).introducedAt).toBeNull();
  });

  it('survives JSON as null', () => {
    const p = createProgress('a', T0);
    expect(JSON.parse(JSON.stringify(p))).toEqual(p);
  });
});

describe('[GRD-13] L3 pass during a lapse', () => {
  it('adds no further pass day and leaves the ladder alone', () => {
    const lapsed = answer(seedFromPlacement('a', 'passed', T0, DK), 3, Rating.Again, 1);
    expect(lapsed).toMatchObject({ rung: 2, inL3Lapse: true });
    const p = answer(lapsed, 3, Rating.Good, 2);
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true, l3PassDays: [DK] });
  });
});

describe('seedFromPlacement', () => {
  it('[GRD-19, GRD-C08] passed: rung 3, a single review card with seed stability, mastered until answered', () => {
    const p = seedFromPlacement('a', 'passed', T0, DK);
    expect(p).toMatchObject({ rung: 3, highestRung: 3, l3PassDays: [DK], inL3Lapse: false, introducedAt: null });
    expect(Object.keys(p.cards)).toEqual(['3']);
    expect(p.cards[3]).toMatchObject({
      state: State.Review,
      stability: PLACEMENT_SEED_STABILITY_DAYS,
      reps: 1,
      lapses: 0,
      last_review: T0.getTime(),
      due: T0.getTime() + PLACEMENT_SEED_STABILITY_DAYS * DAY,
    });
    expect(p.cards[3]?.difficulty).toBeGreaterThan(1);
    expect(isMastered(p)).toBe(true);
    expect(dueRung(p)).toBe(3);
    expect(nextDue(p)).toBe(T0.getTime() + PLACEMENT_SEED_STABILITY_DAYS * DAY);
  });

  it('[GRD-19] passed: the seed is the first L3 pass day; one Good on another day masters, the same day does not', () => {
    const p = seedFromPlacement('a', 'passed', T0, DK);
    expect(p.l3PassDays).toEqual([DK]);
    expect(isMastered(answer(p, 3, Rating.Good, 0))).toBe(false);
    expect(isMastered(answer(p, 3, Rating.Good, 3))).toBe(true);
  });

  it('[GRD-19] aboveEstimate: rung 1', () => {
    expect(seedFromPlacement('a', 'aboveEstimate', T0, DK)).toEqual(createProgress('a', T0));
  });

  it('[GRD-19] failed: rung 1 with a new card', () => {
    expect(seedFromPlacement('a', 'failed', T0, DK)).toEqual(createProgress('a', T0));
  });

  it('[GRD-17] only a passed seed counts as introduced', () => {
    expect(isIntroduced(seedFromPlacement('a', 'passed', T0, DK))).toBe(true);
    for (const o of ['failed', 'aboveEstimate', 'untestedAtOrBelow'] as const) {
      expect(isIntroduced(seedFromPlacement('a', o, T0, DK))).toBe(false);
    }
    expect(isIntroduced(createProgress('a', T0))).toBe(false);
    expect(isIntroduced(answer(createProgress('a', T0), 1, Rating.Again))).toBe(true);
  });

  it('[GRD-19] untestedAtOrBelow: rung 2 with one new card due now', () => {
    const p = seedFromPlacement('a', 'untestedAtOrBelow', T0, DK);
    expect(p).toMatchObject({ rung: 2, highestRung: 2, l3PassDays: [], inL3Lapse: false });
    expect(Object.keys(p.cards)).toEqual(['2']);
    expect(p.cards[2]).toMatchObject({ state: State.New, due: T0.getTime() });
    expect(nextDue(p)).toBe(T0.getTime());
  });

  it('[GRD-19] close: the same as untestedAtOrBelow, rung 2 with one new card due now', () => {
    expect(seedFromPlacement('a', 'close', T0, DK)).toEqual(seedFromPlacement('a', 'untestedAtOrBelow', T0, DK));
  });

  it('[GRD-19, GRD-C08] likelyKnown: an L3 review card due at the date given, with the test day as its pass day', () => {
    const p = seedFromPlacement('a', 'likelyKnown', T0, DK, at(5));
    expect(p).toMatchObject({ rung: 3, highestRung: 3, l3PassDays: [DK], inL3Lapse: false, introducedAt: null });
    expect(Object.keys(p.cards)).toEqual(['3']);
    expect(p.cards[3]).toMatchObject({
      state: State.Review,
      stability: 5,
      scheduled_days: 5,
      reps: 1,
      lapses: 0,
      learning_steps: 0,
      last_review: T0.getTime(),
      due: at(5).getTime(),
    });
    expect(p.cards[3]?.difficulty).toBe(seedFromPlacement('a', 'passed', T0, DK).cards[3]?.difficulty);
    expect(isMastered(p)).toBe(true);
  });

  it.each([
    [undefined, 2],
    [1, 2],
    [3.4, 3],
    [9, 9],
  ])('[GRD-19, GRD-C08] likelyKnown due in %s days: whole days, at least 2 (%i)', (dueDays, days) => {
    const p = seedFromPlacement('a', 'likelyKnown', T0, DK, dueDays === undefined ? undefined : at(dueDays));
    expect(p.cards[3]).toMatchObject({ stability: days, scheduled_days: days, due: at(days).getTime() });
  });

  it('[GRD-19] the due date is ignored for every other outcome', () => {
    for (const o of ['passed', 'close', 'failed', 'aboveEstimate', 'untestedAtOrBelow'] as const) {
      expect(seedFromPlacement('a', o, T0, DK, at(9))).toEqual(seedFromPlacement('a', o, T0, DK));
    }
  });

  it('[GRD-17] a likelyKnown seed is introduced, and its introduction time stays empty', () => {
    const p = seedFromPlacement('a', 'likelyKnown', T0, DK);
    expect(isIntroduced(p)).toBe(true);
    expect(isIntroduced(seedFromPlacement('a', 'close', T0, DK))).toBe(false);
    expect(answer(p, 3, Rating.Good, 3).introducedAt).toBeNull();
  });
});

describe('[GRD-09, GRD-C06] the ladder, every rung and rating', () => {
  const from = (rung: Rung): ItemProgress =>
    rung === 1 ? createProgress('x', T0) : rung === 2 ? answer(createProgress('x', T0), 1, Rating.Good) : atRung3();
  it.each([
    [1, Rating.Again, 1],
    [1, Rating.Hard, 2],
    [1, Rating.Good, 2],
    [1, Rating.Easy, 3],
    [2, Rating.Again, 1],
    [2, Rating.Hard, 2],
    [2, Rating.Good, 3],
    [2, Rating.Easy, 3],
    [3, Rating.Again, 2],
    [3, Rating.Hard, 3],
    [3, Rating.Good, 3],
    [3, Rating.Easy, 3],
  ] as const)('from L%i rated %i goes to L%i', (rung, rating, to) => {
    const before = from(rung);
    const after = answer(before, rung, rating, 1);
    expect(after.rung).toBe(to);
    expect(after.highestRung).toBe(Math.max(before.highestRung, to));
  });
});

describe('[GRD-C06] ladder constants', () => {
  it('masters on 2 distinct days; seeds review in at least 2 days', () => {
    expect({ MASTERY_DISTINCT_DAYS, PLACEMENT_SEED_STABILITY_DAYS }).toEqual({
      MASTERY_DISTINCT_DAYS: 2,
      PLACEMENT_SEED_STABILITY_DAYS: 2,
    });
  });
});

describe('[GRD-18] isStudied', () => {
  const seeds = ['passed', 'close', 'failed', 'likelyKnown', 'aboveEstimate', 'untestedAtOrBelow'] as const;
  it('is false for a fresh item and every seed before it is answered', () => {
    expect(isStudied(createProgress('a', T0))).toBe(false);
    for (const o of seeds) expect(isStudied(seedFromPlacement('a', o, T0, DK))).toBe(false);
  });
  it('is true after one answer, for a fresh item and for a review seed', () => {
    expect(isStudied(answer(createProgress('a', T0), 1, Rating.Again))).toBe(true);
    expect(isStudied(answer(seedFromPlacement('a', 'passed', T0, DK), 3, Rating.Good, 3))).toBe(true);
    expect(isStudied(answer(seedFromPlacement('a', 'likelyKnown', T0, DK), 3, Rating.Again, 3))).toBe(true);
  });
});

describe('[GRD-C07] the progress format', () => {
  it('is plain JSON data with exactly the documented fields', () => {
    let p = answer(createProgress('country:FR', T0), 1, Rating.Good);
    p = answer(answer(p, 2, Rating.Good), 3, Rating.Again, 1);
    expect(Object.keys(p).sort()).toEqual(
      ['cards', 'highestRung', 'inL3Lapse', 'introducedAt', 'itemId', 'l3PassDays', 'rung'].sort(),
    );
    const cardKeys = ['difficulty', 'due', 'lapses', 'learning_steps', 'reps', 'scheduled_days', 'stability', 'state'];
    expect(Object.keys(createProgress('a', T0).cards[1]!).sort()).toEqual(cardKeys);
    for (const card of Object.values(p.cards)) {
      expect(Object.keys(card).sort()).toEqual([...cardKeys, 'last_review'].sort());
      for (const v of Object.values(card)) expect(typeof v).toBe('number');
    }
    expect(JSON.parse(JSON.stringify(p))).toEqual(p);
  });
});

describe('[GRD-20, GRD-C09] the FSRS scheduler', () => {
  const MIN = 60_000;
  it.each([
    [Rating.Again, 1 * MIN, State.Learning],
    [Rating.Hard, 5.5 * MIN, State.Learning],
    [Rating.Good, 10 * MIN, State.Learning],
    [Rating.Easy, 8 * DAY, State.Review],
  ] as const)('a first answer rated %i on a new card is due after %i ms', (rating, after, state) => {
    const card = applyAnswer(createProgress('a', T0), 1, rating, T0, DK).cards[1];
    expect(card).toMatchObject({ due: T0.getTime() + after, state, reps: 1 });
  });
  it('gives identical results for identical inputs', () => {
    const p = answer(answer(atRung3(), 3, Rating.Good, 1), 3, Rating.Good, 9);
    expect(answer(p, 3, Rating.Good, 40)).toEqual(answer(p, 3, Rating.Good, 40));
  });
});

describe('placement review seeds', () => {
  const seedOf = (outcome: 'passed' | 'likelyKnown') =>
    seedFromPlacement('a', outcome, T0, DK, outcome === 'likelyKnown' ? at(4) : undefined);

  describe.each(['passed', 'likelyKnown'] as const)('a %s seed', (outcome) => {
    it('[GRD-15, GRD-C08] is mastered until it is answered, and unconfirmed until then', () => {
      const p = seedOf(outcome);
      expect(isUnconfirmedSeed(p)).toBe(true);
      expect(isMastered(p)).toBe(true);
      const answered = answer(p, 3, Rating.Good, 0);
      expect(isUnconfirmedSeed(answered)).toBe(false);
      expect(isMastered(answered)).toBe(false);
    });

    it.each([
      [Rating.Easy, true, 3, false],
      [Rating.Good, true, 3, false],
      [Rating.Hard, false, 3, false],
      [Rating.Again, false, 2, true],
    ] as const)(
      '[GRD-15] its first answer on a later day, rated %s, leaves mastered=%s at rung %s (lapse %s)',
      (rating, mastered, rung, lapse) => {
        const p = answer(seedOf(outcome), 3, rating, 5);
        expect(isMastered(p)).toBe(mastered);
        expect(p).toMatchObject({ rung, inL3Lapse: lapse });
        expect(p.l3PassDays).toHaveLength(mastered ? 2 : 1);
        if (mastered) {
          expect(p.l3PassDays).toEqual([DK, localDayKey(at(5), 0)]);
          // a later lapse never takes mastery back
          const lapsed = answer(p, 3, Rating.Again, 40);
          expect(lapsed).toMatchObject({ rung: 2, inL3Lapse: true });
          expect(isMastered(lapsed)).toBe(true);
        }
      },
    );

    it('[GRD-19] its confirmation falls on a later day than the test: an L3 pass then gives two pass days', () => {
      const p = seedOf(outcome);
      expect(nextDue(p)).toBeGreaterThanOrEqual(T0.getTime() + 2 * DAY);
      const confirmed = answer(p, 3, Rating.Good, Math.ceil((nextDue(p) - T0.getTime()) / DAY));
      expect(confirmed.l3PassDays).toHaveLength(2);
      expect(isMastered(confirmed)).toBe(true);
    });

    it('[GRD-19] a pass on the test day itself does not confirm it', () => {
      const p = answer(seedOf(outcome), 3, Rating.Good, 0);
      expect(p.l3PassDays).toEqual([DK]);
      expect(isMastered(p)).toBe(false);
    });
  });

  it('[GRD-19] a likelyKnown seed with no due date given is first due at least 2 days on', () => {
    expect(nextDue(seedFromPlacement('a', 'likelyKnown', T0, DK))).toBeGreaterThanOrEqual(T0.getTime() + 2 * DAY);
  });
});

describe('[GRD-C08] isUnconfirmedSeed', () => {
  it('is true for an unanswered passed or likelyKnown seed', () => {
    expect(isUnconfirmedSeed(seedFromPlacement('a', 'passed', T0, DK))).toBe(true);
    expect(isUnconfirmedSeed(seedFromPlacement('a', 'likelyKnown', T0, DK))).toBe(true);
  });

  it('is false for a fresh item, a close or untestedAtOrBelow seed, and a seed after one answer', () => {
    expect(isUnconfirmedSeed(createProgress('a', T0))).toBe(false);
    expect(isUnconfirmedSeed(seedFromPlacement('a', 'close', T0, DK))).toBe(false);
    expect(isUnconfirmedSeed(seedFromPlacement('a', 'untestedAtOrBelow', T0, DK))).toBe(false);
    for (const o of ['passed', 'likelyKnown'] as const) {
      expect(isUnconfirmedSeed(answer(seedFromPlacement('a', o, T0, DK), 3, Rating.Hard, 5))).toBe(false);
    }
  });
});

describe('[GRD-C08] creditSeedTestDay', () => {
  const dayKeyOf = (ms: number) => localDayKey(new Date(ms), 0);
  const unpaid = (): ItemProgress => ({ ...seedFromPlacement('a', 'likelyKnown', T0, DK), l3PassDays: [] });

  it('credits an unanswered seed with no pass day the day of its last review, on a copy', () => {
    const p = unpaid();
    const credited = creditSeedTestDay(p, dayKeyOf);
    expect(credited).not.toBe(p);
    expect(credited.l3PassDays).toEqual([DK]);
    expect(credited).toEqual({ ...p, l3PassDays: [DK] });
    expect(p.l3PassDays).toEqual([]);
  });

  it('returns the same object when there is nothing to credit', () => {
    const noLastReview = unpaid();
    const card = { ...noLastReview.cards[3]! };
    delete card.last_review;
    noLastReview.cards = { 3: card };
    const answeredSeed = answer(unpaid(), 3, Rating.Hard, 5);
    const cases: Record<string, ItemProgress> = {
      'an answered seed': answeredSeed,
      'a seed already holding a pass day': seedFromPlacement('a', 'passed', T0, DK),
      'a close seed': seedFromPlacement('a', 'close', T0, DK),
      'an untestedAtOrBelow seed': seedFromPlacement('a', 'untestedAtOrBelow', T0, DK),
      'a fresh item': createProgress('a', T0),
      'a seed whose L3 card has no last_review': noLastReview,
      'a seed not at rung 3': { ...unpaid(), rung: 2 },
      'a seed whose highestRung is not 3': { ...unpaid(), highestRung: 2 },
    };
    for (const [name, p] of Object.entries(cases)) {
      expect(creditSeedTestDay(p, dayKeyOf), name).toBe(p);
    }
  });
});
