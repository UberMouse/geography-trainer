import { describe, expect, it } from 'vitest';
import * as config from './config';
import { DAILY_NEW_CAP } from './config';
import {
  buildCurriculum,
  countryItemId,
  isNameItemId,
  nameItemId,
  placeItemId,
  unlockedItems,
  type Curriculum,
} from './curriculum';
import { buildSession, dueQuestions } from './session';
import { Rating } from 'ts-fsrs';
import {
  applyAnswer,
  createProgress,
  flagNew,
  localDayKey,
  nextDue,
  seedFromPlacement,
  type ItemProgress,
} from './srs';
import type { Place } from './types';
import { earlyCountries, gateFillers, withFillersMastered } from './gateFixtures';

const NOW = new Date('2026-03-10T12:00:00Z');
const DAY = 86_400_000;
const rng = () => 0.5;

const place = (id: string, country: string, type: string, level: number): Place => ({
  id,
  name: id,
  country,
  region: null,
  lat: 0,
  lng: 0,
  type,
  level,
});

/** `n` countries c00.. with one place each; country i has a place of level (i % 8) + 1. */
function fixture(n: number): Curriculum {
  const countries = Array.from({ length: n }, (_, i) => ({
    id: `c${String(i).padStart(2, '0')}`,
    name: `c${i}`,
    places: 1,
    hasRegions: false,
    regions: [],
  }));
  return buildCurriculum(
    countries,
    [],
    countries.map((c, i) => place(`p${c.id}`, c.id, 'city', (i % 8) + 1)),
  );
}

const cid = (n: number) => countryItemId(`c${String(n).padStart(2, '0')}`);

/** Answered (introduced) progress on `rung` whose current card fell due `daysAgo` days before NOW
 * (negative: in the future), last reviewed a day before that, so the 2-hour hold is long past. */
function dueProgress(itemId: string, rung: 1 | 2 | 3, daysAgo: number): ItemProgress {
  const base: ItemProgress =
    rung === 3
      ? seedFromPlacement(itemId, 'passed', NOW, localDayKey(NOW, 0))
      : rung === 2
        ? seedFromPlacement(itemId, 'untestedAtOrBelow', NOW, localDayKey(NOW, 0))
        : createProgress(itemId, NOW);
  const card = base.cards[base.rung]!;
  const due = NOW.getTime() - daysAgo * DAY;
  const reviewed = card.last_review === undefined ? {} : { last_review: due - DAY };
  return {
    ...base,
    cards: {
      ...base.cards,
      [base.rung]: { ...card, reps: Math.max(card.reps, 1), due, ...reviewed },
    },
  };
}

function longestRun(rungs: number[]): number {
  let best = 0;
  let run = 0;
  rungs.forEach((r, i) => {
    run = i > 0 && rungs[i - 1] === r ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

describe('buildSession', () => {
  const cur = fixture(30);

  it('[SES-01, SES-04] puts due reviews first, most overdue first, then new items at L1 in curriculum order', () => {
    const progress = {
      [cid(5)]: dueProgress(cid(5), 1, 1),
      [cid(6)]: dueProgress(cid(6), 1, 5),
      [cid(7)]: dueProgress(cid(7), 1, 3),
    };
    expect(nextDue(progress[cid(6)]!)).toBeLessThan(nextDue(progress[cid(7)]!));
    const q = buildSession({ curriculum: cur, progress, now: NOW, introducedToday: 0, rng });
    expect(q.slice(0, 3).map((x) => x.itemId)).toEqual([cid(6), cid(7), cid(5)]);
    const fresh = q.slice(3);
    expect(fresh).toHaveLength(DAILY_NEW_CAP);
    expect(fresh.every((x) => x.rung === 1)).toBe(true);
    // Lowest difficulty first, so c00 (level 1) leads.
    expect(fresh[0]?.itemId).toBe(cid(0));
  });

  it('[SES-02, SES-03] asks a due item at its current rung and skips items not yet due', () => {
    const progress = {
      [cid(1)]: dueProgress(cid(1), 2, 1),
      [cid(2)]: dueProgress(cid(2), 3, -2),
    };
    const q = buildSession({
      curriculum: cur,
      progress,
      now: NOW,
      introducedToday: DAILY_NEW_CAP,
      rng,
    });
    expect(q).toEqual([{ itemId: cid(1), rung: 2 }]);
  });

  it('[SES-02] includes an item due exactly now and excludes one due a millisecond later', () => {
    const at = (id: string, offsetMs: number): ItemProgress => {
      const p = dueProgress(id, 1, 0);
      const card = p.cards[p.rung]!;
      return { ...p, cards: { ...p.cards, [p.rung]: { ...card, due: NOW.getTime() + offsetMs } } };
    };
    const progress = { [cid(1)]: at(cid(1), 0), [cid(2)]: at(cid(2), 1) };
    const q = buildSession({
      curriculum: cur,
      progress,
      now: NOW,
      introducedToday: DAILY_NEW_CAP,
      rng,
    });
    expect(q).toEqual([{ itemId: cid(1), rung: 1 }]);
  });

  it('[SES-02, SES-11, SES-C02, GRD-14] an item missed at 10:00, its card due at 10:01, is asked again from 12:00, at its rung', () => {
    const tenAm = new Date('2026-03-10T10:00:00Z');
    const missed = applyAnswer(
      seedFromPlacement(
        cid(1),
        'untestedAtOrBelow',
        new Date(tenAm.getTime() - DAY),
        localDayKey(tenAm, 0),
      ),
      2,
      Rating.Again,
      tenAm,
      localDayKey(tenAm, 0),
    );
    expect(missed.cards[2]!.due).toBe(tenAm.getTime() + 60_000);
    const progress = { [cid(1)]: missed };
    const sessionAt = (time: string) =>
      buildSession({
        curriculum: cur,
        progress,
        now: new Date(`2026-03-10T${time}:00Z`),
        introducedToday: DAILY_NEW_CAP,
      });
    expect(sessionAt('11:59')).toEqual([]);
    expect(sessionAt('12:00')).toEqual([{ itemId: cid(1), rung: 2 }]);
  });

  it('[SES-01] orders items with equal due times by item id, not curriculum order', () => {
    // The easier countries come first in the curriculum but have the larger ids.
    const countries = ['z', 'y', 'x'].map((id) => ({
      id,
      name: id,
      places: 1,
      hasRegions: false,
      regions: [],
    }));
    const rev = buildCurriculum(
      countries,
      [],
      countries.map((c, i) => place(`p${c.id}`, c.id, 'city', i + 1)),
    );
    const ids = countries.map((c) => countryItemId(c.id));
    expect([...unlockedItems(rev, {}).map((i) => i.id)]).toEqual(ids);
    const progress = Object.fromEntries(ids.map((id) => [id, dueProgress(id, 1, 2)]));
    const q = buildSession({
      curriculum: rev,
      progress,
      now: NOW,
      introducedToday: DAILY_NEW_CAP,
      rng,
    });
    expect(q.map((x) => x.itemId)).toEqual([...ids].sort());
  });

  it('[SES-05] with room for new items, asks only the country, not a locked place with a due seed', () => {
    const locked = buildCurriculum(
      [{ id: 'big', name: 'big', places: 20, hasRegions: false, regions: [] }],
      [],
      Array.from({ length: 20 }, (_, i) => place(`x${i}`, 'big', 'city', 1)),
    );
    // A close-miss seed is due now but never answered, so its parent's state keeps it locked (CUR-22).
    const progress = {
      [placeItemId('x0')]: seedFromPlacement(placeItemId('x0'), 'close', NOW, localDayKey(NOW, 0)),
    };
    const q = buildSession({
      curriculum: locked,
      progress,
      now: NOW,
      introducedToday: 0,
      rng,
    });
    expect(q.map((x) => x.itemId)).toEqual([countryItemId('big')]);
  });

  it('[SES-02, SES-05, CUR-22] behind a shut gate, asks an answered child that is due, not a due seed', () => {
    // The early countries (CUR-21) have more places than small, so small has a gate.
    const early = earlyCountries(4);
    const c = buildCurriculum(
      [
        { id: 'small', name: 'small', places: 3, hasRegions: false, regions: [] },
        ...early.countries,
      ],
      [],
      [
        place('p0', 'small', 'city', 1),
        place('p1', 'small', 'city', 1),
        place('p2', 'small', 'city', 1),
        ...early.places,
      ],
    );
    const close = seedFromPlacement(placeItemId('p1'), 'close', NOW, localDayKey(NOW, 0));
    const closeDue = {
      ...close,
      cards: Object.fromEntries(
        Object.entries(close.cards).map(([r, card]) => [r, { ...card, due: NOW.getTime() - DAY }]),
      ),
    };
    const progress = {
      [countryItemId('small')]: {
        ...dueProgress(countryItemId('small'), 1, -9),
        l3PassDays: ['2026-03-01', '2026-03-02'],
      },
      [placeItemId('p0')]: dueProgress(placeItemId('p0'), 1, 1),
      [placeItemId('p1')]: closeDue,
    };
    const q = buildSession({ curriculum: c, progress, now: NOW, introducedToday: 0, rng }).map(
      (x) => x.itemId,
    );
    // The early countries come as new countries; nothing of small's but p0 comes.
    // Small is mastered, so its name card is new too (CUR-25): not under test here.
    expect(q.filter((id) => !id.startsWith('country:early-') && !id.startsWith('name:'))).toEqual([
      placeItemId('p0'),
    ]);
  });

  it('[SES-03] caps new items at dailyCap minus introducedToday', () => {
    const count = (introducedToday: number, dailyCap?: number) =>
      buildSession({ curriculum: cur, progress: {}, now: NOW, introducedToday, dailyCap, rng })
        .length;
    expect(count(0)).toBe(15);
    expect(count(10)).toBe(5);
    expect(count(2, 4)).toBe(2);
    expect(count(0, 0)).toBe(0);
  });

  it('[SES-03] returns an empty queue when nothing is due and the cap is reached or exceeded', () => {
    const run = (introducedToday: number) =>
      buildSession({ curriculum: cur, progress: {}, now: NOW, introducedToday, rng });
    expect(run(15)).toEqual([]);
    expect(run(40)).toEqual([]);
  });

  it('[SES-05] never includes locked items', () => {
    const locked = buildCurriculum(
      [{ id: 'big', name: 'big', places: 20, hasRegions: false, regions: [] }],
      [],
      Array.from({ length: 20 }, (_, i) => place(`x${i}`, 'big', 'city', 1)),
    );
    const q = buildSession({ curriculum: locked, progress: {}, now: NOW, introducedToday: 0, rng });
    expect(q.map((x) => x.itemId)).toEqual([countryItemId('big')]);
    expect(q.some((x) => x.itemId === placeItemId('x0'))).toBe(false);
  });

  it('[SES-06] leaves out filtered place types, due and new', () => {
    // With every filler country mastered too (not due, as `mastered`), a's gate (CUR-21) is open.
    const fillers = gateFillers();
    const c = buildCurriculum(
      [{ id: 'a', name: 'a', places: 3, hasRegions: false, regions: [] }, ...fillers],
      [],
      [place('m', 'a', 'mountain', 1), place('c', 'a', 'city', 1), place('d', 'a', 'city', 2)],
    );
    const country = countryItemId('a');
    const mastered: ItemProgress = {
      ...dueProgress(country, 1, -9),
      l3PassDays: ['2026-03-01', '2026-03-02'],
    };
    const progress = withFillersMastered(
      {
        [country]: mastered,
        [placeItemId('m')]: dueProgress(placeItemId('m'), 1, 1),
        [placeItemId('c')]: dueProgress(placeItemId('c'), 1, 1),
      },
      mastered,
      fillers,
    );
    const input = { curriculum: c, progress, now: NOW, introducedToday: 0, rng };
    // Mastered countries open their name cards (CUR-25): not under test here.
    const unnamed = (q: { itemId: string }[]) =>
      q.map((x) => x.itemId).filter((id) => !isNameItemId(id));
    const all = unnamed(buildSession(input));
    expect(all).toEqual([placeItemId('c'), placeItemId('m'), placeItemId('d')]);
    const cities = unnamed(buildSession({ ...input, placeTypes: new Set(['city']) }));
    expect(cities).toEqual([placeItemId('c'), placeItemId('d')]);
  });

  it('[SES-07, SES-C02] breaks up runs of one rung when the mix allows, deterministically', () => {
    const progress: Record<string, ItemProgress> = {};
    for (let i = 0; i < 6; i++) progress[cid(i)] = dueProgress(cid(i), i < 3 ? 3 : 2, 1 + i);
    const input = { curriculum: cur, progress, now: NOW, introducedToday: 0, rng };
    const q = buildSession({ ...input, dailyCap: 2 });
    expect(q).toHaveLength(8);
    expect(longestRun(q.map((x) => x.rung))).toBeLessThanOrEqual(2);
    expect(buildSession({ ...input, dailyCap: 2 })).toEqual(q);
  });

  it('[SES-04, SES-05] caps placement-seeded items as new, asked at L2, and asks nothing twice', () => {
    const progress: Record<string, ItemProgress> = {};
    for (let i = 0; i < 30; i++)
      progress[cid(i)] = seedFromPlacement(cid(i), 'untestedAtOrBelow', NOW, localDayKey(NOW, 0));
    const q = buildSession({ curriculum: cur, progress, now: NOW, introducedToday: 0, rng });
    expect(q).toHaveLength(15);
    expect(q.every((x) => x.rung === 2)).toBe(true);
    expect(new Set(q.map((x) => x.itemId)).size).toBe(15);
  });

  it('[SES-04] leaves a passed seed out until it is due, then reviews it at L3', () => {
    const progress = { [cid(1)]: seedFromPlacement(cid(1), 'passed', NOW, localDayKey(NOW, 0)) };
    const at = (days: number) =>
      buildSession({
        curriculum: cur,
        progress,
        now: new Date(NOW.getTime() + days * DAY),
        introducedToday: DAILY_NEW_CAP,
        rng,
      });
    expect(nextDue(progress[cid(1)]!)).toBe(NOW.getTime() + 2 * DAY);
    expect(at(0)).toEqual([]);
    expect(at(2)).toEqual([{ itemId: cid(1), rung: 3 }]);
  });

  it('[SES-07] avoids a long run when a better order exists', () => {
    // Two due L2 reviews ahead of four new L1 items: a greedy order gave 2,2,1,1,1,1.
    const progress = { [cid(0)]: dueProgress(cid(0), 2, 2), [cid(1)]: dueProgress(cid(1), 2, 1) };
    const q = buildSession({
      curriculum: cur,
      progress,
      now: NOW,
      introducedToday: 0,
      dailyCap: 4,
      rng,
    });
    expect(q.map((x) => x.rung).sort()).toEqual([1, 1, 1, 1, 2, 2]);
    expect(longestRun(q.map((x) => x.rung))).toBeLessThanOrEqual(2);
  });

  it('[SES-07] spreads the minority rung when a run of 2 is impossible', () => {
    // 3 due L2 reviews ahead of 15 new L1 items: the best longest run is ceil(15 / 4) = 4.
    const progress: Record<string, ItemProgress> = {};
    for (let i = 0; i < 3; i++) {
      const p = dueProgress(cid(i), 1, 5 - i);
      progress[cid(i)] = { ...p, rung: 2, highestRung: 2, cards: { 2: p.cards[1]! } };
    }
    const q = buildSession({
      curriculum: cur,
      progress,
      now: NOW,
      introducedToday: 0,
      dailyCap: 15,
      rng,
    });
    const rungs = q.map((x) => x.rung);
    expect(rungs).toHaveLength(18);
    expect(longestRun(rungs)).toBe(4);
    expect(rungs.slice(0, 4)).not.toEqual([2, 2, 2, 1]);
    expect(rungs.lastIndexOf(2)).toBeGreaterThan(8);
  });

  it('[SES-07, SES-C02] reaches the smallest achievable longest run (at least 2) for every mix', () => {
    // Shortest longest-run over all distinct orderings of a multiset of rungs.
    const best = (left: number[], last = 0, run = 0): number => {
      if (left.length === 0) return run;
      let min = Infinity;
      for (const r of new Set(left)) {
        const rest = [...left];
        rest.splice(rest.indexOf(r), 1);
        const next = r === last ? run + 1 : 1;
        min = Math.min(min, Math.max(next, best(rest, r, next)));
      }
      return min;
    };
    const rungOf = [1, 2, 3] as const;
    for (let len = 1; len <= 7; len++) {
      for (let code = 0; code < 3 ** len; code++) {
        const mix = Array.from({ length: len }, (_, i) => Math.floor(code / 3 ** i) % 3);
        const progress: Record<string, ItemProgress> = {};
        mix.forEach((d, i) => (progress[cid(i)] = dueProgress(cid(i), rungOf[d]!, 20 - i)));
        const q = buildSession({
          curriculum: cur,
          progress,
          now: NOW,
          introducedToday: DAILY_NEW_CAP,
          rng,
        });
        const rungs = q.map((x) => x.rung);
        expect(rungs, mix.join('')).toHaveLength(len);
        // The target is max(2, best); a mix whose best is 1 (a single item, strict alternation) may
        // also come out below 2, so only a best above 2 must be matched exactly.
        const want = best(rungs);
        expect(longestRun(rungs), mix.join('')).toBeLessThanOrEqual(Math.max(2, want));
        if (want > 2) expect(longestRun(rungs), mix.join('')).toBe(want);
      }
    }
    // Brute force: ~0.5 s alone, but it timed out at the 5 s default on a heavily loaded machine.
  }, 30_000);

  it('[SES-07] keeps a single-rung queue intact when there is nothing to interleave with', () => {
    const q = buildSession({ curriculum: cur, progress: {}, now: NOW, introducedToday: 0, rng });
    expect(longestRun(q.map((x) => x.rung))).toBe(DAILY_NEW_CAP);
  });
});

describe('[SES-C02] dueQuestions', () => {
  const cur = fixture(10);

  it('lists due reviews only, most overdue first, ties by id, without new items', () => {
    const progress = {
      [cid(3)]: dueProgress(cid(3), 1, 1),
      [cid(1)]: dueProgress(cid(1), 2, 5),
      [cid(2)]: dueProgress(cid(2), 3, 1),
      [cid(4)]: dueProgress(cid(4), 1, -2),
    };
    expect(dueQuestions({ curriculum: cur, progress, now: NOW })).toEqual([
      { itemId: cid(1), rung: 2 },
      { itemId: cid(2), rung: 3 },
      { itemId: cid(3), rung: 1 },
    ]);
  });

  it('is what buildSession puts first', () => {
    const progress = { [cid(1)]: dueProgress(cid(1), 2, 5) };
    const due = dueQuestions({ curriculum: cur, progress, now: NOW });
    const session = buildSession({ curriculum: cur, progress, now: NOW, introducedToday: 0 });
    expect(session).toContainEqual(due[0]);
    expect(session.length).toBeGreaterThan(due.length);
  });
});

describe('[SES-C01] session constants', () => {
  it('match the spec', () => {
    expect({
      DAILY_NEW_CAP: config.DAILY_NEW_CAP,
      SESSION_MAX_RUN: config.SESSION_MAX_RUN,
    }).toEqual({
      DAILY_NEW_CAP: 15,
      SESSION_MAX_RUN: 2,
    });
    expect(config).not.toHaveProperty('SESSION_ROUND_SIZE');
    expect(config).not.toHaveProperty('SESSION_REQUEUE_GAP');
    expect(config).not.toHaveProperty('SESSION_MAX_ASKS_PER_ITEM');
  });
});

describe('[SES-33, SES-C02] a place flagged for study', () => {
  const cur = fixture(30);
  const flagId = placeItemId('pc00');
  const HOUR = 3_600_000;
  // c00 is mastered (and not due), so its place is unlocked.
  const base = (): Record<string, ItemProgress> => ({
    [cid(0)]: { ...dueProgress(cid(0), 1, -9), l3PassDays: ['2026-03-01', '2026-03-02'] },
  });
  const flagged = (at: Date): Record<string, ItemProgress> => ({
    ...base(),
    [flagId]: flagNew(createProgress(flagId, at), at),
  });
  const ids = (qs: { itemId: string }[]) => qs.map((q) => q.itemId);

  it('is the one new item when there is room for one, with 20 others waiting', () => {
    const q = buildSession({
      curriculum: cur,
      progress: flagged(NOW),
      now: NOW,
      introducedToday: 14,
      dailyCap: 15,
      rng,
    });
    expect(q).toEqual([{ itemId: flagId, rung: 1 }]);
    expect(
      ids(
        buildSession({
          curriculum: cur,
          progress: base(),
          now: NOW,
          introducedToday: 14,
          dailyCap: 15,
          rng,
        }),
      ),
    ).not.toContain(flagId);
  });

  it('waits when the limit is used up, then leads the next day', () => {
    const progress = flagged(NOW);
    const used = buildSession({
      curriculum: cur,
      progress,
      now: NOW,
      introducedToday: 15,
      dailyCap: 15,
      rng,
    });
    expect(ids(used)).not.toContain(flagId);
    const next = new Date(NOW.getTime() + DAY);
    const tomorrow = buildSession({
      curriculum: cur,
      progress,
      now: next,
      introducedToday: 0,
      dailyCap: 15,
      rng,
    });
    expect(ids(tomorrow)).toContain(flagId);
    const news = tomorrow.filter(
      (q) =>
        !dueQuestions({ curriculum: cur, progress, now: next }).some((d) => d.itemId === q.itemId),
    );
    expect(news[0]).toEqual({ itemId: flagId, rung: 1 });
  });

  it('a studied place flagged at 10:00 is a due review at its current rung at 12:00, not before', () => {
    const tenAm = new Date('2026-03-10T10:00:00Z');
    const studied = applyAnswer(
      createProgress(flagId, tenAm),
      1,
      Rating.Good,
      new Date(tenAm.getTime() - 2 * DAY),
      '2026-03-08',
    );
    const missed = applyAnswer(studied, 1, Rating.Again, tenAm, '2026-03-10');
    const progress = { ...base(), [flagId]: missed };
    const input = {
      curriculum: cur,
      progress,
      now: new Date(tenAm.getTime() + 2 * HOUR),
      introducedToday: 15,
      dailyCap: 15,
      rng,
    };
    expect(buildSession(input)).toContainEqual({ itemId: flagId, rung: 1 });
    expect(ids(buildSession({ ...input, now: new Date(tenAm.getTime() + HOUR) }))).not.toContain(
      flagId,
    );
  });
});

describe('[SES-30, SES-07, SES-C02] name cards in a session', () => {
  const HOUR = 3_600_000;
  const cur = fixture(6);
  const nameId = (n: number) => nameItemId(`c${String(n).padStart(2, '0')}`);
  const masteredRow = (itemId: string, daysAgo = -9): ItemProgress => ({
    ...dueProgress(itemId, 1, daysAgo),
    l3PassDays: ['2026-03-01', '2026-03-02'],
  });
  /** `p` with its card last reviewed `ms` before NOW (and not due for a long while). */
  const reviewedAgo = (p: ItemProgress, ms: number): ItemProgress => ({
    ...p,
    cards: {
      ...p.cards,
      1: { ...p.cards[1]!, last_review: NOW.getTime() - ms, due: NOW.getTime() + 30 * DAY },
    },
  });
  const build = (
    progress: Record<string, ItemProgress>,
    extra: { dailyCap?: number; introducedToday?: number } = {},
  ) => buildSession({ curriculum: cur, progress, now: NOW, introducedToday: 0, rng, ...extra });
  const ids = (qs: { itemId: string }[]) => qs.map((q) => q.itemId);

  it('asks a due name card among the reviews, at rung 1', () => {
    const progress = { [cid(0)]: masteredRow(cid(0)), [nameId(0)]: dueProgress(nameId(0), 1, 1) };
    expect(dueQuestions({ curriculum: cur, progress, now: NOW })).toEqual([
      { itemId: nameId(0), rung: 1 },
    ]);
    expect(build(progress)).toContainEqual({ itemId: nameId(0), rung: 1 });
  });

  it('asks a new name card among the new items, counting it toward the daily limit', () => {
    const progress = { [cid(0)]: masteredRow(cid(0)) };
    // Two new countries sort before the name card, so a cap of 3 takes it and a cap of 2 does not.
    expect(build(progress, { dailyCap: 3 })).toContainEqual({ itemId: nameId(0), rung: 1 });
    expect(build(progress, { dailyCap: 3 })).toHaveLength(3);
    expect(ids(build(progress, { dailyCap: 2 }))).not.toContain(nameId(0));
    expect(build(progress, { dailyCap: 15, introducedToday: 14 })).toHaveLength(1);
    // An unmastered country has no name card to ask.
    expect(ids(build({}))).not.toContain(nameId(0));
  });

  it('asks only the first of a country and its name card, both due', () => {
    // The name card is the more overdue, so it comes first and its country is left out.
    const progress = {
      [cid(0)]: masteredRow(cid(0), 1),
      [nameId(0)]: dueProgress(nameId(0), 1, 2),
    };
    const q = ids(build(progress));
    expect(q).toContain(nameId(0));
    expect(q).not.toContain(cid(0));
    // And the other way round.
    const flipped = { [cid(0)]: masteredRow(cid(0), 2), [nameId(0)]: dueProgress(nameId(0), 1, 1) };
    expect(ids(build(flipped))).toContain(cid(0));
    expect(ids(build(flipped))).not.toContain(nameId(0));
  });

  it('leaves out a new name card whose country is asked as a review, without using up a slot', () => {
    const progress = { [cid(0)]: masteredRow(cid(0), 1) };
    // Without the partner rule the name card (band 4) would take the third slot, ahead of c00's place.
    const q = ids(build(progress, { dailyCap: 3 }));
    expect(q).toEqual([cid(0), cid(1), cid(2), placeItemId('pc00')]);
  });

  it.each([
    ['the country', 'its name card'],
    ['the name card', 'its country'],
  ])('holds %s back for 2 hours after %s was answered', (first) => {
    const country = masteredRow(cid(0), 1);
    const name = dueProgress(nameId(0), 1, 1);
    const progress =
      first === 'the country'
        ? { [cid(0)]: reviewedAgo(country, HOUR), [nameId(0)]: name }
        : { [cid(0)]: country, [nameId(0)]: reviewedAgo(name, HOUR) };
    const asked = ids(build(progress));
    expect(asked).not.toContain(first === 'the country' ? nameId(0) : cid(0));
    expect(ids(dueQuestions({ curriculum: cur, progress, now: NOW }))).not.toContain(
      first === 'the country' ? nameId(0) : cid(0),
    );
  });

  it('holds a new name card back for 2 hours after its country was answered, and releases it after', () => {
    const country = masteredRow(cid(0));
    expect(ids(build({ [cid(0)]: reviewedAgo(country, HOUR) }))).not.toContain(nameId(0));
    expect(ids(build({ [cid(0)]: reviewedAgo(country, 2 * HOUR) }))).toContain(nameId(0));
    expect(ids(build({ [cid(0)]: reviewedAgo(country, 2 * HOUR - 1) }))).not.toContain(nameId(0));
  });

  it('looks at any card of the partner for its last review', () => {
    const country = masteredRow(cid(0));
    const l3 = seedFromPlacement(cid(0), 'passed', NOW, localDayKey(NOW, 0));
    const recent = {
      ...country,
      cards: { ...country.cards, 3: { ...l3.cards[3]!, last_review: NOW.getTime() - HOUR } },
    };
    expect(ids(build({ [cid(0)]: recent }))).not.toContain(nameId(0));
  });

  it('counts a name question as a type of its own when breaking up runs', () => {
    // Three due name cards, the most overdue, then three due L1 countries.
    const progress: Record<string, ItemProgress> = {};
    for (const n of [0, 1, 2]) {
      progress[cid(n)] = masteredRow(cid(n));
      progress[nameId(n)] = dueProgress(nameId(n), 1, 10);
    }
    for (const n of [3, 4, 5]) progress[cid(n)] = dueProgress(cid(n), 1, 1);
    const q = build(progress, { dailyCap: 0 });
    expect(q).toHaveLength(6);
    const isName = q.map((x) => (x.itemId.startsWith('name:') ? 0 : 1));
    expect(isName.filter((n) => n === 0)).toHaveLength(3);
    expect(longestRun(isName)).toBe(2);
  });

  it('lets an L1 question and a name question sit side by side', () => {
    const progress: Record<string, ItemProgress> = {
      [cid(0)]: masteredRow(cid(0)),
      [cid(1)]: masteredRow(cid(1)),
      [nameId(0)]: dueProgress(nameId(0), 1, 3),
      [nameId(1)]: dueProgress(nameId(1), 1, 2),
      [cid(2)]: dueProgress(cid(2), 1, 1),
      [cid(3)]: dueProgress(cid(3), 1, 0.5),
    };
    const q = build(progress, { dailyCap: 0 });
    // The priority order is 2 names then 2 L1 countries: no run of 3, so it is kept as it is.
    expect(ids(q)).toEqual([nameId(0), nameId(1), cid(2), cid(3)]);
  });
});
