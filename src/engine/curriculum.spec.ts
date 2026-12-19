import { describe, expect, it } from 'vitest';
import { Rating, type Grade } from 'ts-fsrs';
import {
  bandDifficulty,
  buildCurriculum,
  countryGate,
  curriculumRegions,
  gateOpen,
  countryItemId,
  isEarlyCountry,
  isNameItemId,
  itemKey,
  itemState,
  itemStates,
  itemTier,
  nameCountryId,
  nameItemId,
  placeItemId,
  regionCountryKey,
  regionItemId,
  regionsWithPlaces,
  masteredCountryCount,
  masteredShare,
  newItems,
  subtreeProgress,
  tierCounts,
  unlockedBy,
  unlockedItems,
  type Curriculum,
  type CurriculumItem,
} from './curriculum';
import realPlaces from '../../public/data/places.json';
import realCountries from '../../public/data/countries.topo.json';
import {
  DEEPER_TIER_ORDER_OFFSET,
  DIFFICULTY_LEVELS,
  DIFFICULTY_MEAN_LEVEL_WEIGHT,
  GATE_EARLY_COUNTRIES,
  GATE_WAVE1_MASTERED_COUNTRIES,
  GATE_WAVE1_MIN_PLACES,
  GATE_WAVE2_MASTERED_COUNTRIES,
  REGIONS_TIER_MIN_PLACES,
  REGIONS_TIER_MIN_REGIONS,
} from './config';
import {
  applyAnswer,
  applyNameAnswer,
  createProgress,
  flagNew,
  isMastered,
  localDayKey,
  seedFromPlacement,
  type ItemProgress,
} from './srs';
import type { Country, Place, Region } from './types';
import { earlyCountries, gateFillers, withFillersMastered } from './gateFixtures';

const T0 = new Date('2026-03-01T00:00:00Z');
const DAY = 86_400_000;

/** An item that has passed L3 on two different days. */
function mastered(itemId: string): ItemProgress {
  let p = createProgress(itemId, T0);
  for (let day = 0; day < 40 && p.l3PassDays.length < 2; day++) {
    const now = new Date(T0.getTime() + day * DAY);
    p = applyAnswer(p, p.rung, Rating.Good, now, localDayKey(now, 0));
  }
  expect(p.l3PassDays.length).toBeGreaterThanOrEqual(2);
  return p;
}

/** Two counted misses at the item's rung, on days 50 and 51: at the top rung, a lapse. */
function lapse(p: ItemProgress): ItemProgress {
  for (const day of [50, 51])
    p = applyAnswer(p, p.rung, Rating.Again, new Date(T0.getTime() + day * DAY), 'later');
  return p;
}

const country = (id: string, places: number, hasRegions: boolean): Country => ({
  id,
  name: id,
  places,
  hasRegions,
  regions: [],
});
const region = (id: string, c: string, places: number): Region => ({
  id,
  name: id,
  country: c,
  places,
});
const place = (id: string, c: string, r: string | null, level: number, type = 'city'): Place => ({
  id,
  name: id,
  country: c,
  region: r,
  lat: 0,
  lng: 0,
  type,
  level,
});

/** France (whose Crozet holds no place), Germany and Tuvalu, plus `fillers` (placeless countries,
 * see `gateFillers`). With fewer than GATE_EARLY_COUNTRIES countries holding places, all three are
 * early (CUR-21). */
function fixture(fillers: readonly Country[] = []): Curriculum {
  return buildCurriculum(
    [
      country('france', 3, true),
      country('germany', 2, true),
      country('tuvalu', 1, false),
      ...fillers,
    ],
    [
      region('france.bretagne', 'france', 2),
      region('france.corse', 'france', 1),
      region('france.crozet', 'france', 0),
      region('germany.bayern', 'germany', 2),
    ],
    [
      place('rennes', 'france', 'france.bretagne', 2, 'city'),
      place('brest', 'france', 'france.bretagne', 3, 'monument'),
      place('ajaccio', 'france', 'france.corse', 4, 'capital'),
      place('munich', 'germany', 'germany.bayern', 1, 'city'),
      place('nuremberg', 'germany', 'germany.bayern', 2, 'city'),
      place('funafuti', 'tuvalu', null, 3, 'capital'),
    ],
  );
}

const ids = (items: { id: string }[]) => items.map((i) => i.id);

/** Enough placeless countries to open every gate (CUR-21) once they are all mastered. */
const FILLERS = gateFillers();
/** The fixture with FILLERS in it, so that `opened` can open every gate. */
const gated = () => fixture(FILLERS);
/** `progress` with every filler country mastered: every gate of `gated()` is open. */
const opened = (progress: Readonly<Record<string, ItemProgress>>) =>
  withFillersMastered(progress, mastered('country:filler'), FILLERS);

describe('buildCurriculum', () => {
  it('[CUR-03, CUR-C04] namespaces ids and wires country -> region -> place, or country -> place', () => {
    const c = fixture();
    expect(c.items.get('country:france')!.children).toEqual([
      'region:france.bretagne',
      'region:france.corse',
      'region:france.crozet',
    ]);
    expect(c.items.get('region:france.bretagne')!.children).toEqual([
      'place:rennes',
      'place:brest',
    ]);
    expect(c.items.get('region:france.crozet')!.children).toEqual([]);
    expect(c.items.get('country:tuvalu')!.children).toEqual(['place:funafuti']);
    expect(c.items.get('place:funafuti')!.parent).toBe('country:tuvalu');
    expect(c.items.get('place:rennes')!.parent).toBe('region:france.bretagne');
    expect(c.items.get('country:france')!.parent).toBeNull();
  });

  it('[CUR-05, CUR-C04] keeps ids of different tiers from colliding', () => {
    const c = buildCurriculum([country('x', 1, false)], [], [place('x', 'x', null, 1)]);
    // The country and the place, and the country's name card (CUR-C09).
    expect(c.items.size).toBe(3);
  });

  it("[CUR-20, CUR-C03] bands countries among countries and regions among their country's, and counts places per country", () => {
    const c = fixture();
    expect(c.items.get('place:brest')!.difficulty).toBe(3);
    // germany (2 places, mean 1.5), france (3, mean 3), tuvalu (1, mean 3): bands 1, 3, 6 of 8.
    expect(c.items.get('country:germany')!.difficulty).toBe(1);
    expect(c.items.get('country:france')!.difficulty).toBe(3);
    expect(c.items.get('country:tuvalu')!.difficulty).toBe(6);
    // bretagne (2, mean 2.5) before corse (1, mean 4) within france; bayern alone in germany.
    expect(c.items.get('region:france.bretagne')!.difficulty).toBe(1);
    expect(c.items.get('region:france.corse')!.difficulty).toBe(5);
    expect(c.items.get('region:germany.bayern')!.difficulty).toBe(1);
    // crozet holds no place: no rank, and the hardest band.
    expect(c.items.get('region:france.crozet')!.difficulty).toBe(DIFFICULTY_LEVELS);
    expect(c.countryPlaceCount.get('country:france')).toBe(3);
  });

  it('[CUR-07] gives a country and a region the spherical mean of its places as its centre', () => {
    const c = buildCurriculum(
      [country('fiji', 2, false)],
      [],
      [
        { ...place('a', 'fiji', null, 1), lng: 179, lat: -17 },
        { ...place('b', 'fiji', null, 1), lng: -179, lat: -17 },
      ],
    );
    const [lng, lat] = c.items.get('country:fiji')!.center!;
    // Across the antimeridian: 180, not 0.
    expect(Math.abs(Math.abs(lng) - 180)).toBeLessThan(1e-6);
    expect(lat).toBeCloseTo(-17, 1);
    expect(c.items.get('place:a')!.center).toEqual([179, -17]);
    expect(fixture().items.get('region:france.crozet')!.center).toBeNull();
  });

  it('[CUR-03, CUR-07, CUR-20, CUR-C03, CUR-C05] keeps a region with no places, in the order passed, with no children, no centre and band 8', () => {
    const c = buildCurriculum(
      [country('france', 1, true), country('tuvalu', 1, false)],
      [region('france.empty', 'france', 0), region('france.a', 'france', 1)],
      [place('p', 'france', 'france.a', 1), place('q', 'tuvalu', null, 2)],
    );
    expect(c.items.get('region:france.empty')).toMatchObject({
      tier: 'region',
      parent: 'country:france',
      children: [],
      center: null,
      difficulty: DIFFICULTY_LEVELS,
    });
    expect(c.items.get('country:france')!.children).toEqual([
      'region:france.empty',
      'region:france.a',
    ]);
    expect(c.items.get('region:france.a')!.difficulty).toBe(1);
    expect(c.items.get('country:tuvalu')!.children).toEqual(['place:q']);
    // Two countries, two regions, two places, then two name cards (CUR-C09).
    expect(c.items.size).toBe(8);
  });

  it('[CUR-06, CUR-C05] throws on a place with an unknown country or a missing region', () => {
    const cs = [country('france', 1, true)];
    const rs = [region('france.a', 'france', 1)];
    expect(() => buildCurriculum(cs, rs, [place('p', 'spain', null, 1)])).toThrow(
      /unknown country/,
    );
    expect(() => buildCurriculum(cs, rs, [place('p', 'france', null, 1)])).toThrow(/region/);
    expect(() => buildCurriculum(cs, rs, [place('p', 'france', 'france.zzz', 1)])).toThrow(
      /region/,
    );
  });

  it('[CUR-06] throws on a place whose region belongs to another country', () => {
    const cs = [country('france', 1, true), country('germany', 1, true)];
    const rs = [region('france.a', 'france', 1), region('germany.bayern', 'germany', 1)];
    expect(() => buildCurriculum(cs, rs, [place('p', 'france', 'germany.bayern', 1)])).toThrow(
      /p.*germany\.bayern.*france/,
    );
  });
});

describe('[CUR-06] buildCurriculum duplicates', () => {
  it('throws on a duplicate country id', () => {
    expect(() => buildCurriculum([country('x', 0, false), country('x', 0, false)], [], [])).toThrow(
      /Duplicate country/,
    );
  });

  it('throws on a duplicate region id', () => {
    const cs = [country('x', 0, true)];
    expect(() => buildCurriculum(cs, [region('x.a', 'x', 0), region('x.a', 'x', 0)], [])).toThrow(
      /Duplicate region/,
    );
  });

  it('throws on a duplicate place id', () => {
    const cs = [country('x', 2, false)];
    expect(() =>
      buildCurriculum(cs, [], [place('p', 'x', null, 1), place('p', 'x', null, 2)]),
    ).toThrow(/Duplicate place/);
  });
});

describe('unlockedItems', () => {
  it('[CUR-01, CUR-C06] unlocks every country and nothing else at the start', () => {
    expect(ids(unlockedItems(fixture(), {}))).toEqual([
      'country:france',
      'country:germany',
      'country:tuvalu',
    ]);
  });

  it("[CUR-08] mastering France unlocks its regions but not Germany's", () => {
    const got = ids(
      unlockedItems(gated(), opened({ 'country:france': mastered('country:france') })),
    );
    expect(got).toContain('region:france.bretagne');
    expect(got).toContain('region:france.corse');
    expect(got).not.toContain('region:france.crozet');
    expect(got).not.toContain('region:germany.bayern');
    expect(got).not.toContain('place:rennes');
  });

  it('[CUR-10] does not unlock children of an item that is in progress but not mastered', () => {
    const got = ids(
      unlockedItems(fixture(), { 'country:france': createProgress('country:france', T0) }),
    );
    expect(got).not.toContain('region:france.bretagne');
  });

  it('[CUR-08] mastering a country with no regions tier unlocks its places', () => {
    const got = ids(
      unlockedItems(gated(), opened({ 'country:tuvalu': mastered('country:tuvalu') })),
    );
    expect(got).toContain('place:funafuti');
  });

  it('[CUR-09] mastering a region unlocks its places', () => {
    const got = ids(
      unlockedItems(fixture(), {
        'country:france': mastered('country:france'),
        'region:france.bretagne': mastered('region:france.bretagne'),
      }),
    );
    expect(got).toContain('place:rennes');
    expect(got).toContain('place:brest');
    expect(got).not.toContain('place:ajaccio');
  });

  it('[CUR-11] keeps children unlocked after a lapse on the mastered parent', () => {
    let p = mastered('country:tuvalu');
    p = lapse(p);
    expect(p.inL3Lapse).toBe(true);
    expect(ids(unlockedItems(gated(), opened({ 'country:tuvalu': p })))).toContain(
      'place:funafuti',
    );
    expect(itemState(gated(), opened({ 'country:tuvalu': p }), 'country:tuvalu')).toBe('learning');
    for (const day of [60, 61])
      p = applyAnswer(p, p.rung, Rating.Good, new Date(T0.getTime() + day * DAY), 'later');
    expect(p.rung).toBe(3);
    expect(itemState(gated(), opened({ 'country:tuvalu': p }), 'country:tuvalu')).toBe('learning');
    p = applyAnswer(p, 3, Rating.Good, new Date(T0.getTime() + 62 * DAY), 'later');
    expect(itemState(gated(), opened({ 'country:tuvalu': p }), 'country:tuvalu')).toBe('mastered');
  });

  it('[CUR-12] filters places by type but never countries or regions', () => {
    const progress = {
      'country:france': mastered('country:france'),
      'region:france.bretagne': mastered('region:france.bretagne'),
    };
    const got = ids(unlockedItems(fixture(), progress, { placeTypes: new Set(['monument']) }));
    expect(got).toContain('place:brest');
    expect(got).not.toContain('place:rennes');
    expect(got).toContain('country:germany');
    expect(got).toContain('region:france.bretagne');
    expect(ids(unlockedItems(fixture(), progress, { placeTypes: new Set() }))).not.toContain(
      'place:brest',
    );
  });
});

describe('[CUR-12] place-type filter and regions', () => {
  const cur = buildCurriculum(
    [country('france', 3, true), ...FILLERS],
    [region('france.isles', 'france', 1), region('france.towns', 'france', 2)],
    [
      place('i1', 'france', 'france.isles', 2, 'island'),
      place('t1', 'france', 'france.towns', 2, 'island'),
      place('t2', 'france', 'france.towns', 3, 'city'),
    ],
  );
  const progress = opened({ 'country:france': mastered('country:france') });
  const city = { placeTypes: new Set(['city']) };

  it('hides a region with no place of the chosen types, keeps one with a match', () => {
    for (const got of [
      ids(unlockedItems(cur, progress, city)),
      ids(newItems(cur, progress, city)),
    ]) {
      expect(got).not.toContain('region:france.isles');
      expect(got).toContain('region:france.towns');
    }
  });

  it('shows both regions with no filter', () => {
    const got = ids(unlockedItems(cur, progress));
    expect(got).toContain('region:france.isles');
    expect(got).toContain('region:france.towns');
  });
});

describe('newItems', () => {
  it('[CUR-18] excludes items that have been answered', () => {
    const progress = {
      'country:france': applyAnswer(
        createProgress('country:france', T0),
        1,
        Rating.Good,
        T0,
        localDayKey(T0, 0),
      ),
    };
    expect(ids(newItems(fixture(), progress))).not.toContain('country:france');
  });

  it('[CUR-18, CUR-C06] keeps unanswered progress as new: a placement seed without a pass', () => {
    const progress = {
      'country:france': seedFromPlacement('country:france', 'untestedAtOrBelow', T0, '2026-03-01'),
      'country:germany': seedFromPlacement('country:germany', 'passed', T0, '2026-03-01'),
    };
    const got = ids(newItems(fixture(), progress));
    expect(got).toContain('country:france');
    expect(got).not.toContain('country:germany');
  });

  it('[CUR-19, CUR-C06] orders by difficulty, then country place count descending, then id', () => {
    const c = buildCurriculum(
      [country('a', 1, false), country('c', 3, false), country('b', 3, false)],
      [],
      [
        place('pa', 'a', null, 2),
        place('pb1', 'b', null, 2),
        place('pb2', 'b', null, 5),
        place('pb3', 'b', null, 5),
        place('pc1', 'c', null, 2),
        place('pc2', 'c', null, 5),
        place('pc3', 'c', null, 5),
      ],
    );
    // b and c (3 places, mean 4) rank before a (1 place, mean 2), b before c by id (c is inserted
    // first, so only the id key can put b ahead).
    expect(ids(newItems(c, {}))).toEqual(['country:b', 'country:c', 'country:a']);
  });

  describe('[CUR-27, CUR-C06] a place flagged for study', () => {
    const unlocked = {
      'country:france': mastered('country:france'),
      'region:france.bretagne': mastered('region:france.bretagne'),
    };
    const flagged = (id: string, at: number) =>
      flagNew(createProgress(id, T0), new Date(T0.getTime() + at));

    it('comes before every other new item, the latest flag first, ties by id', () => {
      const plain = ids(newItems(fixture(), unlocked));
      expect(plain.indexOf('country:germany')).toBeLessThan(plain.indexOf('place:brest'));
      const progress = {
        ...unlocked,
        'place:brest': flagged('place:brest', 10),
        'place:rennes': flagged('place:rennes', 20),
      };
      expect(ids(newItems(fixture(), progress)).slice(0, 2)).toEqual([
        'place:rennes',
        'place:brest',
      ]);
      // Flag brest again later: it leads.
      const again = { ...progress, 'place:brest': flagged('place:brest', 30) };
      expect(ids(newItems(fixture(), again)).slice(0, 2)).toEqual(['place:brest', 'place:rennes']);
      // The same time: by id.
      const tied = {
        ...unlocked,
        'place:rennes': flagged('place:rennes', 5),
        'place:brest': flagged('place:brest', 5),
      };
      expect(ids(newItems(fixture(), tied)).slice(0, 2)).toEqual(['place:brest', 'place:rennes']);
      // The rest keep their order.
      expect(ids(newItems(fixture(), progress)).slice(2)).toEqual(
        plain.filter((id) => id !== 'place:brest' && id !== 'place:rennes'),
      );
    });

    it('neither unlocks nor introduces: a locked flagged place is no new item', () => {
      const got = ids(newItems(fixture(), { 'place:brest': flagged('place:brest', 10) }));
      expect(got).not.toContain('place:brest');
    });

    it('orders nothing once the place is answered', () => {
      const answered = applyAnswer(
        flagged('place:brest', 10),
        1,
        Rating.Good,
        T0,
        localDayKey(T0, 0),
      );
      expect(answered.flaggedAt).toBe(T0.getTime() + 10);
      const got = ids(newItems(fixture(), { ...unlocked, 'place:brest': answered }));
      expect(got).not.toContain('place:brest');
    });
  });

  it('[CUR-12] applies the place-type filter to unlocked places', () => {
    const progress = {
      'country:france': mastered('country:france'),
      'region:france.bretagne': mastered('region:france.bretagne'),
    };
    const got = ids(newItems(fixture(), progress, { placeTypes: new Set(['monument']) }));
    expect(got).toContain('place:brest');
    expect(got).not.toContain('place:rennes');
  });

  it('[CUR-19] sorts across tiers and ignores the place-type filter for difficulty and counts', () => {
    const progress = opened({
      'country:france': mastered('country:france'),
      'region:france.bretagne': mastered('region:france.bretagne'),
    });
    // The mastered France also opens its name card, which CUR-26 sorts three bands later: not under test here.
    const got = ids(
      newItems(gated(), progress, { placeTypes: new Set(['city', 'monument', 'capital']) }),
    ).filter((id) => !id.startsWith('name:'));
    // Difficulties: germany 1, tuvalu 6; corse 5, counting its own as a region of an early country
    // (France is early in this fixture); rennes 2 and brest 3, each counting 3 more as a place.
    // rennes ties corse and goes first by id; brest ties tuvalu and goes first on France's 3 places.
    // Crozet, with no places, is left out by the filter.
    expect(got).toEqual([
      'country:germany',
      'place:rennes',
      'region:france.corse',
      'place:brest',
      'country:tuvalu',
    ]);
  });
});

describe('bandDifficulty', () => {
  it('[CUR-20, CUR-C03] cuts the ranking into 8 equal bands, easiest first, and gives an item with no places Infinity', () => {
    const stats = new Map<string, { count: number; meanLevel: number }>(
      Array.from(
        { length: 16 },
        (_, i) => [`c${String(i).padStart(2, '0')}`, { count: 16 - i, meanLevel: 3 }] as const,
      ),
    );
    stats.set('empty', { count: 0, meanLevel: 0 });
    const bands = bandDifficulty(stats);
    expect(bands.get('c00')).toBe(1);
    expect(bands.get('c01')).toBe(1);
    expect(bands.get('c02')).toBe(2);
    expect(bands.get('c15')).toBe(8);
    expect(bands.get('empty')).toBe(Infinity);
  });

  it('[CUR-20] weighs place levels too: fewer, harder places rank harder', () => {
    const bands = bandDifficulty(
      new Map([
        ['famous', { count: 10, meanLevel: 3 }],
        ['obscure', { count: 10, meanLevel: 7 }],
      ]),
    );
    expect(bands.get('famous')!).toBeLessThan(bands.get('obscure')!);
  });
});

describe('curriculumRegions', () => {
  const cs = [
    { ...country('germany', 0, true), regions: ['germany.bayern', 'germany.bremen'] },
    {
      ...country('france', 0, true),
      regions: ['france.bretagne', 'france.corse', 'france.crozet', 'france.alsace'],
    },
    { ...country('tuvalu', 0, false), regions: [] },
  ];
  it("[CUR-03, CUR-C05] lists each country's regions named by its places, first seen first, then its other regions in list order", () => {
    const ps = [
      place('a', 'france', 'france.corse', 1),
      place('b', 'france', null, 1),
      place('c', 'tuvalu', 'tuvalu.x', 1),
      place('d', 'france', 'france.bretagne', 1),
      place('e', 'france', 'france.corse', 1),
      place('f', 'germany', 'germany.bayern', 1),
    ];
    expect(curriculumRegions(cs, ps)).toEqual([
      { id: 'germany.bayern', country: 'germany' },
      { id: 'germany.bremen', country: 'germany' },
      { id: 'france.corse', country: 'france' },
      { id: 'france.bretagne', country: 'france' },
      { id: 'france.crozet', country: 'france' },
      { id: 'france.alsace', country: 'france' },
    ]);
  });

  it('[CUR-C05] gives only the regions named by places when the country lists none', () => {
    const ps = [place('a', 'france', 'france.corse', 1)];
    expect(curriculumRegions([country('france', 0, true)], ps)).toEqual([
      { id: 'france.corse', country: 'france' },
    ]);
  });
});

describe('the committed data', () => {
  it('[CUR-20] builds a curriculum', () => {
    const geoms = (
      realCountries as unknown as {
        objects: {
          countries: { geometries: { id: string; properties: { hasRegions: boolean } }[] };
        };
      }
    ).objects.countries.geometries;
    const all = geoms.map((g) => country(g.id, 0, g.properties.hasRegions));
    const ps = realPlaces as unknown as Place[];
    const regions = curriculumRegions(all, ps);
    expect(regions.length).toBeGreaterThan(0);
    const c = buildCurriculum(all, regions, ps);
    expect(c.items.size).toBeGreaterThan(ps.length);

    // Countries spread evenly over the 8 bands, famous ones at the easy end.
    const countries = [...c.items.values()].filter(
      (i) => i.tier === 'country' && Number.isFinite(i.difficulty),
    );
    for (let band = 1; band <= 8; band++) {
      const n = countries.filter((i) => i.difficulty === band).length;
      expect(n, `band ${band}`).toBeGreaterThanOrEqual(Math.floor(countries.length / 8));
      expect(n, `band ${band}`).toBeLessThanOrEqual(Math.ceil(countries.length / 8));
    }
    const level = (id: string) => c.items.get(`country:${id}`)!.difficulty;
    for (const id of ['united-states', 'china', 'brazil', 'japan', 'france'])
      expect(level(id), id).toBe(1);
    for (const id of ['djibouti', 'lithuania', 'paraguay'])
      expect(level(id), id).toBeGreaterThanOrEqual(4);
    expect(level('tuvalu')).toBeGreaterThanOrEqual(7);
  }, 30_000);
});

describe('itemState', () => {
  it('[CUR-14, CUR-C07] is locked until the parent is mastered, then new, learning or mastered', () => {
    const c = gated();
    const franceDone = opened({ 'country:france': mastered('country:france') });
    expect(itemState(c, {}, 'country:france')).toBe('new');
    expect(itemState(c, {}, 'region:france.corse')).toBe('locked');
    expect(itemState(c, franceDone, 'country:france')).toBe('mastered');
    expect(itemState(c, franceDone, 'region:france.corse')).toBe('new');
    expect(itemState(c, franceDone, 'region:germany.bayern')).toBe('locked');
    expect(itemState(c, franceDone, 'place:rennes')).toBe('locked');
    const fresh = createProgress('country:germany', T0);
    const answered = applyAnswer(fresh, fresh.rung, Rating.Good, T0, localDayKey(T0, 0));
    expect(itemState(c, { 'country:germany': answered }, 'country:germany')).toBe('learning');
    expect(itemState(c, { 'country:germany': fresh }, 'country:germany')).toBe('new');
  });

  it("[CUR-14] unlocks a regionless country's places directly, and a region's places once it is mastered", () => {
    const c = gated();
    expect(itemState(c, {}, 'place:funafuti')).toBe('locked');
    expect(
      itemState(c, opened({ 'country:tuvalu': mastered('country:tuvalu') }), 'place:funafuti'),
    ).toBe('new');
    const p = { 'region:france.bretagne': mastered('region:france.bretagne') };
    expect(itemState(c, p, 'place:rennes')).toBe('new');
    expect(itemState(c, p, 'place:ajaccio')).toBe('locked');
  });

  it('[CUR-C07] throws for an unknown id', () => {
    expect(() => itemState(fixture(), {}, 'country:nowhere')).toThrow(Error);
  });
});

describe('subtreeProgress and masteredShare', () => {
  it('[CUR-15, CUR-C07] counts every descendant, with unlocked meaning not locked', () => {
    const c = gated();
    const p = opened({
      'country:france': mastered('country:france'),
      'region:france.bretagne': mastered('region:france.bretagne'),
      'place:rennes': mastered('place:rennes'),
    });
    const s = subtreeProgress(c, p, 'country:france');
    // regions: bretagne (mastered), corse (new), crozet (locked: corse is not mastered, CUR-23);
    // places: rennes (mastered), brest (new), ajaccio (locked)
    expect(s).toEqual({ total: 6, mastered: 2, learning: 0, unlocked: 4 });
    expect(masteredShare(s)).toBeCloseTo(2 / 6);
    expect(subtreeProgress(c, {}, 'country:germany')).toEqual({
      total: 3,
      mastered: 0,
      learning: 0,
      unlocked: 0,
    });
  });

  it('[CUR-15] is empty for a place, with a share of 0, and throws for an unknown id', () => {
    const s = subtreeProgress(fixture(), {}, 'place:rennes');
    expect(s).toEqual({ total: 0, mastered: 0, learning: 0, unlocked: 0 });
    expect(masteredShare(s)).toBe(0);
    expect(() => subtreeProgress(fixture(), {}, 'region:x.y')).toThrow(Error);
  });
});

describe('tierCounts', () => {
  it('[CUR-16, CUR-C07] counts per tier, learning apart from learned, and ignores ids outside the curriculum', () => {
    const c = fixture();
    const started = createProgress('region:france.corse', T0);
    const learning = applyAnswer(started, started.rung, Rating.Good, T0, localDayKey(T0, 0));
    const t = tierCounts(c, {
      'country:france': mastered('country:france'),
      'region:france.corse': learning,
      'place:rennes': mastered('place:rennes'),
      'place:ghost': mastered('place:ghost'),
      'country:ghost': mastered('country:ghost'),
    });
    expect(t.country).toEqual({ total: 3, learning: 0, learned: 1 });
    expect(t.region).toEqual({ total: 4, learning: 1, learned: 0 });
    expect(t.place).toEqual({ total: 6, learning: 0, learned: 1 });
  });
});

describe('[GRD-28] a relearning item in the displayed state', () => {
  const relearning = (id: string): ItemProgress => ({ ...mastered(id), l3Relearn: true });

  it('[CUR-14, CUR-C07] shows as learning, while its children stay unlocked (isMastered)', () => {
    const c = fixture();
    const progress = { 'country:france': relearning('country:france') };
    expect(itemState(c, progress, 'country:france')).toBe('learning');
    expect(itemState(c, progress, 'region:france.corse')).toBe('new');
    expect(itemState(c, { 'country:france': mastered('country:france') }, 'country:france')).toBe(
      'mastered',
    );
  });

  it('[CUR-15, CUR-C07] counts a relearning descendant as learning, not mastered', () => {
    const c = fixture();
    const progress = {
      'country:france': mastered('country:france'),
      'region:france.corse': relearning('region:france.corse'),
    };
    const s = subtreeProgress(c, progress, 'country:france');
    const base = subtreeProgress(
      c,
      {
        'country:france': mastered('country:france'),
        'region:france.corse': mastered('region:france.corse'),
      },
      'country:france',
    );
    expect(s.mastered).toBe(base.mastered - 1);
    expect(s.learning).toBe(base.learning + 1);
    expect(s.unlocked).toBe(base.unlocked);
  });

  it('[CUR-16, CUR-C07] counts a relearning item as learning, not learned', () => {
    const t = tierCounts(fixture(), { 'country:france': relearning('country:france') });
    expect(t.country).toEqual({ total: 3, learning: 1, learned: 0 });
  });
});

describe('unlockedBy', () => {
  it('[CUR-17, CUR-C07] gives the children and their tier, null without children', () => {
    const c = fixture();
    expect(unlockedBy(c, 'country:france')).toEqual({
      tier: 'region',
      childIds: ['region:france.bretagne', 'region:france.corse', 'region:france.crozet'],
    });
    expect(unlockedBy(c, 'country:tuvalu')).toEqual({
      tier: 'place',
      childIds: ['place:funafuti'],
    });
    expect(unlockedBy(c, 'region:france.corse')).toEqual({
      tier: 'place',
      childIds: ['place:ajaccio'],
    });
    expect(unlockedBy(c, 'region:france.crozet')).toBeNull();
    expect(unlockedBy(c, 'place:rennes')).toBeNull();
    expect(unlockedBy(buildCurriculum([country('x', 0, false)], [], []), 'country:x')).toBeNull();
    expect(() => unlockedBy(c, 'country:nowhere')).toThrow(Error);
  });

  it("[CUR-08, CUR-14] master France: its regions with places are new, Crozet and Germany's stay locked", () => {
    const c = gated();
    const p = opened({ 'country:france': mastered('country:france') });
    expect(itemState(c, p, 'region:france.bretagne')).toBe('new');
    expect(itemState(c, p, 'region:france.corse')).toBe('new');
    expect(itemState(c, p, 'region:france.crozet')).toBe('locked');
    for (const id of unlockedBy(c, 'country:germany')!.childIds)
      expect(itemState(c, p, id)).toBe('locked');
  });
});

/** The committed countries, with each country's `hasRegions` and `regions` as generated. */
function committedCountries(): Country[] {
  const geoms = (
    realCountries as unknown as {
      objects: {
        countries: {
          geometries: { id: string; properties: { hasRegions: boolean; regions?: string[] } }[];
        };
      };
    }
  ).objects.countries.geometries;
  return geoms.map((g) => ({
    ...country(g.id, 0, g.properties.hasRegions),
    regions: g.properties.regions ?? [],
  }));
}

describe('[DAT-21, CUR-C01] the regions tier', () => {
  it('needs 4 regions holding a place and 15 places', () => {
    expect(REGIONS_TIER_MIN_REGIONS).toBe(4);
    expect(REGIONS_TIER_MIN_PLACES).toBe(15);
  });

  it('is given in the committed data to exactly the countries that meet both thresholds', () => {
    const ps = realPlaces as unknown as Place[];
    const regionsOf = new Map<string, Set<string>>();
    const placesOf = new Map<string, number>();
    for (const p of ps) {
      placesOf.set(p.country, (placesOf.get(p.country) ?? 0) + 1);
      if (p.region !== null)
        regionsOf.set(p.country, (regionsOf.get(p.country) ?? new Set()).add(p.region));
    }
    const all = committedCountries();
    const tier = all.filter((c) => c.hasRegions).map((c) => c.id);
    const meets = all
      .filter(
        (c) =>
          (regionsOf.get(c.id)?.size ?? 0) >= REGIONS_TIER_MIN_REGIONS &&
          (placesOf.get(c.id) ?? 0) >= REGIONS_TIER_MIN_PLACES,
      )
      .map((c) => c.id);
    expect(tier.length).toBeGreaterThan(0);
    expect(tier.length).toBeLessThan(all.length);
    expect(tier).toEqual(meets);
  });
});

describe('[CUR-04] landmarks on the committed data', () => {
  it(
    'makes every place type a place item under its region or country, as a city is',
    { timeout: 30_000 },
    () => {
      const all = committedCountries();
      const ps = realPlaces as unknown as Place[];
      const c = buildCurriculum(all, curriculumRegions(all, ps), ps);
      const tiered = new Set(all.filter((x) => x.hasRegions).map((x) => x.id));
      const types = new Set<string>();
      for (const p of ps) {
        types.add(p.type);
        const item = c.items.get(`place:${p.id}`)!;
        expect(item.tier).toBe('place');
        expect(item.parent).toBe(
          tiered.has(p.country) ? `region:${p.region}` : `country:${p.country}`,
        );
        expect(c.items.get(item.parent!)!.children).toContain(item.id);
      }
      for (const t of [
        'city',
        'capital',
        'monument',
        'mountain',
        'island',
        'natural_wonder',
        'national_park',
        'lake',
      ]) {
        expect(types, t).toContain(t);
      }
    },
  );
});

describe('[GRD-15, CUR-14] mastery', () => {
  const ID = 'country:tuvalu';
  const answerOn = (p: ItemProgress, day: number, rating: Grade = Rating.Good) => {
    const now = new Date(T0.getTime() + day * DAY);
    return applyAnswer(p, p.rung, rating, now, localDayKey(now, 0));
  };
  /** Climbed to the top rung on day 0 by four Goods 2.4 hours apart, with no pass there yet. */
  const atTopRung = () => {
    let p = createProgress(ID, T0);
    for (const day of [0, 0.1, 0.2, 0.3]) p = answerOn(p, day);
    expect(p.rung).toBe(3);
    expect(p.l3PassDays).toEqual([]);
    return p;
  };
  const stateOf = (p: ItemProgress) => itemState(fixture(), { [ID]: p }, ID);

  it.each([
    [1, 'learning'],
    [2, 'mastered'],
  ] as const)('an item that passed the top rung on %d day(s) is %s', (days, state) => {
    let p = atTopRung();
    for (let d = 0; d < days; d++) p = answerOn(p, d * 3);
    expect(p.l3PassDays).toHaveLength(days);
    expect(stateOf(p)).toBe(state);
  });

  it('counts two passes on one day once', () => {
    const p = answerOn(answerOn(atTopRung(), 0), 0);
    expect(p.l3PassDays).toHaveLength(1);
    expect(isMastered(p)).toBe(false);
    expect(stateOf(p)).toBe('learning');
  });

  it('[GRD-28] keeps mastery through a later miss, but shows it as learning', () => {
    const p = answerOn(
      answerOn(answerOn(answerOn(atTopRung(), 0), 3), 30, Rating.Again),
      30.1,
      Rating.Again,
    );
    expect(p.rung).toBe(2);
    expect(isMastered(p)).toBe(true);
    expect(stateOf(p)).toBe('learning');
  });
});

/** Countries with their committed place counts: the eight early ones (the United States to Japan),
 * then Türkiye (9th), Germany, Poland and Tuvalu, and FILLERS. Each regions-tier country has four
 * regions (`<id>.r0` to `<id>.r3`, Germany's first being `germany.bayern`), each holding places. */
function gateWorld(): Curriculum {
  const counts: [string, number, boolean][] = [
    ['united-states', 625, true],
    ['china', 441, false],
    ['india', 408, false],
    ['brazil', 271, false],
    ['russia', 230, false],
    ['indonesia', 170, false],
    ['canada', 148, false],
    ['japan', 129, true],
    ['turkiye', 115, true],
    ['germany', 109, true],
    ['poland', 42, true],
    ['tuvalu', 1, false],
  ];
  const regionId = (c: string, r: number) =>
    c === 'germany' && r === 0 ? 'germany.bayern' : `${c}.r${r}`;
  return buildCurriculum(
    [...counts.map(([id, n, tiered]) => country(id, n, tiered)), ...FILLERS],
    counts
      .filter(([, , tiered]) => tiered)
      .flatMap(([c]) => [0, 1, 2, 3].map((r) => region(regionId(c, r), c, 0))),
    counts.flatMap(([c, n, tiered]) =>
      Array.from({ length: n }, (_, i) =>
        place(`${c}-${i}`, c, tiered ? regionId(c, i % 4) : null, 1 + (i % 5)),
      ),
    ),
  );
}

/** `countryId` mastered, and fillers so that `total` countries are mastered in all; then `extra`. */
function masteredWith(
  countryId: string,
  total: number,
  extra: Readonly<Record<string, ItemProgress>> = {},
): Record<string, ItemProgress> {
  const own = { [countryId]: mastered(countryId), ...extra };
  return withFillersMastered(own, mastered('country:filler'), FILLERS.slice(0, total - 1));
}

const answeredOnce = (itemId: string) =>
  applyAnswer(createProgress(itemId, T0), 1, Rating.Good, T0, localDayKey(T0, 0));

describe('[CUR-21, CUR-C06, CUR-C08] the deeper-tier gate', () => {
  const c = gateWorld();

  it.each([
    ['united-states', 1, 'unlocked'],
    ['japan', 1, 'unlocked'],
    ['turkiye', 59, 'locked'],
    ['turkiye', 60, 'unlocked'],
    ['poland', 60, 'locked'],
    ['poland', 149, 'locked'],
    ['poland', 150, 'unlocked'],
    ['tuvalu', 149, 'locked'],
    ['tuvalu', 150, 'unlocked'],
  ] as const)('%s with %i countries mastered: its children are %s', (id, total, state) => {
    const progress = masteredWith(`country:${id}`, total);
    expect(masteredCountryCount(c, progress)).toBe(total);
    const unlocked = new Set(ids(unlockedItems(c, progress)));
    const children = unlockedBy(c, `country:${id}`)!.childIds;
    expect(children.length).toBeGreaterThan(0);
    for (const child of children) {
      expect(unlocked.has(child), child).toBe(state === 'unlocked');
      expect(itemState(c, progress, child) === 'locked', child).toBe(state === 'locked');
    }
  });

  it("is on the country's own children only: a mastered region unlocks its places as CUR-09 says", () => {
    const region = 'region:turkiye.r0';
    const places = unlockedBy(c, region)!.childIds;
    const open = masteredWith('country:turkiye', 60, { [region]: mastered(region) });
    expect(places.every((p) => ids(unlockedItems(c, open)).includes(p))).toBe(true);
    // A region answered behind a shut gate (CUR-22) and then mastered: its places have no gate.
    const shut = masteredWith('country:turkiye', 1, { [region]: mastered(region) });
    const unlocked = ids(unlockedItems(c, shut));
    expect(unlocked).toContain(region);
    expect(places.every((p) => unlocked.includes(p))).toBe(true);
    expect(unlocked).not.toContain('region:turkiye.r1');
  });

  it('stays open: a mastered country lapsing at the top rung is still mastered', () => {
    let tr = mastered('country:turkiye');
    tr = lapse(tr);
    expect(tr.inL3Lapse).toBe(true);
    const progress = { ...masteredWith('country:turkiye', 60), 'country:turkiye': tr };
    expect(masteredCountryCount(c, progress)).toBe(60);
    expect(gateOpen(c, progress, 'country:turkiye')).toBe(true);
    expect(ids(unlockedItems(c, progress))).toContain('region:turkiye.r0');
  });
});

describe('[CUR-22, CUR-C06] the gate never locks an item already answered', () => {
  const c = gateWorld();
  const bayern = 'region:germany.bayern';

  it('keeps a region answered before the gate unlocked, in its state; the unanswered stay locked', () => {
    const progress = masteredWith('country:germany', 10, { [bayern]: answeredOnce(bayern) });
    const unlocked = ids(unlockedItems(c, progress));
    expect(unlocked).toContain(bayern);
    expect(itemState(c, progress, bayern)).toBe('learning');
    for (const r of ['r1', 'r2', 'r3']) expect(unlocked).not.toContain(`region:germany.${r}`);
  });

  it('counts a test-out pass as answered', () => {
    const progress = masteredWith('country:germany', 10, {
      [bayern]: seedFromPlacement(bayern, 'passed', T0, '2026-03-01'),
    });
    expect(ids(unlockedItems(c, progress))).toContain(bayern);
  });

  it.each(['close', 'failed'] as const)('holds a region with only a %s seed', (outcome) => {
    const progress = masteredWith('country:germany', 10, {
      [bayern]: seedFromPlacement(bayern, outcome, T0, '2026-03-01'),
    });
    expect(ids(unlockedItems(c, progress))).not.toContain(bayern);
    expect(itemState(c, progress, bayern)).toBe('locked');
  });
});

describe("[CUR-14, CUR-C07] a country's child while its gate is shut", () => {
  const c = gateWorld();

  it.each([1, 59, 60])(
    'gives the same states and counts with %i mastered passed in as counted',
    (total) => {
      const progress = masteredWith('country:germany', total);
      const n = masteredCountryCount(c, progress);
      for (const id of c.items.keys())
        expect(itemState(c, progress, id, n), id).toBe(itemState(c, progress, id));
      expect(subtreeProgress(c, progress, 'country:germany', n)).toEqual(
        subtreeProgress(c, progress, 'country:germany'),
      );
    },
  );

  it('is locked when never answered', () => {
    const progress = masteredWith('country:germany', 1);
    expect(itemState(c, progress, 'region:germany.r1')).toBe('locked');
    expect(subtreeProgress(c, progress, 'country:germany').unlocked).toBe(0);
  });

  it('has the state it would have with the gate open once answered', () => {
    const bayern = 'region:germany.bayern';
    const extra = { [bayern]: answeredOnce(bayern) };
    const shut = masteredWith('country:germany', 1, extra);
    const open = masteredWith('country:germany', 60, extra);
    expect(itemState(c, shut, bayern)).toBe('learning');
    expect(itemState(c, shut, bayern)).toBe(itemState(c, open, bayern));
  });
});

describe('[CUR-14, CUR-17, CUR-23, CUR-C06, CUR-C07] a region with no places', () => {
  // gated(): France is early, so its gate is open once it is mastered; Crozet holds no place.
  const c = gated();
  const crozet = 'region:france.crozet';
  const franceDone = { 'country:france': mastered('country:france') };
  const withPlacesDone = {
    ...franceDone,
    'region:france.bretagne': mastered('region:france.bretagne'),
    'region:france.corse': mastered('region:france.corse'),
  };

  it('is locked, never answered, while a region of its country that holds places is not mastered', () => {
    const one = { ...franceDone, 'region:france.bretagne': mastered('region:france.bretagne') };
    for (const progress of [franceDone, one]) {
      expect(itemState(c, progress, crozet)).toBe('locked');
      expect(ids(unlockedItems(c, progress))).not.toContain(crozet);
    }
    // bretagne and corse unlocked, crozet locked.
    expect(subtreeProgress(c, franceDone, 'country:france')).toMatchObject({
      total: 6,
      unlocked: 2,
    });
  });

  it('unlocks once every region of its country that holds places is mastered, and unlocks nothing', () => {
    expect(itemState(c, withPlacesDone, crozet)).toBe('new');
    expect(ids(newItems(c, withPlacesDone))).toContain(crozet);
    expect(unlockedBy(c, crozet)).toBeNull();
  });

  it('stays unlocked, in its state, once answered', () => {
    const progress = { ...franceDone, [crozet]: answeredOnce(crozet) };
    expect(itemState(c, progress, crozet)).toBe('learning');
    expect(ids(unlockedItems(c, progress))).toContain(crozet);
  });

  it('stays unlocked when a region that holds places lapses at the top rung', () => {
    let corse = mastered('region:france.corse');
    corse = lapse(corse);
    expect(corse.inL3Lapse).toBe(true);
    expect(itemState(c, { ...withPlacesDone, 'region:france.corse': corse }, crozet)).toBe('new');
  });

  it('waits on regionsWithPlaces: its country’s regions with children, and how many are mastered', () => {
    expect(regionsWithPlaces(c, franceDone, 'country:france')).toEqual({ total: 2, mastered: 0 });
    const one = { ...franceDone, 'region:france.bretagne': mastered('region:france.bretagne') };
    expect(regionsWithPlaces(c, one, 'country:france')).toEqual({ total: 2, mastered: 1 });
    expect(regionsWithPlaces(c, withPlacesDone, 'country:france')).toEqual({
      total: 2,
      mastered: 2,
    });
    expect(regionsWithPlaces(c, {}, 'country:tuvalu')).toEqual({ total: 0, mastered: 0 });
    expect(() => regionsWithPlaces(c, {}, crozet)).toThrow('Not a country item');
  });

  it('itemStates gives each id its itemState', () => {
    const one = { ...franceDone, 'region:france.bretagne': mastered('region:france.bretagne') };
    const all = [...c.items.keys()];
    for (const progress of [franceDone, one, withPlacesDone]) {
      expect(itemStates(c, progress, all)).toEqual(all.map((id) => itemState(c, progress, id)));
    }
  });

  it('is left out by a place-type filter', () => {
    const types = { placeTypes: new Set(['city', 'monument', 'capital']) };
    expect(ids(unlockedItems(c, withPlacesDone, types))).not.toContain(crozet);
    expect(ids(newItems(c, withPlacesDone, types))).not.toContain(crozet);
  });

  it('is held by a shut gate too, under a country that is not early', () => {
    const early = earlyCountries(4);
    const world = buildCurriculum(
      [country('france', 3, true), ...early.countries, ...FILLERS],
      [region('france.bretagne', 'france', 3), region('france.crozet', 'france', 0)],
      [
        place('rennes', 'france', 'france.bretagne', 2),
        place('brest', 'france', 'france.bretagne', 3),
        place('ajaccio', 'france', 'france.bretagne', 4),
        ...early.places,
      ],
    );
    const progress = {
      ...franceDone,
      'region:france.bretagne': mastered('region:france.bretagne'),
    };
    expect(itemState(world, progress, crozet)).toBe('locked');
    expect(itemState(world, opened(progress), crozet)).toBe('new');
  });
});

/** A hand-made item of `tier` with no children. */
const bareItem = (
  id: string,
  tier: CurriculumItem['tier'],
  parent: string | null,
  countryId: string,
  difficulty: number,
): CurriculumItem => ({
  id,
  tier,
  parent,
  children: [],
  countryId,
  difficulty,
  center: null,
});

describe('[CUR-19, CUR-C06] where a region sorts among new items', () => {
  it('orders a band-3 country, then a band-1 Germany region, then a band-4 country', () => {
    const de = 'country:germany';
    // Eight countries with more places than Germany, mastered: Germany is not early.
    const early = Array.from({ length: GATE_EARLY_COUNTRIES }, (_, i) => `country:early-${i}`);
    const fillers = gateFillers(GATE_WAVE1_MASTERED_COUNTRIES - GATE_EARLY_COUNTRIES - 1);
    const c: Curriculum = {
      items: new Map(
        [
          bareItem('country:three', 'country', null, 'country:three', 3),
          bareItem('country:four', 'country', null, 'country:four', 4),
          bareItem(de, 'country', null, de, 1),
          bareItem('region:germany.bayern', 'region', de, de, 1),
          ...early.map((id) => bareItem(id, 'country', null, id, 1)),
          ...fillers.map((f) =>
            bareItem(`country:${f.id}`, 'country', null, `country:${f.id}`, Infinity),
          ),
        ].map((i) => [i.id, i]),
      ),
      countryPlaceCount: new Map([
        ['country:three', 5],
        ['country:four', 10],
        [de, 111],
        ...early.map((id): [string, number] => [id, 200]),
      ]),
    };
    const own = Object.fromEntries([de, ...early].map((id) => [id, mastered(id)]));
    const progress = withFillersMastered(own, mastered('country:filler'), fillers);
    expect(isEarlyCountry(c, de)).toBe(false);
    expect(gateOpen(c, progress, de)).toBe(true);
    expect(ids(newItems(c, progress))).toEqual([
      'country:three',
      'region:germany.bayern',
      'country:four',
    ]);
    expect(c.items.get('region:germany.bayern')!.difficulty).toBe(1);
  });

  it("orders an early country's band-1 region first, then a band-1 country, a band-2 country, then a band-1 place", () => {
    const us = 'country:united-states';
    const c: Curriculum = {
      items: new Map(
        [
          bareItem('country:one', 'country', null, 'country:one', 1),
          bareItem('country:two', 'country', null, 'country:two', 2),
          bareItem(us, 'country', null, us, 1),
          bareItem('region:united-states.ca', 'region', us, us, 1),
          bareItem('region:united-states.ny', 'region', us, us, 1),
          bareItem('place:albany', 'place', 'region:united-states.ny', us, 1),
        ].map((i) => [i.id, i]),
      ),
      countryPlaceCount: new Map([
        ['country:one', 10],
        ['country:two', 5],
        [us, 627],
      ]),
    };
    // The United States and 1 country mastered in all; its region New York mastered too.
    const progress = {
      [us]: mastered(us),
      'region:united-states.ny': mastered('region:united-states.ny'),
    };
    expect(isEarlyCountry(c, us)).toBe(true);
    expect(ids(newItems(c, progress))).toEqual([
      'region:united-states.ca',
      'country:one',
      'country:two',
      'place:albany',
    ]);
  });
});

describe('[CUR-C08] gate constants and functions', () => {
  it('has the contract values', () => {
    expect(GATE_EARLY_COUNTRIES).toBe(8);
    expect(GATE_WAVE1_MIN_PLACES).toBe(50);
    expect(GATE_WAVE1_MASTERED_COUNTRIES).toBe(60);
    expect(GATE_WAVE2_MASTERED_COUNTRIES).toBe(150);
    expect(DEEPER_TIER_ORDER_OFFSET).toBe(3);
  });

  it('masteredCountryCount counts mastered country items only, ignoring ids not in items', () => {
    const c = fixture();
    const started = answeredOnce('country:germany');
    expect(
      masteredCountryCount(c, {
        'country:france': mastered('country:france'),
        'country:germany': started,
        'region:france.corse': mastered('region:france.corse'),
        'country:ghost': mastered('country:ghost'),
      }),
    ).toBe(1);
    expect(masteredCountryCount(c, {})).toBe(0);
  });

  it('[CUR-21] isEarlyCountry takes the 8 with the most places, ties by id, whose countryGate is 0', () => {
    // c7 to c1 have 8 to 2 places; tie-a and tie-b 1 each, for the last place among the eight.
    const sizes: [string, number][] = [
      ...Array.from({ length: 7 }, (_, i): [string, number] => [`c${i + 1}`, 8 - i]),
      ['tie-b', 1],
      ['tie-a', 1],
    ];
    const c = buildCurriculum(
      [...sizes.map(([id, n]) => country(id, n, false)), country('none', 0, false)],
      [],
      sizes.flatMap(([id, n]) =>
        Array.from({ length: n }, (_, i) => place(`${id}-${i}`, id, null, 1)),
      ),
    );
    const early = [...c.items.keys()].filter(
      (id) => c.items.get(id)!.tier === 'country' && isEarlyCountry(c, id),
    );
    expect(early.sort()).toEqual([
      'country:c1',
      'country:c2',
      'country:c3',
      'country:c4',
      'country:c5',
      'country:c6',
      'country:c7',
      'country:tie-a',
    ]);
    expect(countryGate(c, 'country:tie-a')).toBe(0);
    expect(gateOpen(c, {}, 'country:tie-a')).toBe(true);
    expect(countryGate(c, 'country:tie-b')).toBe(GATE_WAVE2_MASTERED_COUNTRIES);
  });

  it('countryGate is 60 from 50 places, else 150, outside the early countries; gateOpen compares the count to it', () => {
    const early = earlyCountries(51);
    const c = buildCurriculum(
      [
        country('fifty', 50, false),
        country('fortynine', 49, false),
        ...early.countries,
        ...FILLERS,
      ],
      [],
      [
        ...Array.from({ length: 50 }, (_, i) => place(`f${i}`, 'fifty', null, 1)),
        ...Array.from({ length: 49 }, (_, i) => place(`g${i}`, 'fortynine', null, 1)),
        ...early.places,
      ],
    );
    expect(countryGate(c, 'country:fifty')).toBe(60);
    expect(countryGate(c, 'country:fortynine')).toBe(150);
    expect(countryGate(c, 'country:filler-000')).toBe(150);
    expect(countryGate(c, 'country:early-0')).toBe(0);
    const at = (n: number) =>
      withFillersMastered({}, mastered('country:filler'), FILLERS.slice(0, n));
    expect(gateOpen(c, at(59), 'country:fifty')).toBe(false);
    expect(gateOpen(c, at(60), 'country:fifty')).toBe(true);
    expect(gateOpen(c, at(149), 'country:fortynine')).toBe(false);
    expect(gateOpen(c, at(150), 'country:fortynine')).toBe(true);
  });

  it('isEarlyCountry, countryGate and gateOpen throw for an id that is not a country item', () => {
    const c = fixture();
    for (const id of ['region:france.corse', 'place:rennes', 'country:nowhere']) {
      expect(() => isEarlyCountry(c, id)).toThrow(Error);
      expect(() => countryGate(c, id)).toThrow(Error);
      expect(() => gateOpen(c, {}, id)).toThrow(Error);
    }
  });
});

describe('[CUR-C03] difficulty constants', () => {
  it('bands into 8 levels, weighing the mean place level by 0.4', () => {
    expect(DIFFICULTY_LEVELS).toBe(8);
    expect(DIFFICULTY_MEAN_LEVEL_WEIGHT).toBe(0.4);
  });
});

describe('[CUR-C04] item id readers', () => {
  it('reads back the tier and key each builder put in', () => {
    expect(itemTier(countryItemId('fr'))).toBe('country');
    expect(itemKey(countryItemId('fr'))).toBe('fr');
    expect(itemTier(regionItemId('fr.idf'))).toBe('region');
    expect(itemKey(regionItemId('fr.idf'))).toBe('fr.idf');
    expect(itemTier(placeItemId('paris'))).toBe('place');
    expect(itemKey(placeItemId('paris'))).toBe('paris');
  });

  it('splits at the first colon', () => {
    expect(itemKey('region:fr.idf')).toBe('fr.idf');
    expect(itemKey('place:a:b')).toBe('a:b');
    expect(itemTier('place:a:b')).toBe('place');
  });

  it("reads a region data id's country before its first dot, or the whole id with none", () => {
    expect(regionCountryKey('france.brittany')).toBe('france');
    expect(regionCountryKey('united-states.united-states.texas')).toBe('united-states');
    expect(regionCountryKey('nodot')).toBe('nodot');
  });
});

describe('[CUR-14, GRD-15, CUR-C07] a placement seed in the item states', () => {
  const c = gated();
  const seed = (id: string, outcome: 'passed' | 'likelyKnown' | 'close' | 'untestedAtOrBelow') =>
    seedFromPlacement(id, outcome, T0, localDayKey(T0, 0));

  it.each(['passed', 'likelyKnown'] as const)(
    'an unanswered %s seed is mastered, and counted learned',
    (outcome) => {
      const progress = opened({ 'country:germany': seed('country:germany', outcome) });
      expect(itemState(c, progress, 'country:germany')).toBe('mastered');
      expect(itemState(c, progress, 'region:germany.bayern')).toBe('new');
      const countries = tierCounts(c, progress).country;
      expect(countries.learned).toBeGreaterThanOrEqual(1);
      expect(countries.learning).toBe(0);
    },
  );

  it.each(['close', 'untestedAtOrBelow'] as const)(
    'an unanswered %s seed is new, and opens nothing',
    (outcome) => {
      const progress = opened({ 'country:germany': seed('country:germany', outcome) });
      expect(itemState(c, progress, 'country:germany')).toBe('new');
      expect(itemState(c, progress, 'region:germany.bayern')).toBe('locked');
    },
  );
});

describe('[CUR-22, CUR-C06] an answered item stays unlocked whatever its parent', () => {
  const c = gated();

  it('keeps a region unlocked, in its state, while its country is not mastered', () => {
    const bayern = 'region:germany.bayern';
    const progress = opened({ [bayern]: answeredOnce(bayern) });
    expect(ids(unlockedItems(c, progress))).toContain(bayern);
    expect(itemState(c, progress, bayern)).toBe('learning');
  });

  it('keeps a place unlocked while its region is not mastered', () => {
    const place = unlockedBy(c, 'region:france.bretagne')!.childIds[0]!;
    const progress = opened({
      'country:france': mastered('country:france'),
      [place]: answeredOnce(place),
    });
    expect(itemState(c, progress, place)).toBe('learning');
  });
});

describe('[CUR-24, GRD-15, CUR-21] a skipped country on the committed data', () => {
  const countries = committedCountries();
  const places = realPlaces as unknown as Place[];
  const world = buildCurriculum(countries, curriculumRegions(countries, places), places);
  const seed = (id: string) => seedFromPlacement(id, 'passed', T0, localDayKey(T0, 0));
  const missed = (p: ItemProgress) =>
    applyAnswer(p, 3, Rating.Again, new Date(T0.getTime() + 3 * DAY), 'later');
  const US = 'country:united-states';
  const TR = 'country:turkiye';
  const childrenOf = (id: string) => unlockedBy(world, id)!.childIds;
  const behindGate = [...world.items.values()].filter(
    (i) => i.tier === 'country' && countryGate(world, i.id) > 0,
  );
  /** A country behind a gate, to be the one awaiting its confirmation review. */
  const awaiting = behindGate.find((i) => i.id !== TR)!.id;

  /** Türkiye and `gate - 2` other gated countries mastered by passes: with `awaiting` they make the gate. */
  function masteredToGate(): Record<string, ItemProgress> {
    const gate = countryGate(world, TR);
    const others = behindGate.filter((i) => i.id !== TR && i.id !== awaiting).slice(0, gate - 2);
    expect(others).toHaveLength(gate - 2);
    return Object.fromEntries([TR, ...others.map((i) => i.id)].map((id) => [id, mastered(id)]));
  }

  it('opens its regions at once', () => {
    const progress = { [US]: seed(US) };
    expect(itemState(world, progress, US)).toBe('mastered');
    const unlocked = new Set(ids(unlockedItems(world, progress)));
    expect(childrenOf(US).length).toBeGreaterThan(0);
    for (const r of childrenOf(US)) expect(unlocked.has(r), r).toBe(true);
  });

  it('counts towards the gates', () => {
    const base = masteredToGate();
    expect(countryGate(world, TR)).toBeGreaterThan(1);
    expect(gateOpen(world, base, TR)).toBe(false);
    const progress = { ...base, [awaiting]: seed(awaiting) };
    expect(masteredCountryCount(world, progress)).toBe(countryGate(world, TR));
    expect(gateOpen(world, progress, TR)).toBe(true);
    const unlocked = new Set(ids(unlockedItems(world, progress)));
    // Its regions with places (the others wait for those, CUR-23) and its places.
    const held = childrenOf(TR).filter(
      (id) => world.items.get(id)!.tier !== 'region' || world.items.get(id)!.children.length > 0,
    );
    expect(held.length).toBeGreaterThan(0);
    for (const child of held) expect(unlocked.has(child), child).toBe(true);
  });

  it('a missed confirmation makes it learning, keeps an answered child, locks a never-answered one', () => {
    const texas = 'region:united-states.texas';
    const california = 'region:united-states.california';
    const before = { [US]: seed(US), [texas]: answeredOnce(texas) };
    expect(itemState(world, before, california)).toBe('new');
    const progress = { ...before, [US]: missed(seed(US)) };
    expect(itemState(world, progress, US)).toBe('learning');
    expect(itemState(world, progress, texas)).toBe('learning');
    expect(ids(unlockedItems(world, progress))).toContain(texas);
    expect(itemState(world, progress, california)).toBe('locked');
  });

  it('a missed confirmation can shut a gate and lock the children it held open', () => {
    const open = { ...masteredToGate(), [awaiting]: seed(awaiting) };
    expect(gateOpen(world, open, TR)).toBe(true);
    const shut = { ...open, [awaiting]: missed(seed(awaiting)) };
    expect(gateOpen(world, shut, TR)).toBe(false);
    const unlocked = new Set(ids(unlockedItems(world, shut)));
    for (const child of childrenOf(TR)) expect(unlocked.has(child), child).toBe(false);
  });
});

describe('[CUR-C09, CUR-C04] name items', () => {
  it('reads and writes their ids', () => {
    expect(nameItemId('france')).toBe('name:france');
    expect(isNameItemId('name:france')).toBe(true);
    expect(isNameItemId('country:france')).toBe(false);
    expect(isNameItemId('place:name:x')).toBe(false);
    expect(nameCountryId('name:france')).toBe('country:france');
  });

  it("adds one per country after the places, in country order, outside the country's children", () => {
    const c = fixture();
    expect([...c.items.keys()].slice(-3)).toEqual(['name:france', 'name:germany', 'name:tuvalu']);
    expect([...c.items.values()].filter((i) => i.tier === 'name')).toHaveLength(3);
    for (const id of ['france', 'germany', 'tuvalu']) {
      const country = c.items.get(`country:${id}`)!;
      expect(c.items.get(`name:${id}`)).toEqual({
        id: `name:${id}`,
        tier: 'name',
        parent: `country:${id}`,
        children: [],
        countryId: `country:${id}`,
        difficulty: country.difficulty,
        center: country.center,
      });
      expect(country.children.some(isNameItemId)).toBe(false);
    }
    expect(c.countryPlaceCount.get('country:france')).toBe(3);
  });

  it('gives a country with no places a name item with its Infinity difficulty and no centre', () => {
    const c = buildCurriculum([country('nowhere', 0, false)], [], []);
    expect(c.items.get('name:nowhere')).toMatchObject({ difficulty: Infinity, center: null });
  });
});

describe('[CUR-25, CUR-C06] a name card opens with its country', () => {
  // The early countries have more places than `small`, so `small` has a gate (CUR-21).
  const early = earlyCountries(4);
  const gatedFixture = () =>
    buildCurriculum(
      [country('small', 1, false), ...early.countries],
      [],
      [place('p0', 'small', null, 1), ...early.places],
    );
  const unlockedIds = (
    c: Curriculum,
    progress: Record<string, ItemProgress>,
    placeTypes?: ReadonlySet<string>,
  ) => ids(unlockedItems(c, progress, { placeTypes }));

  it("is unlocked by its country being mastered alone, whatever the country's gate", () => {
    const c = gatedFixture();
    const progress = { 'country:small': mastered('country:small') };
    const got = unlockedIds(c, progress);
    expect(got).toContain('name:small');
    expect(got).not.toContain('name:early-0');
    expect(got).not.toContain('place:p0'); // the country's own child stays behind its gate
    expect(ids(newItems(c, progress))).toContain('name:small');
  });

  it('counts a placement seed never answered as a mastered country', () => {
    const c = gatedFixture();
    const seed = seedFromPlacement('country:small', 'passed', T0, localDayKey(T0, 0));
    expect(unlockedIds(c, { 'country:small': seed })).toContain('name:small');
  });

  it('keeps an answered name card unlocked when its country is no longer mastered', () => {
    const c = gatedFixture();
    const card = applyNameAnswer(createProgress('name:small', T0), Rating.Good, T0);
    expect(unlockedIds(c, {})).not.toContain('name:small');
    expect(unlockedIds(c, { 'name:small': card })).toContain('name:small');
    expect(ids(newItems(c, { 'name:small': card }))).not.toContain('name:small');
  });

  it('keeps every unlocked name card under a place-type filter', () => {
    const c = gatedFixture();
    const progress = { 'country:small': mastered('country:small') };
    expect(unlockedIds(c, progress, new Set(['no-such-type']))).toContain('name:small');
  });

  it("leaves a name card out of its country's subtree counts", () => {
    const c = fixture();
    const progress = { 'country:tuvalu': mastered('country:tuvalu') };
    expect(subtreeProgress(c, progress, 'country:tuvalu')).toEqual({
      total: 1,
      mastered: 0,
      learning: 0,
      unlocked: 1,
    });
    expect(unlockedBy(c, 'country:tuvalu')).toEqual({
      tier: 'place',
      childIds: ['place:funafuti'],
    });
  });
});

describe('[CUR-26, CUR-C06] where a name card sorts among new items', () => {
  it('sorts three bands after its country', () => {
    const c = fixture(); // germany band 1, france band 3, tuvalu band 6
    const progress = { 'country:germany': mastered('country:germany') };
    // (Germany's own region opens too; leave the other tiers out.)
    const got = newItems(c, progress).filter((i) => i.tier === 'country' || i.tier === 'name');
    expect(ids(got)).toEqual(['country:france', 'name:germany', 'country:tuvalu']);
    expect(c.items.get('name:germany')!.difficulty + DEEPER_TIER_ORDER_OFFSET).toBe(4);
  });
});

describe('[CUR-16, CUR-C07] name cards in states and counts', () => {
  const c = fixture();
  const stateOfName = (progress: Record<string, ItemProgress>) =>
    itemState(c, progress, 'name:tuvalu');

  it('is locked, new, then learning once answered, never mastered', () => {
    expect(stateOfName({})).toBe('locked');
    const open = { 'country:tuvalu': mastered('country:tuvalu') };
    expect(stateOfName(open)).toBe('new');
    const card = applyNameAnswer(createProgress('name:tuvalu', T0), Rating.Easy, T0);
    expect(stateOfName({ ...open, 'name:tuvalu': card })).toBe('learning');
    // Even a row that looks mastered (not one a name answer can make) is not.
    const odd = { ...card, l3PassDays: ['2026-01-01', '2026-01-02'] };
    expect(stateOfName({ ...open, 'name:tuvalu': odd })).toBe('learning');
    expect(itemStates(c, { ...open, 'name:tuvalu': card }, ['name:tuvalu'])).toEqual(['learning']);
  });

  it('skips name items in the tier counts', () => {
    const open = { 'country:tuvalu': mastered('country:tuvalu') };
    const before = tierCounts(c, open);
    const card = applyNameAnswer(createProgress('name:tuvalu', T0), Rating.Good, T0);
    expect(tierCounts(c, { ...open, 'name:tuvalu': card })).toEqual(before);
    expect(Object.keys(before).sort()).toEqual(['country', 'place', 'region']);
    expect(before.country.total).toBe(3);
  });
});
