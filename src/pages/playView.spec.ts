import { Rating } from 'ts-fsrs';
import { describe, expect, it } from 'vitest';
import { buildCurriculum, countryItemId, placeItemId } from '../engine/curriculum';
import { earlyCountries } from '../engine/gateFixtures';
import { FIVE_TAPS_ROUNDS, type FiveTapsRound } from '../engine/games';
import {
  applyAnswer,
  createProgress,
  flagNew,
  isIntroduced,
  isMastered,
  isRelearning,
  localDayKey,
  nextDue,
  seedFromPlacement,
  type ItemProgress,
  type Rung,
} from '../engine/srs';
import type { ExerciseResult } from '../exercises/types';
import {
  fiveTapsReducer,
  flagEntry,
  gameSeed,
  flagStatus,
  GAMES,
  initialFiveTaps,
  parseSeed,
  pointsSoFar,
  roundHeader,
  roundsPoints,
} from './playView';

const rounds: FiveTapsRound[] = FIVE_TAPS_ROUNDS.map((round, i) => ({
  itemId: `place:p${i}`,
  ...round,
}));
const tap = (maptapScore: number): ExerciseResult => ({
  rating: Rating.Good,
  correct: true,
  timeMs: 1000,
  km: 10,
  maptapScore,
});

describe('[GAM-C04] the games listed', () => {
  it('[GAM-01] lists Five Taps, then Hot & Cold, at their paths', () => {
    expect(GAMES.map(({ id, name, path }) => ({ id, name, path }))).toEqual([
      { id: 'five-taps', name: 'Five Taps', path: '/play/five-taps' },
      { id: 'hot-and-cold', name: 'Hot & Cold', path: '/play/hot-and-cold' },
    ]);
  });

  it("gives Hot & Cold's blurb verbatim", () => {
    expect(GAMES[1].blurb).toBe(
      "A country or territory is hidden. Type a guess and the globe colours it by how far its border is from the hidden one's: the hotter, the closer.",
    );
  });
});

describe('[GAM-C04, GAM-03] the round header', () => {
  it('names the round, its difficulty and multiplier', () => {
    const state = initialFiveTaps(rounds);
    expect(roundHeader(state)).toBe('Round 1 of 5 · easy · ×1');
    expect(roundHeader({ ...state, current: 2 })).toBe('Round 3 of 5 · medium · ×2');
    expect(roundHeader({ ...state, current: 4 })).toBe('Round 5 of 5 · hard · ×3');
  });
});

describe('[GAM-C04, GAM-04, GAM-05] the game reducer', () => {
  it('goes through five rounds, each answered then moved on from, scoring points times multiplier', () => {
    let state = initialFiveTaps(rounds);
    const scores = [100, 81, 81, 0, 100];
    scores.forEach((score, i) => {
      expect(state.current).toBe(i);
      state = fiveTapsReducer(state, { type: 'answered', result: tap(score) });
      expect(roundsPoints(state)[i]).toBe(score * rounds[i]!.multiplier);
      state = fiveTapsReducer(state, { type: 'next' });
    });
    expect(state.current).toBe(5);
    expect(roundsPoints(state)).toEqual([100, 81, 162, 0, 300]);
    expect(pointsSoFar(state)).toBe(643);
  });

  it('keeps the first answer of a round, and ignores Next before an answer', () => {
    const start = initialFiveTaps(rounds);
    expect(fiveTapsReducer(start, { type: 'next' })).toBe(start);
    const answered = fiveTapsReducer(start, { type: 'answered', result: tap(50) });
    expect(fiveTapsReducer(answered, { type: 'answered', result: tap(99) })).toBe(answered);
  });
});

describe('[GAM-C04, GAM-08] the game reducer keeps the flags given', () => {
  it('records what a flag did, and a second flag of the same place changes nothing', () => {
    const start = initialFiveTaps(rounds);
    expect(start.flagged).toEqual({});
    const once = fiveTapsReducer(start, { type: 'flagged', itemId: 'place:p0', kind: 'review' });
    expect(once.flagged).toEqual({ 'place:p0': 'review' });
    expect(fiveTapsReducer(once, { type: 'flagged', itemId: 'place:p0', kind: 'new' })).toBe(once);
    const twice = fiveTapsReducer(once, { type: 'flagged', itemId: 'place:p1', kind: 'new' });
    expect(twice.flagged).toEqual({ 'place:p0': 'review', 'place:p1': 'new' });
  });

  it('keeps the flags through answers and Next', () => {
    let state = fiveTapsReducer(initialFiveTaps(rounds), { type: 'answered', result: tap(10) });
    state = fiveTapsReducer(state, { type: 'flagged', itemId: 'place:p0', kind: 'new' });
    state = fiveTapsReducer(state, { type: 'next' });
    expect(state.flagged).toEqual({ 'place:p0': 'new' });
  });
});

describe('[GAM-C04] the game seed', () => {
  it('is the query seed only when asked to use it, else drawn afresh', () => {
    expect(gameSeed('?seed=42', true, () => 0.5)).toBe(42);
    expect(gameSeed('?seed=42', false, () => 0.5)).toBe(2 ** 31);
    expect(gameSeed('', true, () => 0.25)).toBe(2 ** 30);
  });
});

describe('[GAM-C04] the dev seed', () => {
  it.each([
    ['?seed=0', 0],
    ['?seed=42', 42],
    ['?seed=4294967295', 4294967295],
    ['?seed=4294967296', null],
    ['?seed=-1', null],
    ['?seed=1.5', null],
    ['?seed=abc', null],
    ['', null],
  ])('%s is %s', (search, seed) => {
    expect(parseSeed(search)).toBe(seed);
  });
});

describe("[GAM-C03, GAM-08, GRD-31] flagging a round's place", () => {
  const HOUR = 3_600_000;
  const DAY = 24 * HOUR;
  const early = earlyCountries(2);
  const curriculum = buildCurriculum(early.countries, [], early.places);
  const country = countryItemId('early-0');
  const placeId = placeItemId('early-0-0');
  const names = new Map([[country, 'Early Zero']]);
  const result = {
    rating: Rating.Good,
    correct: true,
    timeMs: 4321,
    km: 77,
    maptapScore: 93,
  } as ExerciseResult;
  const at = (time: string) => new Date(`2026-03-10T${time}:00Z`);
  const flag = (before: ItemProgress | undefined, when: Date) =>
    flagEntry(before, placeId, result, when, 0);
  const masteredCountry: ItemProgress = {
    ...createProgress(country, at('09:00')),
    rung: 3,
    highestRung: 3,
    l3PassDays: ['2026-01-10', '2026-01-20'],
    introducedAt: 1,
    cards: {
      3: {
        due: at('09:00').getTime() + 30 * DAY,
        stability: 30,
        difficulty: 5,
        scheduled_days: 30,
        learning_steps: 0,
        reps: 4,
        lapses: 0,
        state: 2,
        last_review: at('09:00').getTime() - DAY,
      },
    },
  };
  /** An introduced place at `rung`, last answered yesterday, with `run` as its run of counted answers. */
  const introduced = (rung: Rung, run: { passes: number; misses: number } | null): ItemProgress => {
    const base = applyAnswer(
      createProgress(placeId, at('10:00')),
      1,
      Rating.Good,
      new Date(at('10:00').getTime() - DAY),
      '2026-03-09',
    );
    const card = base.cards[1]!;
    return {
      ...base,
      rung,
      highestRung: rung,
      cards: { [rung]: card },
      ...(run
        ? { ladder: { at: at('10:00').getTime() - DAY, easy: 0, ...run } }
        : { ladder: undefined }),
    } as ItemProgress;
  };

  describe('flagStatus', () => {
    it('[GAM-08] says what unlocks a locked place, as its row on Progress does', () => {
      expect(flagStatus(curriculum, {}, placeId, names)).toEqual({
        kind: 'locked',
        reason: 'Master Early Zero to unlock',
      });
    });

    it('[GAM-08] is review for an introduced place and new for one never answered, once unlocked', () => {
      const open = { [country]: masteredCountry };
      expect(flagStatus(curriculum, open, placeId, names)).toEqual({ kind: 'new' });
      expect(
        flagStatus(
          curriculum,
          { ...open, [placeId]: createProgress(placeId, at('10:00')) },
          placeId,
          names,
        ),
      ).toEqual({ kind: 'new' });
      expect(
        flagStatus(curriculum, { ...open, [placeId]: introduced(1, null) }, placeId, names),
      ).toEqual({ kind: 'review' });
    });
  });

  describe('flagEntry', () => {
    it.each([
      [1, { passes: 1, misses: 0 }, 1],
      [2, null, 2],
      [2, { passes: 0, misses: 1 }, 1],
      [3, null, 3],
      [3, { passes: 0, misses: 1 }, 2],
    ] as const)(
      '[GRD-31] an introduced place at L%i, run %j, is rated Again, counted, and at L%i',
      (rung, run, to) => {
        const before = introduced(rung, run);
        const { after, entry } = flag(before, at('10:00'));
        expect(after.rung).toBe(to);
        expect(after.ladder?.at).toBe(at('10:00').getTime());
        expect(after.ladder?.passes).toBe(0);
        expect(after.introducedAt).toBe(before.introducedAt);
        expect(entry.progress).toBe(after);
        expect(entry.answer).toEqual({
          itemId: placeId,
          rung,
          rating: Rating.Again,
          correct: false,
          timeMs: 4321,
          km: 77,
          maptapScore: 93,
          at: at('10:00').getTime(),
          dayKey: localDayKey(at('10:00'), 0),
          flag: true,
        });
      },
    );

    it('[GRD-31] is next due 2 hours after the flag, at its current rung', () => {
      const { after } = flag(introduced(2, null), at('10:00'));
      expect(after.rung).toBe(2);
      expect(nextDue(after)).toBe(at('12:00').getTime());
    });

    it('[GRD-31] a flag within 2 hours of a counted answer is not counted, but is rescheduled for 12:00', () => {
      const counted = applyAnswer(introduced(2, null), 2, Rating.Good, at('09:30'), '2026-03-10');
      const { after } = flag(counted, at('10:00'));
      expect(after.ladder).toEqual(counted.ladder);
      expect(after.rung).toBe(2);
      expect(nextDue(after)).toBe(at('12:00').getTime());
    });

    it('[GRD-31] a mastered place stays mastered on the first flag and drops, relearning, on the second 2 hours later', () => {
      const m = { ...introduced(3, null), l3PassDays: ['2026-03-01', '2026-03-05'] };
      expect(isMastered(m)).toBe(true);
      const first = flag(m, at('10:00')).after;
      expect(first).toMatchObject({ rung: 3, inL3Lapse: false });
      expect(isMastered(first)).toBe(true);
      expect(isRelearning(first)).toBe(false);
      const second = flag(first, at('12:00')).after;
      expect(second).toMatchObject({ rung: 2, inL3Lapse: true });
      expect(isRelearning(second)).toBe(true);
    });

    it('[GRD-31] a placement review seed never answered is no longer mastered once flagged', () => {
      const seed = seedFromPlacement(
        placeId,
        'passed',
        new Date(at('10:00').getTime() - DAY),
        '2026-03-09',
      );
      expect(isMastered(seed)).toBe(true);
      expect(isMastered(flag(seed, at('10:00')).after)).toBe(false);
    });

    it('[GRD-31] logs the flag as an answer marked as one and introduces nothing', () => {
      const before = introduced(2, null);
      const { after, entry } = flag(before, at('10:00'));
      expect(entry.answer?.flag).toBe(true);
      expect(after.introducedAt).toBe(before.introducedAt);
    });

    it('[GAM-C03, GAM-17] a country is never locked: review once started, else new', () => {
      expect(flagStatus(curriculum, {}, country, names)).toEqual({ kind: 'new' });
      expect(
        flagStatus(curriculum, { [country]: createProgress(country, at('10:00')) }, country, names),
      ).toEqual({ kind: 'new' });
      expect(flagStatus(curriculum, { [country]: masteredCountry }, country, names)).toEqual({
        kind: 'review',
      });
    });

    it('[GAM-C03, GAM-17] Hot & Cold flags with timeMs 0 and no km or maptap score', () => {
      const started = {
        ...masteredCountry,
        cards: { 3: { ...masteredCountry.cards[3]!, last_review: at('09:00').getTime() - DAY } },
      };
      const { entry } = flagEntry(started, country, { timeMs: 0 }, at('10:00'), 0);
      expect(entry.answer).toEqual({
        itemId: country,
        rung: 3,
        rating: Rating.Again,
        correct: false,
        timeMs: 0,
        at: at('10:00').getTime(),
        dayKey: localDayKey(at('10:00'), 0),
        flag: true,
      });
      expect(entry.answer?.km).toBeUndefined();
      expect(entry.answer?.maptapScore).toBeUndefined();
    });

    it('[GAM-C03, GAM-08, CUR-27] a place not introduced goes to the front of the new items, with no answer', () => {
      const fresh = flag(undefined, at('10:00'));
      expect(fresh.after).toEqual(flagNew(createProgress(placeId, at('10:00')), at('10:00')));
      expect(fresh.entry).toEqual({ progress: fresh.after });
      expect(isIntroduced(fresh.after)).toBe(false);
      const seeded = createProgress(placeId, at('08:00'));
      const again = flag(seeded, at('10:00'));
      expect(again.after).toEqual({ ...seeded, flaggedAt: at('10:00').getTime() });
      expect(again.entry.answer).toBeUndefined();
    });
  });
});
