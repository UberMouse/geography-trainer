import { Rating } from 'ts-fsrs';
import { describe, expect, it } from 'vitest';
import { DAILY_NEW_CAP } from './config';
import { buildCurriculum } from './curriculum';
import { buildSession, dueQuestions } from './session';
import {
  applyAnswer,
  applyNameAnswer,
  createProgress,
  localDayKey,
  type ItemProgress,
} from './srs';
import { introducedToday, todayNumbers } from './today';
import type { Country, Place } from './types';

const DAY = 86_400_000;

const countries: Country[] = Array.from({ length: 20 }, (_, i) => ({
  id: `c${i}`,
  name: `c${i}`,
  places: 1,
  hasRegions: false,
  regions: [],
}));
const places: Place[] = countries.map((c) => ({
  id: `p${c.id}`,
  name: c.id,
  country: c.id,
  region: null,
  lat: 0,
  lng: 0,
  type: 'city',
  level: 1,
}));
const cur = buildCurriculum(countries, [], places);
const cid = (i: number) => `country:c${i}`;

/** `itemId` answered Good once at `at`. */
function answered(itemId: string, at: Date): ItemProgress {
  return applyAnswer(createProgress(itemId, at), 1, Rating.Good, at, localDayKey(at, 0));
}

/** Passed L3 on two different days: mastered. */
function mastered(itemId: string, start: Date): ItemProgress {
  let p = createProgress(itemId, start);
  for (let day = 0; day < 40 && p.l3PassDays.length < 2; day++) {
    const now = new Date(start.getTime() + day * DAY);
    p = applyAnswer(p, p.rung, Rating.Good, now, localDayKey(now, 0));
  }
  expect(p.l3PassDays.length).toBe(2);
  return p;
}

describe('today', () => {
  const NOW = new Date('2026-03-10T12:00:00Z');

  it('[SES-09] has nothing done and a full-cap session on a fresh state', () => {
    expect(introducedToday(cur, {}, NOW, 0)).toBe(0);
    expect(todayNumbers(cur, {}, NOW, 0)).toEqual({
      due: 0,
      newToday: 0,
      dailyCap: DAILY_NEW_CAP,
      learning: 0,
      learned: 0,
      sessionLength: DAILY_NEW_CAP,
    });
  });

  it('[SES-08, SES-C03] counts newToday by local day: a non-zero offset moves the day boundary', () => {
    const at = new Date('2026-03-10T20:00:00Z');
    const progress = { [cid(0)]: answered(cid(0), at), [cid(1)]: answered(cid(1), at) };
    // UTC: 23:00Z on the 10th is the same day as 20:00Z.
    expect(introducedToday(cur, progress, new Date('2026-03-10T23:00:00Z'), 0)).toBe(2);
    // +720: the answers were 08:00 on the 11th. 23:00Z is 11:00 on the 11th (same day); 11:59Z is
    // 23:59 on the 10th (the day before).
    expect(introducedToday(cur, progress, new Date('2026-03-10T23:00:00Z'), 720)).toBe(2);
    expect(introducedToday(cur, progress, new Date('2026-03-10T11:59:00Z'), 720)).toBe(0);
    // -720: the answers were 08:00 on the 10th. 03:00Z on the 11th is 15:00 on the 10th (same day);
    // 13:00Z on the 11th is 01:00 on the 11th (the next day).
    expect(introducedToday(cur, progress, new Date('2026-03-11T03:00:00Z'), -720)).toBe(2);
    expect(introducedToday(cur, progress, new Date('2026-03-11T13:00:00Z'), -720)).toBe(0);
  });

  it('[SES-09, SES-C03] feeds the same introducedToday into the session length', () => {
    const progress: Record<string, ItemProgress> = {};
    for (let i = 0; i < 4; i++)
      progress[cid(i)] = answered(cid(i), new Date(NOW.getTime() - 60_000));
    const t = todayNumbers(cur, progress, NOW, 0);
    expect(t.newToday).toBe(4);
    expect(t.due).toBe(0); // answered a minute ago: not due for 2 hours
    expect(t.sessionLength).toBe(
      buildSession({ curriculum: cur, progress, now: NOW, introducedToday: 4 }).length,
    );
    expect(t.sessionLength).toBe(DAILY_NEW_CAP - 4);
  });

  it('[SES-09] does not count an item answered under 2 hours ago as due, though its card is', () => {
    const anHourAgo = new Date(NOW.getTime() - 3_600_000);
    const missed = applyAnswer(
      createProgress(cid(0), anHourAgo),
      1,
      Rating.Again,
      anHourAgo,
      localDayKey(anHourAgo, 0),
    );
    expect(missed.cards[1]!.due).toBeLessThan(NOW.getTime());
    const progress = { [cid(0)]: missed };
    const t = todayNumbers(cur, progress, NOW, 0);
    expect(t.due).toBe(0);
    expect(t.sessionLength).toBe(DAILY_NEW_CAP - 1);
    const later = todayNumbers(cur, progress, new Date(anHourAgo.getTime() + 7_200_000), 0);
    expect(later.due).toBe(1);
    expect(later.sessionLength).toBe(DAILY_NEW_CAP);
  });

  it('[SES-09] counts due reviews, and learning versus learned', () => {
    const later = new Date(NOW.getTime() + 2 * DAY);
    const progress = {
      [cid(0)]: answered(cid(0), NOW),
      [cid(1)]: mastered(cid(1), new Date(NOW.getTime() - 30 * DAY)),
      [cid(2)]: createProgress(cid(2), NOW),
    };
    const t = todayNumbers(cur, progress, later, 0, 5);
    expect(t.learning).toBe(1);
    expect(t.learned).toBe(1);
    expect(t.dailyCap).toBe(5);
    expect(t.due).toBeGreaterThanOrEqual(1);
    expect(t.newToday).toBe(0);
  });

  it('[SES-09, GRD-28] counts a relearning item as learning, not learned', () => {
    const later = new Date(NOW.getTime() + 2 * DAY);
    const progress = {
      [cid(0)]: mastered(cid(0), new Date(NOW.getTime() - 30 * DAY)),
      [cid(1)]: { ...mastered(cid(1), new Date(NOW.getTime() - 30 * DAY)), l3Relearn: true },
    };
    const t = todayNumbers(cur, progress, later, 0, 5);
    expect(t.learned).toBe(1);
    expect(t.learning).toBe(1);
  });

  it('[SES-09, SES-C03] ignores progress rows for ids outside the curriculum', () => {
    const progress = {
      'region:gone': answered('region:gone', NOW),
      'place:x': mastered('place:x', NOW),
    };
    expect(introducedToday(cur, progress, NOW, 0)).toBe(0);
    expect(todayNumbers(cur, progress, NOW, 0)).toMatchObject({
      due: 0,
      newToday: 0,
      learning: 0,
      learned: 0,
    });
  });
});

describe('[SES-09] today across tiers', () => {
  const NOW = new Date('2026-03-10T12:00:00Z');
  const cs: Country[] = [
    { id: 'rc', name: 'rc', places: 2, hasRegions: true, regions: [] },
    ...[0, 1, 2].map((i) => ({
      id: `s${i}`,
      name: `s${i}`,
      places: 1,
      hasRegions: false,
      regions: [],
    })),
  ];
  const place = (id: string, country: string, region: string | null): Place => ({
    id,
    name: id,
    country,
    region,
    lat: 0,
    lng: 0,
    type: 'city',
    level: 1,
  });
  const ps = [
    place('pa', 'rc', 'rc.a'),
    place('pb', 'rc', 'rc.a'),
    ...[0, 1, 2].map((i) => place(`ps${i}`, `s${i}`, null)),
  ];
  const tiered = buildCurriculum(cs, [{ id: 'rc.a', country: 'rc' }], ps);
  const justNow = new Date(NOW.getTime() - 60_000);
  const progress = {
    'country:rc': mastered('country:rc', new Date(NOW.getTime() - 30 * DAY)),
    'region:rc.a': answered('region:rc.a', justNow),
  };

  it('counts a mastered country as learned and its new region toward newToday', () => {
    const t = todayNumbers(tiered, progress, NOW, 0);
    expect(t.learned).toBe(1);
    expect(t.learning).toBe(1);
    expect(t.newToday).toBe(1);
  });

  it('shares the daily cap between tiers', () => {
    const capped = todayNumbers(tiered, progress, NOW, 0, 1);
    expect(capped.newToday).toBe(1);
    expect(capped.sessionLength).toBe(
      buildSession({ curriculum: tiered, progress, now: NOW, introducedToday: 1, dailyCap: 1 })
        .length,
    );
    const roomy = todayNumbers(tiered, progress, NOW, 0, 4);
    expect(roomy.sessionLength).toBeGreaterThan(capped.sessionLength);
  });
});

describe("[SES-09, SES-C03] name cards in today's numbers", () => {
  const NOW = new Date('2026-03-10T12:00:00Z');
  const later = new Date(NOW.getTime() + 30 * DAY);
  // c0 is mastered long ago, so its name card is open; the card was answered once on NOW.
  const nameCard = applyNameAnswer(createProgress('name:c0', NOW), Rating.Good, NOW);
  // Mastered, last answered 30 days ago and not due for 100 more, so neither a review nor held by the 2-hour gap.
  const old = answered(cid(0), new Date(NOW.getTime() - 30 * DAY));
  const base = {
    [cid(0)]: {
      ...old,
      l3PassDays: ['2026-01-01', '2026-01-02'],
      cards: { 1: { ...old.cards[1]!, due: NOW.getTime() + 100 * DAY } },
    },
  };

  it('counts a new name card in the session length, and none as learning or learned', () => {
    const t = todayNumbers(cur, base, NOW, 0, 40);
    expect(t.learned).toBe(1);
    expect(t.learning).toBe(0);
    // The cap is wide, so the new name card is in the session, and counted in its length.
    const session = buildSession({
      curriculum: cur,
      progress: base,
      now: NOW,
      introducedToday: 0,
      dailyCap: 40,
    });
    expect(session.map((q) => q.itemId)).toContain('name:c0');
    expect(t.sessionLength).toBe(session.length);
  });

  it('[SES-09, SES-C03] counts a country and its name card both due once, as a session asks only one', () => {
    const at = new Date(NOW.getTime() - 30 * DAY);
    const country = { ...answered(cid(0), at), l3PassDays: ['2026-01-01', '2026-01-02'] };
    const progress = {
      [cid(0)]: country,
      'name:c0': applyNameAnswer(createProgress('name:c0', at), Rating.Good, at),
    };
    const t = todayNumbers(cur, progress, NOW, 0, 0);
    expect(
      dueQuestions({ curriculum: cur, progress, now: NOW })
        .map((q) => q.itemId)
        .sort(),
    ).toEqual([cid(0), 'name:c0']);
    expect(t.due).toBe(1);
    const session = buildSession({
      curriculum: cur,
      progress,
      now: NOW,
      introducedToday: 0,
      dailyCap: 0,
    });
    expect(session).toHaveLength(t.due);
  });

  it('counts an answered name card as introduced today, never learning or learned, and due when it is', () => {
    const progress = { ...base, 'name:c0': nameCard };
    const same = todayNumbers(cur, progress, NOW, 0, 5);
    expect(same.newToday).toBe(1);
    expect(same.learning).toBe(0);
    expect(same.learned).toBe(1);
    const dueBefore = todayNumbers(cur, base, later, 0, 5).due;
    const due = todayNumbers(cur, progress, later, 0, 5);
    expect(due.newToday).toBe(0);
    expect(due.due).toBe(dueBefore + 1);
    expect(due.learning).toBe(0);
    expect(due.learned).toBe(1);
  });
});
