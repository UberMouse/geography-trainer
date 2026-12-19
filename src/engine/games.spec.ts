import { describe, expect, it } from 'vitest';
import { buildCurriculum, type Curriculum } from './curriculum';
import {
  FIVE_TAPS_MAX_POINTS,
  FIVE_TAPS_ROUNDS,
  GAME_DIFFICULTY_LEVELS,
  gameTotal,
  pickFiveTaps,
  pickHotColdTarget,
  roundPoints,
} from './games';
import { mulberry32 } from './rng';
import type { Country, Place, Region } from './types';
import realPlaces from '../../public/data/places.json';
import realCountries from '../../public/data/countries.topo.json';

const country = (id: string, places: number, hasRegions = false): Country => ({
  id,
  name: id,
  places,
  hasRegions,
  regions: [],
});
const place = (id: string, c: string, level: number, r: string | null = null): Place => ({
  id,
  name: id,
  country: c,
  region: r,
  lat: 0,
  lng: 0,
  type: 'city',
  level,
});

/** Three places at every level 1 to 8, in one country with a region. */
function fixture(): Curriculum {
  const places = [1, 2, 3, 4, 5, 6, 7, 8].flatMap((level) =>
    [0, 1, 2].map((i) => place(`l${level}p${i}`, 'a', level, 'a.r')),
  );
  const region: Region = { id: 'a.r', name: 'r', country: 'a', places: 8 };
  return buildCurriculum([country('a', places.length, true), country('b', 0)], [region], places);
}

function committed(): Curriculum {
  const geoms = (
    realCountries as unknown as {
      objects: { countries: { geometries: { id: string; properties: { hasRegions: boolean } }[] } };
    }
  ).objects.countries.geometries;
  const ps = realPlaces as unknown as Place[];
  const all = geoms.map((g) => country(g.id, 0, g.properties.hasRegions));
  const regionIds = new Map<string, string>();
  for (const p of ps) if (p.region) regionIds.set(p.region, p.country);
  const regions = [...regionIds].map(([id, c]): Region => ({
    id,
    name: id,
    country: c,
    places: 0,
  }));
  return buildCurriculum(all, regions, ps);
}

const levelOf = (cur: Curriculum, id: string) => cur.items.get(id)!.difficulty;

describe('[GAM-C01] the Five Taps constants', () => {
  it('pins the levels, the rounds and the maximum', () => {
    expect(GAME_DIFFICULTY_LEVELS).toEqual({ easy: [1, 2], medium: [3], hard: [4, 5, 6, 7, 8] });
    expect(FIVE_TAPS_ROUNDS).toEqual([
      { difficulty: 'easy', multiplier: 1 },
      { difficulty: 'easy', multiplier: 1 },
      { difficulty: 'medium', multiplier: 2 },
      { difficulty: 'hard', multiplier: 3 },
      { difficulty: 'hard', multiplier: 3 },
    ]);
    expect(FIVE_TAPS_MAX_POINTS).toBe(
      100 * FIVE_TAPS_ROUNDS.reduce((sum, r) => sum + r.multiplier, 0),
    );
  });

  it('[GAM-02] finds each difficulty with more places in the committed data than a game asks of it', () => {
    const cur = committed();
    const places = [...cur.items.values()].filter((i) => i.tier === 'place');
    for (const difficulty of ['easy', 'medium', 'hard'] as const) {
      const asked = FIVE_TAPS_ROUNDS.filter((r) => r.difficulty === difficulty).length;
      const n = places.filter((i) =>
        GAME_DIFFICULTY_LEVELS[difficulty].includes(i.difficulty),
      ).length;
      expect(n, difficulty).toBeGreaterThan(asked);
    }
  });
});

describe('[GAM-02, GAM-C02] pickFiveTaps', () => {
  const cur = fixture();

  it('draws a place per round of the round difficulty, with the round multiplier', () => {
    const game = pickFiveTaps(cur, mulberry32(7));
    expect(game).toHaveLength(5);
    game.forEach((round, i) => {
      const { difficulty, multiplier } = FIVE_TAPS_ROUNDS[i]!;
      expect(round.difficulty).toBe(difficulty);
      expect(round.multiplier).toBe(multiplier);
      expect(GAME_DIFFICULTY_LEVELS[difficulty]).toContain(levelOf(cur, round.itemId));
    });
  });

  it('never asks a country or a region, and no place twice', () => {
    for (let seed = 0; seed < 50; seed++) {
      const ids = pickFiveTaps(cur, mulberry32(seed)).map((r) => r.itemId);
      expect(new Set(ids).size).toBe(5);
      for (const id of ids) expect(cur.items.get(id)!.tier).toBe('place');
    }
  });

  it('is the same game for the same draws, and takes one rng() call per round', () => {
    expect(pickFiveTaps(cur, mulberry32(3))).toEqual(pickFiveTaps(cur, mulberry32(3)));
    let calls = 0;
    pickFiveTaps(cur, () => {
      calls++;
      return 0;
    });
    expect(calls).toBe(5);
  });

  it('picks pool[floor(rng * length)] from the places in items order, skipping those drawn', () => {
    // Easy places in items order: l1p0 l1p1 l1p2 l2p0 l2p1 l2p2 (6). 0 takes the first, then the next.
    const first = pickFiveTaps(cur, () => 0).map((r) => r.itemId);
    expect(first.slice(0, 2)).toEqual(['place:l1p0', 'place:l1p1']);
    // 0.999 takes the last of each pool, then the last remaining.
    const last = pickFiveTaps(cur, () => 0.999).map((r) => r.itemId);
    expect(last.slice(0, 2)).toEqual(['place:l2p2', 'place:l2p1']);
    expect(last[2]).toBe('place:l3p2');
  });

  it('can draw every place of a difficulty (none is shut out)', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 300; seed++)
      pickFiveTaps(cur, mulberry32(seed)).forEach((r) => seen.add(r.itemId));
    for (let level = 1; level <= 8; level++)
      for (let i = 0; i < 3; i++) expect(seen.has(`place:l${level}p${i}`)).toBe(true);
  });

  it('draws from the committed data', () => {
    const real = committed();
    const game = pickFiveTaps(real, mulberry32(11));
    game.forEach((round, i) => {
      expect(real.items.get(round.itemId)!.tier).toBe('place');
      expect(GAME_DIFFICULTY_LEVELS[FIVE_TAPS_ROUNDS[i]!.difficulty]).toContain(
        levelOf(real, round.itemId),
      );
    });
  });

  it('throws when a pool is empty', () => {
    const only = buildCurriculum([country('a', 1)], [], [place('p', 'a', 1)]);
    expect(() => pickFiveTaps(only, mulberry32(1))).toThrow(Error);
  });
});

describe('[GAM-04, GAM-C02] roundPoints', () => {
  it.each([
    [1, 100, 100],
    [2, 81, 81],
    [3, 81, 162],
    [4, 0, 0],
    [5, 100, 300],
  ])('round %i scoring %i is %i points', (round, score, points) => {
    expect(roundPoints(score, FIVE_TAPS_ROUNDS[round - 1]!.multiplier)).toBe(points);
  });
});

describe('[GAM-05, GAM-C02] gameTotal', () => {
  it.each([
    [[100, 100, 100, 100, 100], 1000],
    [[81, 90, 50, 20, 0], 331],
    [[0, 0, 0, 0, 0], 0],
  ])('rounds scoring %j total %i', (scores, total) => {
    const points = scores.map((s, i) => roundPoints(s, FIVE_TAPS_ROUNDS[i]!.multiplier));
    expect(gameTotal(points)).toBe(total);
  });
});

describe('[GAM-10, GAM-C06] pickHotColdTarget', () => {
  const ids = ['country:a', 'country:b', 'country:c', 'country:d'];

  it('is ids[floor(rng() * length)], from one rng() call', () => {
    let calls = 0;
    const rng = () => {
      calls++;
      return 0.6;
    };
    expect(pickHotColdTarget(ids, rng)).toBe('country:c');
    expect(calls).toBe(1);
  });

  it('can pick the first and the last', () => {
    expect(pickHotColdTarget(ids, () => 0)).toBe('country:a');
    expect(pickHotColdTarget(ids, () => 0.999999)).toBe('country:d');
  });

  it('hides the same country for the same seed, and every one is reachable', () => {
    expect(pickHotColdTarget(ids, mulberry32(5))).toBe(pickHotColdTarget(ids, mulberry32(5)));
    const seen = new Set<string>();
    for (let seed = 0; seed < 100; seed++) seen.add(pickHotColdTarget(ids, mulberry32(seed)));
    expect([...seen].sort()).toEqual(ids);
  });

  it('throws when there is nothing to hide', () => {
    expect(() => pickHotColdTarget([], () => 0)).toThrow(Error);
  });
});
