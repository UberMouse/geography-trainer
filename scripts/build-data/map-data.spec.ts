import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import intersect from '@turf/intersect';
import { featureCollection } from '@turf/helpers';
import { geoArea, geoBounds, geoContains } from 'd3-geo';
import type { MultiPolygon, Polygon } from 'geojson';
import { buildExerciseItem } from '../../src/exercises/item';
import { loadCountries, loadPlaces, loadRegions } from '../../src/data/loaders';
import {
  answerPoint,
  mainPart,
  measureTap,
  type AreaFeature,
  type LngLat,
} from '../../src/maps/geo';

const dir = new URL('../../public/data/', import.meta.url);

/** Approximate km² of a polygon (planar, each ring scaled at its first point's latitude). */
function planarKm2(geometry: Polygon | MultiPolygon): number {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates;
  let total = 0;
  for (const rings of polygons) {
    rings.forEach((ring, k) => {
      let sum = 0;
      for (let i = 1; i < ring.length; i++) {
        sum += ring[i - 1]![0]! * ring[i]![1]! - ring[i]![0]! * ring[i - 1]![1]!;
      }
      const km2 = (Math.abs(sum) / 2) * 111.19 ** 2 * Math.cos((ring[0]![1]! * Math.PI) / 180);
      total += k === 0 ? km2 : -km2;
    });
  }
  return total;
}

// Serve the committed files to the loaders, as the browser would fetch them.
beforeAll(() => {
  vi.stubGlobal('fetch', async (url: string) => {
    try {
      const body = readFileSync(new URL(url.replace(/^\/data\//, ''), dir), 'utf8');
      return new Response(body, { status: 200 });
    } catch {
      return new Response('', { status: 404 });
    }
  });
});

describe('committed map data, as the loaders return it', () => {
  it(
    '[DAT-30] has no feature that covers more than a hemisphere (d3 winding)',
    { timeout: 120_000 },
    async () => {
      const { features, countries } = await loadCountries();
      const all: { id: string | number | undefined; f: AreaFeature }[] = features.map((f) => ({
        id: f.id,
        f,
      }));
      for (const c of countries.filter((x) => x.hasRegions)) {
        for (const f of (await loadRegions(c.id)).features) all.push({ id: f.id, f });
      }
      expect(all.length).toBeGreaterThan(2000);
      const inverted = all.filter(({ f }) => geoArea(f) >= 2 * Math.PI).map(({ id }) => id);
      expect(inverted).toEqual([]);
      // Every feature has an area: the points and zero-area polygons in the data become discs.
      const notAreal = all
        .filter(
          ({ f }) => !['Polygon', 'MultiPolygon'].includes(f.geometry.type) || !(geoArea(f) > 0),
        )
        .map(({ id }) => id);
      expect(notAreal).toEqual([]);
    },
  );

  it('[DAT-30, STO-20] gives the point and zero-area countries a tappable disc', async () => {
    const { features } = await loadCountries();
    const bonaire = features.find((f) => f.id === 'bonaire')!;
    // The committed point, dequantized.
    const point: LngLat = [-68.258, 12.2];
    const m = measureTap({ feature: bonaire, answer: answerPoint(bonaire) }, point);
    expect(m.inside).toBe(true);
    expect(m.kmOutsideBorder).toBe(0);
    expect(m.kmFromAnswer).toBeLessThan(0.5);
    // The point-only countries keep their own sizes; Tuvalu is a real polygon, so it is not one.
    const size = (id: string) => {
      const f = features.find((c) => c.id === id)!;
      return { pointOnly: f.properties.pointOnly, km: Math.sqrt(geoArea(f)) * 6371 };
    };
    for (const [id, r] of [
      ['bonaire', 20],
      ['saba', 4],
      ['sint-eustatius', 5],
    ] as const) {
      expect(size(id).pointOnly).toBe(true);
      expect(size(id).km).toBeGreaterThan(0.95 * Math.sqrt(Math.PI) * r);
      expect(size(id).km).toBeLessThan(1.05 * Math.sqrt(Math.PI) * r);
    }
    expect(size('tuvalu').pointOnly).toBeUndefined();
    expect(features.filter((f) => f.properties.pointOnly).map((f) => f.id).sort()).toEqual([
      'bonaire',
      'saba',
      'sint-eustatius',
      'vatican-city',
    ]);
    const vatican = features.find((f) => f.id === 'vatican-city')!;
    expect(geoContains(vatican, answerPoint(vatican))).toBe(true);
  });

  it('[DAT-31] measures taps against France', async () => {
    const { features } = await loadCountries();
    const france = features.find((f) => f.id === 'france')!;
    const target = { feature: france, answer: answerPoint(france) };
    expect(measureTap(target, [2.3522, 48.8566]).inside).toBe(true);
    // 100 km due west of Brest would be only about 55 km from Ouessant (Ushant), which is part of
    // France, so measure from Ouessant's westernmost point instead (about 5.15 W, 48.46 N).
    const ushant: LngLat = [-5.15, 48.46];
    const west: LngLat = [
      ushant[0] - 100 / (111.19 * Math.cos((ushant[1] * Math.PI) / 180)),
      ushant[1],
    ];
    const m = measureTap(target, west);
    expect(m.inside).toBe(false);
    expect(m.kmOutsideBorder).toBeGreaterThan(70);
    expect(m.kmOutsideBorder).toBeLessThan(130);
  });

  it('[DAT-31, DAT-33] counts a tap in an atoll’s lagoon as inside its country', async () => {
    const { features } = await loadCountries();
    const tap = (id: string, at: LngLat) => {
      const feature = features.find((f) => f.id === id)!;
      return measureTap({ feature, answer: answerPoint(feature) }, at).inside;
    };
    expect(tap('maldives', [73.2, 0.5])).toBe(true); // Huvadhu atoll's lagoon
    expect(tap('marshall-islands', [171.2, 7.13])).toBe(true); // Majuro's lagoon
    expect(tap('tuvalu', [179.1, -8.55])).toBe(true); // Funafuti's lagoon
    expect(tap('singapore', [103.76, 1.49])).toBe(false); // Johor Bahru
    // Sint Eustatius is a point-only country, 13 km from St Kitts; its island is still cut out.
    expect(tap('saint-kitts-and-nevis', [-62.98, 17.49])).toBe(false);
  });

  it(
    '[DAT-33] has no hit area overlapping another country by more than 0.1 km²',
    { timeout: 120_000 },
    async () => {
      const { features } = await loadCountries();
      const polygons = features.filter((f) => !f.properties.pointOnly);
      const box = new Map(polygons.map((f) => [f, geoBounds(f)]));
      type Country = (typeof polygons)[number];
      const meets = (a: Country, b: Country) => {
        const [[aw, as], [ae, an]] = box.get(a)!;
        const [[bw, bs], [be, bn]] = box.get(b)!;
        // A box that crosses ±180° (west > east) is taken as meeting anything at its latitudes.
        const lngs = aw > ae || bw > be || (aw <= be && bw <= ae);
        return lngs && as <= bn && bs <= an;
      };
      // Every hit area's main part is under 30 000 km² (the Bahamas', the largest, is about
      // 18 000): pairs with such a country, against every country, cover them all.
      const smallish = new Set(polygons.filter((f) => geoArea(mainPart(f)) * 6371 ** 2 < 30_000));
      const overlaps: string[] = [];
      for (const [i, a] of polygons.entries()) {
        for (const b of polygons.slice(i + 1)) {
          if (!(smallish.has(a) || smallish.has(b)) || !meets(a, b)) continue;
          const shared = intersect(featureCollection([a, b]));
          const km2 = shared ? planarKm2(shared.geometry) : 0;
          if (km2 > 0.1) overlaps.push(`${a.id} × ${b.id}: ${km2.toFixed(2)} km²`);
        }
      }
      expect(overlaps).toEqual([]);
    },
  );
});

describe('[DAT-31] main parts of the committed countries', () => {
  const country = async (id: string) => (await loadCountries()).features.find((f) => f.id === id)!;

  // A point on each island, checked against the whole country first so a miss is the main part's.
  const kept: [string, string, LngLat][] = [
    ['france', 'Corsica', [9.1, 42.1]],
    ['chile', 'Tierra del Fuego', [-69.5, -54]],
    ['japan', 'Hokkaido', [142.8, 43.4]],
    ['italy', 'Sicily', [14.2, 37.5]],
  ];
  const dropped: [string, string, LngLat][] = [
    ['france', 'French Guiana', [-53, 4]],
    ['france', 'Réunion', [55.5, -21.1]],
    ['chile', 'Easter Island', [-109.35, -27.12]],
    ['portugal', 'the Azores (São Miguel)', [-25.5, 37.78]],
    ['portugal', 'the Azores (Pico)', [-28.4, 38.45]],
  ];

  it.each(kept)('%s keeps %s', async (id, _island, at) => {
    const f = await country(id);
    expect(geoContains(f, at)).toBe(true);
    expect(geoContains(mainPart(f), at)).toBe(true);
  });

  it.each(dropped)('%s leaves out %s', async (id, _island, at) => {
    const f = await country(id);
    expect(geoContains(f, at)).toBe(true);
    expect(geoContains(mainPart(f), at)).toBe(false);
  });

  it('keeps all of Kiribati, which has no dominant part', async () => {
    const kiribati = await country('kiribati');
    expect(mainPart(kiribati)).toBe(kiribati);
  });

  it("puts France's answer point inside France", async () => {
    const france = await country('france');
    expect(geoContains(france, answerPoint(france))).toBe(true);
  });

  it('computes every country', { timeout: 60_000 }, async () => {
    const { features } = await loadCountries();
    for (const f of features) {
      const main = mainPart(f);
      expect(main.id).toBe(f.id);
      expect(geoArea(main)).toBeGreaterThanOrEqual(0.8 * geoArea(f) - 1e-12);
    }
  });
});

describe('[DAT-30] answer points of the committed countries and regions', () => {
  it('lie inside the main part of every feature', { timeout: 600_000 }, async () => {
    const { features, countries } = await loadCountries();
    const all: AreaFeature[] = [...features];
    for (const c of countries.filter((x) => x.hasRegions)) {
      all.push(...(await loadRegions(c.id)).features);
    }
    const outside = all.filter((f) => !geoContains(mainPart(f), answerPoint(f))).map((f) => f.id);
    expect(outside).toEqual([]);
  });
});

describe('[DAT-18] city/county pairs are distinct items', () => {
  it('have their own names, no twins, and unique candidate names without their own', async () => {
    const regions = await loadRegions('ireland');
    const data = { countries: await loadCountries(), places: await loadPlaces(), regions };
    for (const [id, name] of [
      ['ireland.galway-city', 'Galway (city)'],
      ['ireland.galway-county', 'Galway (county)'],
    ]) {
      const item = buildExerciseItem(`region:${id}`, data);
      expect(item.name).toBe(name);
      expect('alsoInside' in item.target).toBe(false);
      const names = item.candidates.map((c) => c.name);
      expect(names).not.toContain(name);
      expect(new Set(names).size).toBe(names.length);
    }
  });
});
