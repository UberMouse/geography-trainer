import type { LineString, MultiPolygon } from 'geojson';
import { describe, expect, it } from 'vitest';
import { square } from './fixtures/geometry';
import { type Area, areaContains, bboxOf } from '../lib/geo';
import {
  ATOLL_GAP_KM,
  HIT_AREA_MAX_PART_KM2,
  HIT_MARGIN_KM,
  REEF_REACH_KM,
  type HitAreaCountry,
  hitAreas,
  largestPartKm2,
  marginHull,
  segmentsMeet,
  unclaimedLand,
} from './hit-areas';

/** Degrees of longitude (at the equator) for a distance in km. */
const deg = (km: number) => km / 111.19;

const islets = (...corners: Array<[number, number]>): MultiPolygon => ({
  type: 'MultiPolygon',
  coordinates: corners.map(([lng, lat]) => square(lng, lat, 0.01).coordinates),
});
const reef = (...points: Array<[number, number]>): LineString => ({
  type: 'LineString',
  coordinates: points,
});
const inside = (area: Area, lng: number, lat: number) => areaContains(area, bboxOf(area), lng, lat);

/** A large country (largest part about 27 800 km²) whose west coast is at `lng`. */
const mainland = (lng: number): HitAreaCountry => ({
  id: 'mainland',
  area: square(lng, -0.7, 1.5),
});

describe('[DAT-C21] hit-area constants', () => {
  it('are the values the contract gives', () => {
    expect(HIT_AREA_MAX_PART_KM2).toBe(10_000);
    expect(REEF_REACH_KM).toBe(30);
    expect(ATOLL_GAP_KM).toBe(15);
    expect(HIT_MARGIN_KM).toBe(3);
  });
});

describe('[DAT-33] a small country is drawn and graded as its atolls', () => {
  it('covers the lagoon between islets of one atoll, and keeps the land', () => {
    // Three islets about 13 km apart, around a lagoon.
    const atoll = islets([0, 0], [0.12, 0], [0.06, 0.1]);
    const hit = hitAreas([{ id: 'atoll', area: atoll }], []).areas.get('atoll')!;
    expect(inside(hit, 0.065, 0.035)).toBe(true);
    expect(inside(hit, 0.005, 0.005)).toBe(true);
  });

  it('keeps islets more than 15 km apart as separate groups', () => {
    const near = hitAreas([{ id: 'c', area: islets([0, 0], [0.12, 0]) }], []).areas.get('c')!;
    expect(inside(near, 0.065, 0.005)).toBe(true);
    const far = hitAreas([{ id: 'c', area: islets([0, 0], [0.2, 0]) }], []).areas.get('c')!;
    expect(inside(far, 0.105, 0.005)).toBe(false);
  });

  it('grows the hull by 3 km', () => {
    const hit = hitAreas([{ id: 'c', area: islets([0, 0]) }], []).areas.get('c')!;
    expect(inside(hit, 0.01 + deg(2.5), 0.005)).toBe(true);
    expect(inside(hit, 0.01 + deg(3.5), 0.005)).toBe(false);
  });

  it('leaves a country with a part of 10 000 km² or more as it is', () => {
    const result = hitAreas([mainland(1), { id: 'c', area: islets([0, 0]) }], []);
    expect([...result.areas.keys()]).toEqual(['c']);
    expect(largestPartKm2(mainland(1).area!)).toBeGreaterThan(HIT_AREA_MAX_PART_KM2);
  });

  it('cuts out another country’s land', () => {
    // The mainland's coast is about 2.8 km east of the islet: inside its 3 km margin.
    const result = hitAreas([mainland(0.035), { id: 'c', area: islets([0, 0]) }], []);
    const hit = result.areas.get('c')!;
    expect(inside(hit, 0.02, 0.005)).toBe(true);
    expect(inside(hit, 0.037, 0.005)).toBe(false);
  });

  it('fails when a hull would cross ±180°', () => {
    const edge = islets([179.985, 0]);
    expect(() => hitAreas([{ id: 'c', area: edge }], [])).toThrow(/crosses ±180°/);
    expect(() => marginHull([[179.99, 0]], HIT_MARGIN_KM)).toThrow(
      'a hit area around 179.99, 0.00 crosses ±180°',
    );
  });
});

describe('[DAT-33, DAT-C21] unclaimed land', () => {
  const unit = (code: string, guA3: string, lng: number) => ({
    code,
    guA3,
    geometry: square(lng, 0, 0.1),
  });

  it('is every map unit no country is made of, or claims through all its subunits', () => {
    const units = [unit('AAA', 'AAA', 0), unit('NLY', 'NLY', 1), unit('SHN', 'SHN', 2)];
    const subunits = [
      { code: 'SHS', guA3: 'SHN' },
      { code: 'BAC', guA3: 'SHN' },
    ];
    const countries = [{ ne: ['AAA'] }, { ne: ['SHS'] }, { ne: ['BAC'] }];
    expect(unclaimedLand(countries, units, subunits)).toEqual([units[1]!.geometry]);
    // With one of its subunits unclaimed, the whole map unit is unclaimed.
    expect(unclaimedLand(countries.slice(0, 2), units, subunits)).toEqual([
      units[1]!.geometry,
      units[2]!.geometry,
    ]);
  });
});

describe('[DAT-33] a reef line belongs to the country whose land is nearest', () => {
  const country = { id: 'c', area: islets([0, 0]) };

  it('joins the nearest small country within 30 km, as a group of its own when far enough', () => {
    // About 15.6 km east of the islet: within reach, past the atoll gap.
    const result = hitAreas([country], [reef([0.15, 0], [0.15, 0.1])]);
    expect(result.reefs.get('c')).toBe(1);
    expect(inside(result.areas.get('c')!, 0.15, 0.05)).toBe(true);
    expect(inside(result.areas.get('c')!, 0.08, 0.05)).toBe(false);
  });

  it('closes an atoll whose land is only on one side', () => {
    // The reef rings a lagoon 10 km across with the islet on its west rim.
    const ring = reef([0.01, 0], [0.05, -0.04], [0.1, 0], [0.05, 0.04], [0.01, 0]);
    const hit = hitAreas([country], [ring]).areas.get('c')!;
    expect(inside(hit, 0.05, 0)).toBe(true);
  });

  it('is no one’s when more than 30 km from land', () => {
    const result = hitAreas([country], [reef([0.4, 0], [0.4, 0.1])]);
    expect(result.reefs.size).toBe(0);
    expect(inside(result.areas.get('c')!, 0.4, 0.05)).toBe(false);
  });

  it('is no one’s when unclaimed land is nearer, and unclaimed land is cut out', () => {
    // Unclaimed land (no country is made of it) 2 km east of the islet, with a reef beside it.
    const unclaimed = square(0.028, 0, 0.02);
    const result = hitAreas([country], [reef([0.06, 0], [0.06, 0.02])], [unclaimed]);
    expect(result.reefs.size).toBe(0);
    expect(inside(result.areas.get('c')!, 0.035, 0.01)).toBe(false);
    expect(inside(result.areas.get('c')!, 0.015, 0.005)).toBe(true);
  });

  it('belongs to the land it crosses, though its ends are out at sea', () => {
    // The reef runs across a 5.5 km islet, its ends 2 km out and its corners 2.8 km from the
    // reef; unclaimed land is 1.5 km past one end.
    const islet = { id: 'c', area: square(-0.02, 0, 0.05) };
    const crossing = reef([0.005, -0.018], [0.005, 0.068]);
    const unclaimed = square(0.003, 0.0815, 0.004);
    const result = hitAreas([islet], [crossing], [unclaimed]);
    expect(result.reefs.get('c')).toBe(1);
  });

  it('measures across ±180° to land on the other side', () => {
    // The reef is 17 km west of the antimeridian, the islet 10 km east of it: 27 km apart, so
    // the reef is the islet's, as a group of its own (no hull crosses ±180°).
    const islet = { id: 'c', area: square(-179.91, 0, 0.01) };
    const result = hitAreas([islet], [reef([179.85, 0], [179.85, 0.01])]);
    expect(result.reefs.get('c')).toBe(1);
  });

  it('never groups pieces across ±180°, so no hull spans it', () => {
    // An islet 5 km east of the antimeridian and a reef 6.7 km west of it: 11.7 km apart,
    // under the atoll gap, yet two groups (their margins stay clear of ±180°).
    const islet = { id: 'c', area: square(-179.955, 0, 0.005) };
    const result = hitAreas([islet], [reef([179.94, 0], [179.94, 0.004])]);
    expect(result.reefs.get('c')).toBe(1);
    // Two small shapes, one each side: no hull across the globe between them.
    expect(inside(result.areas.get('c')!, 0, 0.002)).toBe(false);
  });

  it('is 0 km from land whose long edge crosses it, though neither end of the edge is near', () => {
    // A strip of unclaimed land 1° long and 0.5 km wide that the reef crosses, both reef ends
    // 4 km and more off it, the strip's corners 55 km away; the country's islet is 1 km from the
    // reef. The crossing land wins.
    const land = {
      type: 'Polygon' as const,
      coordinates: [
        [
          [-0.5, 0.04],
          [0.5, 0.04],
          [0.5, 0.045],
          [-0.5, 0.045],
          [-0.5, 0.04],
        ],
      ],
    };
    const country = { id: 'c', area: square(0.01, -0.02, 0.01) };
    const result = hitAreas([country], [reef([0, 0], [0, 0.1])], [land]);
    expect(result.reefs.size).toBe(0);
  });

  it('is not 0 km from land on its line but beyond its end', () => {
    // Collinear segments that do not overlap do not meet; a zero-length one meets nothing.
    expect(segmentsMeet([0, 0], [0, 0.1], [0, 0.2], [0, 0.3])).toBe(false);
    expect(segmentsMeet([0, 0], [0, 0.2], [0, 0.1], [0, 0.3])).toBe(true);
    expect(segmentsMeet([0, 0.5], [0, 0.5], [0, 0], [0, 1])).toBe(false);
    expect(segmentsMeet([0, 0], [1, 1], [0, 1], [1, 0])).toBe(true);
  });

  it('groups reef lines that run within 15 km though no two of their points are', () => {
    // Two straight reefs 13 km apart, their end points 17 km apart, an islet by the first.
    const lines = [reef([0, 0], [0, 0.4]), reef([0.12, -0.1], [0.12, 0.5])];
    const hit = hitAreas([{ id: 'c', area: islets([-0.02, 0.2]) }], lines).areas.get('c')!;
    expect(inside(hit, 0.06, 0.2)).toBe(true);
  });

  it('is no one’s when a large country’s land is nearer', () => {
    const result = hitAreas([country, mainland(0.5)], [reef([0.45, 0], [0.45, 0.1])]);
    expect(result.reefs.size).toBe(0);
    expect(inside(result.areas.get('c')!, 0.45, 0.05)).toBe(false);
  });
});
