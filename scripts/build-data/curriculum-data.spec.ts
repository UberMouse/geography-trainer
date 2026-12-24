import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Rating } from 'ts-fsrs';
import {
  GATE_WAVE1_MASTERED_COUNTRIES,
  GATE_WAVE2_MASTERED_COUNTRIES,
} from '../../src/engine/config';
import {
  buildCurriculum,
  countryGate,
  curriculumRegions,
  isEarlyCountry,
  itemState,
  newItems,
  unlockedItems,
  type Curriculum,
} from '../../src/engine/curriculum';
import {
  applyAnswer,
  createProgress,
  isMastered,
  localDayKey,
  type ItemProgress,
} from '../../src/engine/srs';
import type { Country, Place, Region } from '../../src/engine/types';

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

const ids = (items: { id: string }[]) => items.map((i) => i.id);

describe('[DAT-32, CUR-03, CUR-19] curriculum on the committed data', () => {
  const dir = new URL('../../public/data/', import.meta.url);
  const read = (f: string) => JSON.parse(readFileSync(new URL(f, dir), 'utf8'));
  const places: Place[] = read('places.json');
  const countryGeoms = read('countries.topo.json').objects.countries.geometries as {
    id: string;
    properties: { name: string; places: number; hasRegions: boolean; regions?: string[] };
  }[];
  const countries: Country[] = countryGeoms.map((g) => ({
    id: g.id,
    ...g.properties,
    regions: g.properties.regions ?? [],
  }));
  const regions: Region[] = countries
    .filter((c) => c.hasRegions)
    .flatMap((c) => {
      const topo = read(`regions/${c.id}.topo.json`);
      const obj = Object.values(topo.objects)[0] as {
        geometries: { id: string; properties: { name: string; places: number } }[];
      };
      return obj.geometries.map((g) => ({ id: g.id, country: c.id, ...g.properties }));
    });

  /** The tree as the app builds it. */
  const build = (): Curriculum =>
    buildCurriculum(countries, curriculumRegions(countries, places), places);

  it('offers detached regions before ordinary places once countries are mastered', () => {
    const progress = Object.fromEntries(
      countries.map(({ id }) => ['country:' + id, mastered('country:' + id)]),
    );
    const next = newItems(build(), progress);
    for (const region of [
      'france.guadeloupe',
      'spain.canary-is',
      'portugal.madeira',
      'united-states.hawaii',
    ]) {
      const index = ids(next).indexOf('region:' + region);
      expect(index).toBeGreaterThanOrEqual(0);
      expect(index).toBeLessThan(next.findIndex((item) => item.tier === 'place'));
    }
  });

  it('builds every region of the region files, and puts London before Akron and the US before Tuvalu', () => {
    const c = build();
    const regionItems = [...c.items.values()].filter((i) => i.tier === 'region');
    expect(regionItems.map((r) => r.id).sort()).toEqual(
      regions.map((r) => `region:${r.id}`).sort(),
    );
    expect(regionItems.some((r) => r.children.length === 0)).toBe(true);
    // Every country, region and place, and a name card for each country (CUR-C09).
    expect(c.items.size).toBe(2 * countries.length + regionItems.length + places.length);
    const progress: Record<string, ItemProgress> = {};
    for (const item of c.items.values()) {
      if (item.tier !== 'place' && item.tier !== 'name') progress[item.id] = mastered(item.id);
    }
    const order = ids(newItems(c, progress));
    expect(order.indexOf('place:london')).toBeGreaterThanOrEqual(0);
    expect(order.indexOf('place:london')).toBeLessThan(order.indexOf('place:akron_ohio'));

    const fresh = ids(newItems(c, {}));
    expect(fresh.indexOf('country:united-states')).toBeGreaterThanOrEqual(0);
    expect(fresh.indexOf('country:united-states')).toBeLessThan(fresh.indexOf('country:tuvalu'));
  });

  it('[CUR-21] has the 8 early countries, the other 20 with 50 or more places in the first wave, the rest in the second', () => {
    const c = build();
    const byPlaces = [...c.countryPlaceCount].sort((a, b) => b[1] - a[1]);
    const early = byPlaces.filter(([id]) => isEarlyCountry(c, id));
    expect(early.map(([id]) => id)).toEqual(
      ['united-states', 'china', 'india', 'brazil', 'russia', 'indonesia', 'canada', 'japan'].map(
        (id) => `country:${id}`,
      ),
    );
    for (const [id] of early) expect(countryGate(c, id), id).toBe(0);
    const first = byPlaces.filter(([id]) => countryGate(c, id) === GATE_WAVE1_MASTERED_COUNTRIES);
    expect(first).toHaveLength(20);
    expect(first[0]).toEqual(['country:turkiye', 115]);
    expect(first.at(-1)).toEqual(['country:south-africa', 52]);
    expect(byPlaces.slice(8, 28)).toEqual(first);
    for (const [id] of byPlaces.slice(28))
      expect(countryGate(c, id), id).toBe(GATE_WAVE2_MASTERED_COUNTRIES);
  });

  describe("[CUR-03, CUR-23] China's regions with no places", () => {
    const c = build();
    const wanChai = 'region:china.wan-chai';
    const chinaRegions = c.items.get('country:china')!.children;
    const withPlaces = chinaRegions.filter((id) => c.items.get(id)!.children.length > 0);
    /** China mastered (an early country: its gate is open), and the first `n` of its regions with places. */
    const progressWith = (
      n: number,
      extra: Record<string, ItemProgress> = {},
    ): Record<string, ItemProgress> => ({
      'country:china': mastered('country:china'),
      ...Object.fromEntries(withPlaces.slice(0, n).map((id) => [id, mastered(id)])),
      ...extra,
    });

    it('lists the 35 regions with places first, then the 16 with none, by id; Wan Chai is one, with no children', () => {
      expect(withPlaces).toHaveLength(35);
      expect(chinaRegions.slice(0, 35)).toEqual(withPlaces);
      const none = chinaRegions.slice(35);
      expect(none).toHaveLength(16);
      expect(none).toEqual([...none].sort());
      expect(none).toContain(wanChai);
      expect(c.items.get(wanChai)!.children).toEqual([]);
    });

    it.each([
      [0, 'locked'],
      [34, 'locked'],
      [35, 'unlocked'],
    ] as const)('with %i of the 35 mastered, Wan Chai is %s', (n, state) => {
      const progress = progressWith(n);
      expect(ids(unlockedItems(c, progress)).includes(wanChai)).toBe(state === 'unlocked');
      expect(itemState(c, progress, wanChai)).toBe(state === 'locked' ? 'locked' : 'new');
    });

    it('unlocks every region of the United States, where every region holds a place', () => {
      const us = c.items.get('country:united-states')!.children;
      expect(us.every((id) => c.items.get(id)!.children.length > 0)).toBe(true);
      const unlocked = new Set(
        ids(unlockedItems(c, { 'country:united-states': mastered('country:united-states') })),
      );
      for (const id of us) expect(unlocked.has(id), id).toBe(true);
    });

    it('keeps Wan Chai unlocked, in its state, once answered', () => {
      const answered = applyAnswer(
        createProgress(wanChai, T0),
        1,
        Rating.Good,
        T0,
        localDayKey(T0, 0),
      );
      const progress = progressWith(10, { [wanChai]: answered });
      expect(ids(unlockedItems(c, progress))).toContain(wanChai);
      expect(itemState(c, progress, wanChai)).toBe('learning');
    });

    it('keeps them open when a region with places lapses at the top rung', () => {
      const first = withPlaces[0]!;
      let lapsed = mastered(first);
      lapsed = lapse(lapsed);
      expect(lapsed.inL3Lapse).toBe(true);
      expect(isMastered(lapsed)).toBe(true);
      expect(ids(unlockedItems(c, progressWith(35, { [first]: lapsed })))).toContain(wanChai);
    });

    it('leaves them out under a place-type filter', () => {
      const opts = { placeTypes: new Set(places.map((p) => p.type)) };
      expect(ids(unlockedItems(c, progressWith(35), opts))).not.toContain(wanChai);
      expect(ids(newItems(c, progressWith(35), opts))).not.toContain(wanChai);
    });
  });
});
