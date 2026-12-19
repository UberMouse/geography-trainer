import { describe, expect, it } from 'vitest';
import { Rating, State, type Grade } from 'ts-fsrs';
import {
  ANSWER_GAP_MS,
  LADDER_CLIMB_PASSES,
  LADDER_DROP_MISSES,
  MASTERY_DISTINCT_DAYS,
  PLACEMENT_SEED_STABILITY_DAYS,
} from './config';
import {
  applyAnswer,
  applyNameAnswer,
  createProgress,
  creditSeedTestDay,
  dueRung,
  flagNew,
  isIntroduced,
  isLearned,
  isMastered,
  isRelearning,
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
const HOUR = 3_600_000;
const DK = '2026-03-01';
const at = (days: number) => new Date(T0.getTime() + days * DAY);
/** 0.1 day is 2.4 hours: answers that far apart are all counted. */
const STEP = 0.1;

function answer(p: ItemProgress, rung: Rung, rating: Grade, d = 0) {
  return applyAnswer(p, rung, rating, at(d), localDayKey(at(d), 0));
}

/** Two counted answers at the item's rung, at day `d` and STEP later. */
function twice(p: ItemProgress, rating: Grade, d: number) {
  return answer(answer(p, p.rung, rating, d), p.rung, rating, d + STEP);
}

/** A fresh item climbed to rung 2 with two Goods, the last at day 0.1. */
function atRung2(): ItemProgress {
  return twice(createProgress('x', T0), Rating.Good, 0);
}

/** A fresh item climbed to rung 3 with Goods, the last at day 0.3 (still 2026-03-01). */
function atRung3(): ItemProgress {
  return twice(atRung2(), Rating.Good, 0.2);
}

describe('[GRD-C08, CUR-27] flagNew', () => {
  it('sets flaggedAt to now and changes nothing else', () => {
    const p = createProgress('place:x', T0);
    const flagged = flagNew(p, new Date(T0.getTime() + 5000));
    expect(flagged).toEqual({ ...p, flaggedAt: T0.getTime() + 5000 });
    expect(p.flaggedAt).toBeUndefined();
  });

  it('moves the flag to the latest time when flagged again', () => {
    const first = flagNew(createProgress('place:x', T0), T0);
    expect(flagNew(first, new Date(T0.getTime() + DAY)).flaggedAt).toBe(T0.getTime() + DAY);
  });

  it('flags a placement seed that was never answered', () => {
    const seed = seedFromPlacement('place:x', 'untestedAtOrBelow', T0, '2026-03-01');
    expect(isIntroduced(seed)).toBe(false);
    expect(flagNew(seed, T0).flaggedAt).toBe(T0.getTime());
  });

  it('throws for an introduced item', () => {
    const answered = applyAnswer(createProgress('place:x', T0), 1, Rating.Good, T0, '2026-03-01');
    expect(() => flagNew(answered, T0)).toThrow(Error);
  });
});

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
    expect(p.ladder).toBeUndefined();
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
  it('[GRD-09] two counted passes in a row climb a rung, up to rung 3', () => {
    let p = answer(createProgress('a', T0), 1, Rating.Good, 0);
    expect(p).toMatchObject({ rung: 1, highestRung: 1 });
    p = answer(p, 1, Rating.Good, 0.1);
    expect(p).toMatchObject({ rung: 2, highestRung: 2 });
    p = answer(p, 2, Rating.Good, 0.2);
    expect(p.rung).toBe(2);
    p = answer(p, 2, Rating.Easy, 0.3);
    expect(p).toMatchObject({ rung: 3, highestRung: 3 });
    p = twice(p, Rating.Good, 0.4);
    expect(p).toMatchObject({ rung: 3, highestRung: 3 });
  });

  it('[GRD-09] a move starts a new, empty run from the time of the answer', () => {
    const climbed = atRung2();
    expect(climbed.ladder).toEqual({ at: at(0.1).getTime(), passes: 0, easy: 0, misses: 0 });
    const dropped = twice(atRung3(), Rating.Again, 1);
    expect(dropped.rung).toBe(2);
    expect(dropped.ladder).toEqual({ at: at(1.1).getTime(), passes: 0, easy: 0, misses: 0 });
  });

  it('[GRD-09, GRD-11] two Easy picks at L1 go straight to L3 with a new L3 card and no L2 card', () => {
    const p = twice(createProgress('a', T0), Rating.Easy, 2);
    expect(p).toMatchObject({ rung: 3, highestRung: 3, inL3Lapse: false });
    expect(p.cards[2]).toBeUndefined();
    expect(p.cards[3]).toMatchObject({ state: State.New, due: at(2.1).getTime() });
    expect(dueRung(p)).toBe(3);
  });

  it('[GRD-11] a skipped L2 is created fresh when two counted misses first need it', () => {
    let p = twice(createProgress('a', T0), Rating.Easy, 0);
    p = answer(p, 3, Rating.Again, 1);
    expect(p.cards[2]).toBeUndefined();
    p = answer(p, 3, Rating.Again, 1.1);
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true });
    expect(p.cards[2]).toMatchObject({ state: State.New, due: at(1.1).getTime() });
  });

  it('[GRD-09] Hard at L1, a slow but correct multiple-choice answer, is a pass', () => {
    const p = answer(createProgress('a', T0), 1, Rating.Hard, 0);
    expect(p.ladder).toMatchObject({ passes: 1, misses: 0 });
    expect(answer(p, 1, Rating.Good, 0.1)).toMatchObject({ rung: 2, highestRung: 2 });
    expect(
      answer(answer(createProgress('a', T0), 1, Rating.Good, 0), 1, Rating.Hard, 0.1).rung,
    ).toBe(2);
  });

  it('[GRD-09] Hard at L2 and L3, a near-miss tap, stays put and ends both runs', () => {
    const passed = answer(atRung2(), 2, Rating.Good, 1);
    const hard = answer(passed, 2, Rating.Hard, 1.1);
    expect(hard).toMatchObject({ rung: 2, ladder: { passes: 0, easy: 0, misses: 0 } });
    expect(answer(hard, 2, Rating.Good, 1.2).rung).toBe(2);
    const missed = answer(atRung3(), 3, Rating.Again, 1);
    expect(answer(answer(missed, 3, Rating.Hard, 1.1), 3, Rating.Again, 1.2)).toMatchObject({
      rung: 3,
      inL3Lapse: false,
      l3PassDays: [],
    });
  });

  it('[GRD-09] Again at L1 stays at L1 and ends the run of passes', () => {
    const p = answer(answer(createProgress('a', T0), 1, Rating.Good, 0), 1, Rating.Again, 0.1);
    expect(p).toMatchObject({ rung: 1, highestRung: 1, ladder: { passes: 0, easy: 0, misses: 0 } });
    expect(answer(p, 1, Rating.Good, 0.2).rung).toBe(1);
  });

  it('[GRD-09, GRD-10] two counted misses at L2 drop to L1 with no lapse flag; the highest rung stays', () => {
    const once = answer(atRung2(), 2, Rating.Again, 1);
    expect(once.rung).toBe(2);
    const p = answer(once, 2, Rating.Again, 1.1);
    expect(p).toMatchObject({ rung: 1, highestRung: 2, inL3Lapse: false });
  });

  it('[GRD-11] creates a rung card when first reached, due at the time of the answer', () => {
    const p = twice(createProgress('a', T0), Rating.Good, 5);
    expect(p.cards[2]).toMatchObject({ state: State.New, due: at(5.1).getTime() });
  });

  it('[GRD-10, GRD-14] two misses at L3 drop to L2 in a lapse; two passes at L2 return to L3', () => {
    let p = twice(atRung3(), Rating.Again, 10);
    expect(p).toMatchObject({ rung: 2, highestRung: 3, inL3Lapse: true });
    expect(dueRung(p)).toBe(2);
    expect(nextDue(p)).toBe(at(10.1).getTime() + ANSWER_GAP_MS);
    p = answer(p, 2, Rating.Good, 11);
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true });
    p = answer(p, 2, Rating.Good, 11.1);
    expect(p).toMatchObject({ rung: 3, inL3Lapse: false });
  });

  it('[GRD-10] keeps the lapse through Hard and two Agains at L2, and clears it back at L3', () => {
    let p = twice(atRung3(), Rating.Again, 10);
    p = answer(p, 2, Rating.Hard, 11);
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true });
    p = twice(p, Rating.Again, 12);
    expect(p).toMatchObject({ rung: 1, highestRung: 3, inL3Lapse: true });
    p = twice(p, Rating.Good, 13);
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true });
    p = twice(p, Rating.Good, 14);
    expect(p).toMatchObject({ rung: 3, inL3Lapse: false });
  });

  it('[GRD-10] two Hards at L1 during a lapse climb back to L2, keeping the flag', () => {
    let p = twice(twice(atRung3(), Rating.Again, 10), Rating.Again, 11);
    p = twice(p, Rating.Hard, 12);
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true });
  });

  it('[GRD-13] schedules a lower rung without moving the ladder or its run', () => {
    const before = answer(atRung3(), 3, Rating.Again, 1);
    const p = answer(before, 1, Rating.Good, 3);
    expect(p.rung).toBe(3);
    expect(p.ladder).toEqual(before.ladder);
    expect(p.cards[1]?.due).not.toBe(before.cards[1]?.due);
  });

  it('[GRD-13, GRD-27] an answer off the rung is never counted and does not restart the 2 hours', () => {
    const l2 = atRung2();
    const offRung = applyAnswer(l2, 1, Rating.Good, new Date(l2.ladder!.at + 3 * HOUR), DK);
    expect(offRung.ladder).toEqual(l2.ladder);
    const p = applyAnswer(offRung, 2, Rating.Good, new Date(l2.ladder!.at + 3 * HOUR + 60_000), DK);
    expect(p.ladder).toEqual({
      at: l2.ladder!.at + 3 * HOUR + 60_000,
      passes: 1,
      easy: 0,
      misses: 0,
    });
  });

  it('[GRD-09, GRD-15] Easy at L3 records a pass day and stays at 3', () => {
    expect(answer(atRung3(), 3, Rating.Easy, 0.5)).toMatchObject({
      rung: 3,
      l3PassDays: ['2026-03-01'],
    });
  });

  it('[GRD-10] two Easys at L2 during a lapse return to L3 and clear the flag', () => {
    const p = twice(twice(atRung3(), Rating.Again, 10), Rating.Easy, 11);
    expect(p).toMatchObject({ rung: 3, inL3Lapse: false });
  });

  it('[GRD-12] a drop from L3 brings L2 due at once, keeping the old L2 card otherwise', () => {
    let p = atRung2();
    p = answer(p, 2, Rating.Good, 0.2);
    p = answer(p, 2, Rating.Easy, 0.3);
    expect(p.rung).toBe(3);
    const oldL2 = p.cards[2];
    expect(oldL2?.due).toBeGreaterThan(at(1.1).getTime());
    p = answer(p, 3, Rating.Again, 1);
    expect(p.cards[2]).toEqual(oldL2);
    p = answer(p, 3, Rating.Again, 1.1);
    expect(p.rung).toBe(2);
    expect(p.cards[2]).toEqual({ ...oldL2, due: at(1.1).getTime() });
    expect(nextDue(p)).toBe(at(1.1).getTime() + ANSWER_GAP_MS);
  });

  it('[GRD-12] every step down brings the lower rung due now (L2 to L1 during a lapse)', () => {
    let p = twice(createProgress('a', T0), Rating.Easy, 0);
    p = twice(p, Rating.Again, 1);
    p = twice(p, Rating.Good, 1.2);
    p = twice(p, Rating.Again, 1.4);
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true });
    const oldL1 = p.cards[1];
    expect(oldL1?.due).toBeGreaterThan(at(2.1).getTime());
    p = twice(p, Rating.Again, 2);
    expect(p).toMatchObject({ rung: 1, inL3Lapse: true });
    expect(p.cards[1]).toEqual({ ...oldL1, due: at(2.1).getTime() });
    expect(nextDue(p)).toBe(at(2.1).getTime() + ANSWER_GAP_MS);
  });

  it('[GRD-13] throws for a rung above the highest reached', () => {
    expect(() => answer(createProgress('a', T0), 3, Rating.Good)).toThrow();
  });
});

describe('[GRD-27, GRD-C08] counted answers', () => {
  /** 2026-03-02 at `hh:mm` UTC. */
  const clock = (time: string) => new Date(`2026-03-02T${time}:00Z`);
  const answerAt = (p: ItemProgress, rung: Rung, rating: Grade, when: Date) =>
    applyAnswer(p, rung, rating, when, localDayKey(when, 0));

  it('counts a second answer only 2 hours after the last counted one', () => {
    // A run of one pass, made yesterday.
    const passed = answer(seedFromPlacement('a', 'untestedAtOrBelow', T0, DK), 2, Rating.Good, 0);
    expect(passed.ladder).toEqual({ at: T0.getTime(), passes: 1, easy: 0, misses: 0 });
    const missed = answerAt(passed, 2, Rating.Again, clock('10:00'));
    const run = { at: clock('10:00').getTime(), passes: 0, easy: 0, misses: 1 };
    expect(missed).toMatchObject({ rung: 2, ladder: run });
    expect(answerAt(missed, 2, Rating.Good, clock('11:00'))).toMatchObject({
      rung: 2,
      ladder: run,
    });
  });

  it.each([
    ['10:59', 1],
    ['11:00', 2],
  ] as const)('two passes at L1, the second at %s, leave the item at L%i', (time, rung) => {
    const first = answerAt(createProgress('a', T0), 1, Rating.Good, clock('09:00'));
    expect(answerAt(first, 1, Rating.Good, clock(time)).rung).toBe(rung);
  });

  it.each([Rating.Again, Rating.Hard, Rating.Good, Rating.Easy])(
    'after a move at 09:00, an answer rated %i at the new rung before 11:00 does not move it',
    (rating) => {
      const climbed = answerAt(
        answerAt(createProgress('a', T0), 1, Rating.Good, clock('06:00')),
        1,
        Rating.Good,
        clock('09:00'),
      );
      expect(climbed.rung).toBe(2);
      const p = answerAt(climbed, 2, rating, clock('10:59'));
      expect(p).toMatchObject({ rung: 2, ladder: climbed.ladder });
    },
  );

  it('schedules an answer that is not counted, as for any answer', () => {
    const first = answerAt(createProgress('a', T0), 1, Rating.Good, clock('09:00'));
    const second = answerAt(first, 1, Rating.Good, clock('09:30'));
    expect(second.ladder).toEqual(first.ladder);
    expect(second.cards[1]?.reps).toBe(2);
    expect(second.cards[1]?.last_review).toBe(clock('09:30').getTime());
  });

  it('does not count an answer timed before the last counted one', () => {
    const first = answerAt(createProgress('a', T0), 1, Rating.Good, clock('10:00'));
    expect(answerAt(first, 1, Rating.Good, clock('09:00'))).toMatchObject({
      rung: 1,
      ladder: first.ladder,
    });
  });

  it('reads progress with no ladder count as an empty run, so its next answer at its rung counts', () => {
    const saved = { ...answerAt(createProgress('a', T0), 1, Rating.Good, clock('09:00')) };
    delete saved.ladder;
    const p = answerAt(saved, 1, Rating.Good, clock('09:01'));
    expect(p).toMatchObject({
      rung: 1,
      ladder: { at: clock('09:01').getTime(), passes: 1, easy: 0, misses: 0 },
    });
    const seeded = answerAt(
      seedFromPlacement('b', 'untestedAtOrBelow', clock('09:00'), DK),
      2,
      Rating.Again,
      clock('09:01'),
    );
    expect(seeded.ladder).toEqual({ at: clock('09:01').getTime(), passes: 0, easy: 0, misses: 1 });
  });

  it.each([
    // [rung, run so far, rating, the run after]
    [1, [], Rating.Easy, { passes: 1, easy: 1, misses: 0 }],
    [1, [Rating.Easy], Rating.Good, null],
    [1, [], Rating.Hard, { passes: 1, easy: 0, misses: 0 }],
    [1, [Rating.Easy], Rating.Again, { passes: 0, easy: 0, misses: 0 }],
    [2, [Rating.Easy], Rating.Again, { passes: 0, easy: 0, misses: 1 }],
    [2, [Rating.Again], Rating.Easy, { passes: 1, easy: 1, misses: 0 }],
    [2, [Rating.Again], Rating.Hard, { passes: 0, easy: 0, misses: 0 }],
    [2, [Rating.Good], Rating.Hard, { passes: 0, easy: 0, misses: 0 }],
    [3, [], Rating.Good, { passes: 0, easy: 0, misses: 0 }],
    [3, [Rating.Again], Rating.Easy, { passes: 0, easy: 0, misses: 0 }],
    [3, [], Rating.Again, { passes: 0, easy: 0, misses: 1 }],
  ] as const)(
    'at L%i after %j, a counted %i leaves the run %j (null: it moved)',
    (rung, run, rating, after) => {
      let p = rung === 1 ? createProgress('a', T0) : rung === 2 ? atRung2() : atRung3();
      let d = 1;
      for (const r of run) p = answer(p, rung, r, (d += STEP));
      p = answer(p, rung, rating, (d += STEP));
      if (after === null) expect(p.rung).not.toBe(rung);
      else expect(p).toMatchObject({ rung, ladder: { ...after, at: at(d).getTime() } });
    },
  );
});

describe('[GRD-14, GRD-C08] nextDue', () => {
  it('is the current card due time with no ladder count', () => {
    const p = seedFromPlacement('a', 'untestedAtOrBelow', T0, DK);
    expect(nextDue(p)).toBe(p.cards[2]!.due);
  });

  it('waits out the 2 hours when the card is due sooner', () => {
    const missed = applyAnswer(createProgress('a', T0), 1, Rating.Again, at(1), DK);
    expect(missed.cards[1]!.due).toBe(at(1).getTime() + 60_000);
    expect(nextDue(missed)).toBe(at(1).getTime() + 2 * HOUR);
  });

  it('is the card due time when that is later than the 2 hours', () => {
    const p = applyAnswer(createProgress('a', T0), 1, Rating.Easy, at(1), DK);
    expect(p.cards[1]!.due).toBeGreaterThan(at(1).getTime() + 2 * HOUR);
    expect(nextDue(p)).toBe(p.cards[1]!.due);
  });

  it('holds the item 2 hours after an answer at its rung that was not counted', () => {
    const tenAm = new Date(at(1).getTime() + 10 * HOUR);
    const elevenThirty = new Date(tenAm.getTime() + 1.5 * HOUR);
    const counted = applyAnswer(createProgress('a', T0), 1, Rating.Good, tenAm, DK);
    expect(counted.ladder?.at).toBe(tenAm.getTime());
    const missed = applyAnswer(counted, 1, Rating.Again, elevenThirty, DK);
    expect(missed.ladder?.at).toBe(tenAm.getTime());
    expect(missed.cards[1]!.due).toBeLessThan(elevenThirty.getTime() + 2 * HOUR);
    expect(nextDue(missed)).toBe(elevenThirty.getTime() + 2 * HOUR);
  });
});

describe('[GRD-15] mastery', () => {
  it('needs L3 passes on two different days, counted or not', () => {
    let p = atRung3();
    p = answer(p, 3, Rating.Good, 0.4);
    p = answer(p, 3, Rating.Easy, 0.45);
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
    let p = twice(atRung3(), Rating.Again, 1);
    p = answer(p, 1, Rating.Good, 2);
    p = twice(p, Rating.Good, 3);
    expect(p).toMatchObject({ rung: 3, l3PassDays: [] });
  });

  it('stays mastered through a later lapse', () => {
    let p = answer(answer(atRung3(), 3, Rating.Good, 1), 3, Rating.Good, 5);
    expect(isMastered(p)).toBe(true);
    p = twice(p, Rating.Again, 20);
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
    expect(answer(first, 1, Rating.Good, 2).introducedAt).toBe(at(1).getTime());
  });

  it('is set by the first answer to an untested seed', () => {
    const p = answer(seedFromPlacement('a', 'untestedAtOrBelow', T0, DK), 2, Rating.Good, 1);
    expect(p.introducedAt).toBe(at(1).getTime());
  });

  it('stays null when a passed seed is answered', () => {
    expect(
      answer(seedFromPlacement('a', 'passed', T0, DK), 3, Rating.Good, 1).introducedAt,
    ).toBeNull();
  });

  it('survives JSON as null', () => {
    const p = createProgress('a', T0);
    expect(JSON.parse(JSON.stringify(p))).toEqual(p);
  });
});

describe('[GRD-28, GRD-C08] relearning', () => {
  /** Mastered by passes on two days, then lapsed: two misses at L3 on day 20. */
  function lapsed(): ItemProgress {
    return twice(answer(answer(atRung3(), 3, Rating.Good, 1), 3, Rating.Good, 5), Rating.Again, 20);
  }
  /** `lapsed`, climbed back to L3 with two passes at L2. */
  function climbedBack(): ItemProgress {
    return twice(lapsed(), Rating.Good, 21);
  }

  it('[GRD-28] two counted Easy answers skip an L3 lapse from L1 straight to L3, still relearning', () => {
    const p = twice(twice(lapsed(), Rating.Again, 21), Rating.Easy, 22);
    expect(p).toMatchObject({ rung: 3, inL3Lapse: false, l3Relearn: true });
    expect(isRelearning(p)).toBe(true);
  });

  it('[GRD-C07, GRD-28] l3Relearn is present from the climb back to L3 and absent once passed there', () => {
    const p = climbedBack();
    expect(Object.keys(p)).toContain('l3Relearn');
    expect(p.l3Relearn).toBe(true);
    const q = answer(p, 3, Rating.Good, 22);
    expect('l3Relearn' in q).toBe(false);
    expect(Object.keys(q)).not.toContain('l3Relearn');
  });

  it('[GRD-C07] an imported l3Relearn: false is not carried forward', () => {
    const p = { ...atRung3(), l3Relearn: false };
    const q = answer(p, 3, Rating.Again, 1);
    expect('l3Relearn' in q).toBe(false);
  });

  it('[GRD-28] a mastered item is relearning from its lapse, through the climb back, until it is passed at L3', () => {
    let p = lapsed();
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true });
    expect(isMastered(p)).toBe(true);
    expect(isRelearning(p)).toBe(true);
    expect(isLearned(p)).toBe(false);
    p = climbedBack();
    expect(p).toMatchObject({ rung: 3, inL3Lapse: false, l3Relearn: true });
    expect(isMastered(p)).toBe(true);
    expect(isRelearning(p)).toBe(true);
    expect(isLearned(p)).toBe(false);
    p = answer(p, 3, Rating.Good, 22);
    expect('l3Relearn' in p).toBe(false);
    expect(isRelearning(p)).toBe(false);
    expect(isLearned(p)).toBe(true);
  });

  it('[GRD-28] Hard or Again at L3 after the climb back keeps it relearning', () => {
    const p = climbedBack();
    for (const rating of [Rating.Hard, Rating.Again]) {
      const q = answer(p, 3, rating, 22);
      expect(q).toMatchObject({ rung: 3, l3Relearn: true });
      expect(isRelearning(q)).toBe(true);
    }
  });

  it('[GRD-28] an uncounted pass at L3 after the climb back ends it too', () => {
    const p = answer(climbedBack(), 3, Rating.Good, 21.15);
    expect('l3Relearn' in p).toBe(false);
    expect(isLearned(p)).toBe(true);
  });

  it('[GRD-28, GRD-13] a pass at L3 during the lapse, off its rung, does not end it', () => {
    const p = answer(lapsed(), 3, Rating.Good, 21);
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true });
    expect(isRelearning(p)).toBe(true);
    expect(isLearned(p)).toBe(false);
  });

  it('[GRD-28] an item that never lapsed is not relearning, and a lapse before mastery sets no l3Relearn', () => {
    expect(isRelearning(createProgress('x', T0))).toBe(false);
    const mastered = answer(answer(atRung3(), 3, Rating.Good, 1), 3, Rating.Good, 5);
    expect(isRelearning(mastered)).toBe(false);
    expect(isLearned(mastered)).toBe(true);
    const early = twice(twice(atRung3(), Rating.Again, 1), Rating.Good, 2);
    expect(early).toMatchObject({ rung: 3, inL3Lapse: false, l3Relearn: true });
    expect(isMastered(early)).toBe(false);
    expect(isLearned(early)).toBe(false);
  });
});

describe('[GRD-13] L3 pass during a lapse', () => {
  it('adds no further pass day and leaves the ladder alone', () => {
    const lapsed = twice(seedFromPlacement('a', 'passed', T0, DK), Rating.Again, 1);
    expect(lapsed).toMatchObject({ rung: 2, inL3Lapse: true });
    const p = answer(lapsed, 3, Rating.Good, 2);
    expect(p).toMatchObject({ rung: 2, inL3Lapse: true, l3PassDays: [DK], ladder: lapsed.ladder });
  });
});

describe('seedFromPlacement', () => {
  it('[GRD-19, GRD-C08] passed: rung 3, a single review card with seed stability, mastered until answered', () => {
    const p = seedFromPlacement('a', 'passed', T0, DK);
    expect(p).toMatchObject({
      rung: 3,
      highestRung: 3,
      l3PassDays: [DK],
      inL3Lapse: false,
      introducedAt: null,
    });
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
    expect(seedFromPlacement('a', 'close', T0, DK)).toEqual(
      seedFromPlacement('a', 'untestedAtOrBelow', T0, DK),
    );
  });

  it('[GRD-19, GRD-C08] likelyKnown: an L3 review card due at the date given, with the test day as its pass day', () => {
    const p = seedFromPlacement('a', 'likelyKnown', T0, DK, at(5));
    expect(p).toMatchObject({
      rung: 3,
      highestRung: 3,
      l3PassDays: [DK],
      inL3Lapse: false,
      introducedAt: null,
    });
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
    expect(p.cards[3]?.difficulty).toBe(
      seedFromPlacement('a', 'passed', T0, DK).cards[3]?.difficulty,
    );
    expect(isMastered(p)).toBe(true);
  });

  it.each([
    [undefined, 2],
    [1, 2],
    [3.4, 3],
    [9, 9],
  ])(
    '[GRD-19, GRD-C08] likelyKnown due in %s days: whole days, at least 2 (%i)',
    (dueDays, days) => {
      const p = seedFromPlacement(
        'a',
        'likelyKnown',
        T0,
        DK,
        dueDays === undefined ? undefined : at(dueDays),
      );
      expect(p.cards[3]).toMatchObject({
        stability: days,
        scheduled_days: days,
        due: at(days).getTime(),
      });
    },
  );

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

describe('[GRD-09, GRD-C06, GRD-C08] moving on the ladder, every rung, run and rating', () => {
  const { Again, Hard, Good, Easy } = Rating;
  it.each([
    [1, [], Good, 1],
    [1, [], Easy, 1],
    [1, [Good], Good, 2],
    [1, [Hard], Good, 2],
    [1, [Good], Hard, 2],
    [1, [Good], Easy, 2],
    [1, [Easy], Good, 2],
    [1, [Easy], Easy, 3],
    [1, [Good], Again, 1],
    [1, [Again], Good, 1],
    [1, [Again], Again, 1],
    [2, [], Good, 2],
    [2, [Good], Good, 3],
    [2, [Good], Easy, 3],
    [2, [Good], Hard, 2],
    [2, [Good, Hard], Good, 2],
    [2, [], Again, 2],
    [2, [Again], Again, 1],
    [2, [Again], Good, 2],
    [2, [Again, Hard], Again, 2],
    [2, [Again, Good], Good, 3],
    [3, [], Again, 3],
    [3, [Again], Again, 2],
    [3, [Again], Hard, 3],
    [3, [Good], Good, 3],
    [3, [Easy], Easy, 3],
  ] as const)('from L%i with the run %j, a counted %i goes to L%i', (rung, run, rating, to) => {
    // An empty run at the rung: fresh at L1, just climbed at L2 and L3.
    let p = rung === 1 ? createProgress('x', T0) : rung === 2 ? atRung2() : atRung3();
    let d = 1;
    for (const r of run) p = answer(p, rung, r, (d += STEP));
    expect(p.rung).toBe(rung);
    const before = p;
    p = answer(p, rung, rating, (d += STEP));
    expect(p.rung).toBe(to);
    expect(p.highestRung).toBe(Math.max(before.highestRung, to));
  });
});

describe('[GRD-C06] ladder constants', () => {
  it('climbs and drops on 2 counted answers, 2 hours apart; masters on 2 distinct days; seeds review in at least 2 days', () => {
    expect({
      LADDER_CLIMB_PASSES,
      LADDER_DROP_MISSES,
      ANSWER_GAP_MS,
      MASTERY_DISTINCT_DAYS,
      PLACEMENT_SEED_STABILITY_DAYS,
    }).toEqual({
      LADDER_CLIMB_PASSES: 2,
      LADDER_DROP_MISSES: 2,
      ANSWER_GAP_MS: 7_200_000,
      MASTERY_DISTINCT_DAYS: 2,
      PLACEMENT_SEED_STABILITY_DAYS: 2,
    });
  });
});

describe('[GRD-18] isStudied', () => {
  const seeds = [
    'passed',
    'close',
    'failed',
    'likelyKnown',
    'aboveEstimate',
    'untestedAtOrBelow',
  ] as const;
  it('is false for a fresh item and every seed before it is answered', () => {
    expect(isStudied(createProgress('a', T0))).toBe(false);
    for (const o of seeds) expect(isStudied(seedFromPlacement('a', o, T0, DK))).toBe(false);
  });
  it('is true after one answer, for a fresh item and for a review seed', () => {
    expect(isStudied(answer(createProgress('a', T0), 1, Rating.Again))).toBe(true);
    expect(isStudied(answer(seedFromPlacement('a', 'passed', T0, DK), 3, Rating.Good, 3))).toBe(
      true,
    );
    expect(
      isStudied(answer(seedFromPlacement('a', 'likelyKnown', T0, DK), 3, Rating.Again, 3)),
    ).toBe(true);
  });
});

describe('[GRD-C07] the progress format', () => {
  it('is plain JSON data with exactly the documented fields', () => {
    const p = answer(
      twice(twice(createProgress('country:FR', T0), Rating.Good, 0), Rating.Good, 0.2),
      3,
      Rating.Again,
      1,
    );
    expect(p.cards[2]).toBeDefined();
    expect(Object.keys(p).sort()).toEqual(
      [
        'cards',
        'highestRung',
        'inL3Lapse',
        'introducedAt',
        'itemId',
        'l3PassDays',
        'ladder',
        'rung',
      ].sort(),
    );
    expect(p.ladder).toEqual({ at: at(1).getTime(), passes: 0, easy: 0, misses: 1 });
    const cardKeys = [
      'difficulty',
      'due',
      'lapses',
      'learning_steps',
      'reps',
      'scheduled_days',
      'stability',
      'state',
    ];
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
  ] as const)(
    'a first answer rated %i on a new card is due after %i ms',
    (rating, after, state) => {
      const card = applyAnswer(createProgress('a', T0), 1, rating, T0, DK).cards[1];
      expect(card).toMatchObject({ due: T0.getTime() + after, state, reps: 1 });
    },
  );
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
      [Rating.Again, false, 3, false],
    ] as const)(
      '[GRD-15] its first answer on a later day, rated %s, leaves mastered=%s at rung %s (lapse %s)',
      (rating, mastered, rung, lapse) => {
        const p = answer(seedOf(outcome), 3, rating, 5);
        expect(isMastered(p)).toBe(mastered);
        expect(p).toMatchObject({ rung, inL3Lapse: lapse });
        expect(p.l3PassDays).toHaveLength(mastered ? 2 : 1);
        // one miss never drops it (GRD-09): an Again stays at L3 with that miss counted
        if (rating === Rating.Again) expect(p.ladder?.misses).toBe(1);
        if (mastered) {
          expect(p.l3PassDays).toEqual([DK, localDayKey(at(5), 0)]);
          // a later lapse (two counted misses) never takes mastery back
          const lapsed = twice(p, Rating.Again, 40);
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
    expect(nextDue(seedFromPlacement('a', 'likelyKnown', T0, DK))).toBeGreaterThanOrEqual(
      T0.getTime() + 2 * DAY,
    );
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
      expect(isUnconfirmedSeed(answer(seedFromPlacement('a', o, T0, DK), 3, Rating.Hard, 5))).toBe(
        false,
      );
    }
  });
});

describe('[GRD-C08] creditSeedTestDay', () => {
  const dayKeyOf = (ms: number) => localDayKey(new Date(ms), 0);
  const unpaid = (): ItemProgress => ({
    ...seedFromPlacement('a', 'likelyKnown', T0, DK),
    l3PassDays: [],
  });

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

describe('[GRD-30, GRD-C08] applyNameAnswer', () => {
  const fresh = () => createProgress('name:x', T0);
  const nameAnswer = (p: ItemProgress, rating: Grade, d: number) =>
    applyNameAnswer(p, rating, at(d));

  it('introduces the card on its first answer and keeps that day', () => {
    const first = nameAnswer(fresh(), Rating.Good, 1);
    expect(first.introducedAt).toBe(at(1).getTime());
    expect(isIntroduced(first)).toBe(true);
    expect(nameAnswer(first, Rating.Good, 3).introducedAt).toBe(at(1).getTime());
  });

  it('schedules its one card with FSRS at the answer time', () => {
    const p = nameAnswer(fresh(), Rating.Good, 1);
    const card = p.cards[1]!;
    expect(card.reps).toBe(1);
    expect(card.last_review).toBe(at(1).getTime());
    expect(card.due).toBeGreaterThan(at(1).getTime());
    // The same card as the ladder's L1 answer makes of a fresh item.
    expect(card).toEqual(answer(createProgress('x', T0), 1, Rating.Good, 1).cards[1]);
    expect(nameAnswer(fresh(), Rating.Again, 1).cards[1]!.due).toBeLessThan(card.due);
  });

  it('never climbs, drops or sets a run, whatever the ratings and days', () => {
    let p = fresh();
    for (let d = 0; d < 40; d++) {
      p = nameAnswer(
        p,
        ([Rating.Easy, Rating.Good, Rating.Hard, Rating.Again] as const)[d % 4]!,
        d,
      );
      expect(p.rung).toBe(1);
      expect(p.highestRung).toBe(1);
      expect(Object.keys(p.cards)).toEqual(['1']);
      expect(p.l3PassDays).toEqual([]);
      expect(p.inL3Lapse).toBe(false);
      expect(p).not.toHaveProperty('ladder');
      expect(p).not.toHaveProperty('l3Relearn');
    }
    for (let d = 40; d < 80; d++) p = nameAnswer(p, Rating.Easy, d);
    expect(p.rung).toBe(1);
  });

  it('is studied once answered and never mastered', () => {
    let p = fresh();
    expect(isStudied(p)).toBe(false);
    for (let d = 0; d < 10; d++) p = nameAnswer(p, Rating.Easy, d);
    expect(isStudied(p)).toBe(true);
    expect(isMastered(p)).toBe(false);
    expect(isLearned(p)).toBe(false);
  });

  it('changes no field but cards and introducedAt, and does not mutate its input', () => {
    const before = fresh();
    const snapshot = JSON.stringify(before);
    const after = nameAnswer(before, Rating.Good, 1);
    expect(JSON.stringify(before)).toBe(snapshot);
    expect({ ...after, cards: before.cards, introducedAt: null }).toEqual(before);
  });

  it('throws without a card for rung 1', () => {
    expect(() => applyNameAnswer({ ...fresh(), cards: {} }, Rating.Good, T0)).toThrow(/rung 1/);
  });
});
