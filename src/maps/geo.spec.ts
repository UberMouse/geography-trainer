import { describe, expect, it } from 'vitest';
import { geoArea, geoCentroid, geoContains } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import realCountries from '../../public/data/countries.topo.json';
import {
  EARTH_RADIUS_KM,
  FRAME_PADDING,
  FRAME_SIZE,
  BORDER_CHUNK_EDGES,
  INTERIOR_BOUNDARY_VERTICES,
  INTERIOR_GRID,
  INTERIOR_REFINES,
  MAIN_PART_GAP_KM,
  MAIN_PART_MIN_SHARE,
  MIN_AREA_SR,
  NEAR_BOUNDARY_TRIES,
  POINT_FEATURE_RADIUS_KM,
  answerPoint,
  borderDistanceKm,
  distanceKm,
  isCut,
  ensureArea,
  featureAt,
  frameTest,
  mainPart,
  measureTap,
  midpoint,
  nearPoint,
  prepareBorders,
  targetPoint,
  type AreaFeature,
  type IdentifiedFeature,
  type LngLat,
} from './geo';

/** A polygon feature from rings (exterior clockwise, holes counter-clockwise, as d3-geo wants). */
const poly = (...rings: LngLat[][]): AreaFeature => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'Polygon', coordinates: rings },
});

const KM_PER_DEG = (Math.PI * 6371) / 180; // ~111.19

// 10 x 10 degrees at the equator, clockwise.
const square = poly([
  [-5, -5],
  [-5, 5],
  [5, 5],
  [5, -5],
  [-5, -5],
]);

describe('[GLB-22, GLB-C02] measureTap on a polygon', () => {
  const target = { feature: square, answer: answerPoint(square) };

  it('[GLB-25] has an answer point at the centroid', () => {
    const [lng, lat] = answerPoint(square);
    expect(lng).toBeCloseTo(0, 6);
    expect(lat).toBeCloseTo(0, 6);
  });

  it('puts a tap at the centre inside, 0 km outside the border', () => {
    const m = measureTap(target, [0, 0]);
    expect(m.inside).toBe(true);
    expect(m.kmOutsideBorder).toBe(0);
    expect(m.kmFromAnswer).toBeCloseTo(0, 6);
  });

  it('counts a tap in an alsoInside feature as inside, 0 km outside the border', () => {
    const twin = poly([
      [20, -5],
      [20, 5],
      [30, 5],
      [30, -5],
      [20, -5],
    ]);
    const m = measureTap({ ...target, alsoInside: [twin] }, [25, 0]);
    expect(m.inside).toBe(true);
    expect(m.kmOutsideBorder).toBe(0);
    expect(m.kmFromAnswer).toBeGreaterThan(2700);
    expect(measureTap({ ...target, alsoInside: [twin] }, [15, 0]).inside).toBe(false);
  });

  it('measures a tap outside everything to the nearest of the target and its alsoInside', () => {
    const twin = poly([
      [20, -5],
      [20, 5],
      [30, 5],
      [30, -5],
      [20, -5],
    ]);
    const alone = measureTap(target, [15, 0]);
    const withTwin = measureTap({ ...target, alsoInside: [twin] }, [15, 0]);
    // 5 degrees from the twin's west edge, 10 from the target's east edge.
    expect(withTwin.kmOutsideBorder).toBeCloseTo(5 * KM_PER_DEG, -1);
    expect(withTwin.kmOutsideBorder).toBeLessThan(alone.kmOutsideBorder);
    expect(withTwin.kmFromAnswer).toBeCloseTo(alone.kmFromAnswer, 6);
  });

  it('measures a tap east of the east edge to the edge, not a vertex', () => {
    const m = measureTap(target, [6, 0]);
    expect(m.inside).toBe(false);
    expect(m.kmOutsideBorder).toBeGreaterThan(109);
    expect(m.kmOutsideBorder).toBeLessThan(113);
    expect(m.kmFromAnswer).toBeCloseTo(6 * KM_PER_DEG, 0);
    // The nearest vertex is (5, 5): about 5 degrees away, far more than the edge distance.
    expect(m.kmOutsideBorder).toBeLessThan(2 * KM_PER_DEG);
  });

  it('[GLB-24] measures featureSizeKm as sqrt(area) times the Earth radius', () => {
    const m = measureTap(target, [0, 0]);
    expect(m.featureSizeKm).toBeGreaterThan(1110 * 0.97);
    expect(m.featureSizeKm).toBeLessThan(1110 * 1.03);
    expect(m.featureSizeKm).toBeCloseTo(Math.sqrt(geoArea(square)) * 6371, 6);
  });

  it('measures to the nearest edge beyond a corner', () => {
    // Diagonal from the corner (5, 5): the corner itself is the nearest point.
    const m = measureTap(target, [6, 6]);
    expect(m.kmOutsideBorder).toBeGreaterThan(150);
    expect(m.kmOutsideBorder).toBeLessThan(160);
  });

  it('measures a tap in a hole to the hole ring', () => {
    const holed = poly(
      [
        [-5, -5],
        [-5, 5],
        [5, 5],
        [5, -5],
        [-5, -5],
      ],
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
        [-1, -1],
      ],
    );
    const m = measureTap({ feature: holed, answer: [0, 0] }, [0.5, 0]);
    expect(m.inside).toBe(false);
    expect(m.kmOutsideBorder).toBeGreaterThan(0.5 * KM_PER_DEG * 0.98);
    expect(m.kmOutsideBorder).toBeLessThan(0.5 * KM_PER_DEG * 1.02);
  });

  it('handles a feature spanning the antimeridian', () => {
    const wrap = poly([
      [175, -5],
      [175, 5],
      [-175, 5],
      [-175, -5],
      [175, -5],
    ]);
    const t = { feature: wrap, answer: [180, 0] as LngLat };
    expect(measureTap(t, [180, 0]).inside).toBe(true);
    const m = measureTap(t, [-174, 0]);
    expect(m.inside).toBe(false);
    expect(m.kmOutsideBorder).toBeGreaterThan(109);
    expect(m.kmOutsideBorder).toBeLessThan(113);
  });

  it('handles a MultiPolygon', () => {
    const multi: AreaFeature = {
      type: 'Feature',
      properties: {},
      geometry: {
        type: 'MultiPolygon',
        coordinates: [
          [
            [
              [-5, -5],
              [-5, 5],
              [5, 5],
              [5, -5],
              [-5, -5],
            ],
          ],
          [
            [
              [20, -5],
              [20, 5],
              [30, 5],
              [30, -5],
              [20, -5],
            ],
          ],
        ],
      },
    };
    const m = measureTap({ feature: multi, answer: [0, 0] }, [19, 0]);
    expect(m.inside).toBe(false);
    expect(m.kmOutsideBorder).toBeGreaterThan(109);
    expect(m.kmOutsideBorder).toBeLessThan(113);
  });
});

describe('[GLB-23, GLB-C02] measureTap on a place', () => {
  it('measures great-circle km to the point, London to Paris about 344 km', () => {
    const london: LngLat = [-0.1278, 51.5074];
    const paris: LngLat = [2.3522, 48.8566];
    const m = measureTap({ point: paris }, london);
    expect(m.kmFromAnswer).toBeGreaterThan(339);
    expect(m.kmFromAnswer).toBeLessThan(349);
    expect(m.inside).toBe(false);
    expect(m.kmOutsideBorder).toBe(0);
    expect(m.featureSizeKm).toBe(0);
  });
});

/** A clockwise box ring from west, south, east, north. */
const ring = (w: number, s: number, e: number, n: number): LngLat[] => [
  [w, s],
  [w, n],
  [e, n],
  [e, s],
  [w, s],
];

/** A MultiPolygon feature with an id and properties, one polygon per box. */
const parts = (...boxes: [number, number, number, number][]) =>
  ({
    type: 'Feature',
    id: 'x',
    properties: { name: 'X' },
    geometry: { type: 'MultiPolygon', coordinates: boxes.map((b) => [ring(...b)]) },
  }) as AreaFeature & { id: string };

describe('[GLB-24, GLB-C02] measureTap with a far part', () => {
  it('sizes the target by its main part but counts the far part as inside', () => {
    const f = parts([0, -5, 10, 5], [40, 0, 41, 1]);
    const main = measureTap({ feature: mainPart(f), answer: [5, 0] }, [5, 0]);
    const m = measureTap({ feature: f, answer: [5, 0] }, [40.5, 0.5]);
    expect(m.featureSizeKm).toBeCloseTo(main.featureSizeKm, 6);
    expect(m.featureSizeKm).toBeLessThan(11 * KM_PER_DEG);
    expect(m.inside).toBe(true);
  });
});

describe('[GLB-24, GLB-C04] mainPart', () => {
  it('returns a single polygon feature itself', () => {
    expect(mainPart(square)).toBe(square);
  });

  it('keeps parts closer than the gap together (about 220 km apart)', () => {
    const f = parts([0, -5, 10, 5], [12, 0, 13, 1]);
    expect(mainPart(f)).toBe(f);
  });

  it('drops a far small part, keeping id and properties', () => {
    const f = parts([0, -5, 10, 5], [40, 0, 41, 1]);
    const main = mainPart(f);
    expect(main.id).toBe('x');
    expect(main.properties).toBe(f.properties);
    expect(main.geometry).toEqual({ type: 'MultiPolygon', coordinates: [[ring(0, -5, 10, 5)]] });
  });

  it('keeps an evenly spread archipelago whole', () => {
    const f = parts([0, 0, 1, 1], [20, 0, 21, 1], [40, 0, 41, 1]);
    expect(mainPart(f)).toBe(f);
  });

  it('ignores polygons with no rings (collapsed by quantization)', () => {
    const f = parts([0, -5, 10, 5]);
    (f.geometry.coordinates as LngLat[][][]).push([]);
    expect(mainPart(f)).toBe(f);
  });

  it('is cached per feature object', () => {
    const f = parts([0, -5, 10, 5], [40, 0, 41, 1]);
    expect(mainPart(f)).toBe(mainPart(f));
  });
});

describe('[GLB-27, GLB-C06] frameTest', () => {
  // 10 x 10 degrees, clockwise.
  const frame = poly([
    [0, 40],
    [0, 50],
    [10, 50],
    [10, 40],
    [0, 40],
  ]);
  const inside = frameTest(frame);

  it('is true for a point inside the frame and one just off its coast', () => {
    expect(inside([5, 45])).toBe(true);
    expect(inside([10.2, 45])).toBe(true);
  });

  it('is false for a point far outside the frame, or round the back of the globe', () => {
    expect(inside([55, -21])).toBe(false);
    expect(inside([-175, -45])).toBe(false);
  });

  it('gives the same answers however many points one test is asked about, in any order', () => {
    const points: LngLat[] = [
      [-175, -45],
      [5, 45],
      [55, -21],
      [10.2, 45],
    ];
    expect(points.map(inside)).toEqual(points.map((p) => frameTest(frame)(p)));
    expect(points.map(inside)).toEqual([false, true, false, true]);
  });
});

describe('[GLB-25, GLB-C04] answerPoint', () => {
  it('is the centroid of the main part, not of the far parts too', () => {
    const f = parts([0, -5, 10, 5], [40, 0, 41, 1]);
    const [lng, lat] = answerPoint(f);
    expect(lng).toBeCloseTo(5, 6);
    expect(lat).toBeCloseTo(0, 6);
    expect(geoCentroid(f)[0]).toBeGreaterThan(5.1);
  });

  it('is inside a C whose centroid is in its mouth', () => {
    // A C opening east: spine at the west, arms along the north and south, hollow in the middle.
    const c = poly([
      [0, 0],
      [0, 10],
      [10, 10],
      [10, 8],
      [2, 8],
      [2, 2],
      [10, 2],
      [10, 0],
      [0, 0],
    ]);
    expect(geoContains(c, geoCentroid(c))).toBe(false);
    const at = answerPoint(c);
    expect(geoContains(c, at)).toBe(true);
    expect(answerPoint(c)).toBe(at);
  });

  it('is inside a sliver thinner than a grid cell whose centroid is outside it', () => {
    // A V, 0.00001 degrees wide and 0.1 degrees across: the centroid is in the notch, and the
    // search grid (0.005 degrees) steps over the arms.
    const v = poly([
      [0, 0.1],
      [0.00001, 0.1],
      [0.0513, 0.0002],
      [0.10299, 0.1],
      [0.103, 0.1],
      [0.0513, 0],
      [0, 0.1],
    ]);
    expect(geoContains(v, geoCentroid(v))).toBe(false);
    expect(geoContains(v, answerPoint(v))).toBe(true);
  });

  it('is inside a feature that crosses the antimeridian', () => {
    // The same C shape, spanning 175E to 175W.
    const c = poly([
      [175, 0],
      [175, 10],
      [-175, 10],
      [-175, 8],
      [177, 8],
      [177, 2],
      [-175, 2],
      [-175, 0],
      [175, 0],
    ]);
    expect(geoContains(c, geoCentroid(c))).toBe(false);
    expect(geoContains(c, answerPoint(c))).toBe(true);
  });
});

describe('[GLB-26, GLB-C05] ensureArea', () => {
  const disc = Math.PI * (POINT_FEATURE_RADIUS_KM / 6371) ** 2; // steradians, near enough flat

  it('turns a point into a small disc around it, keeping id and properties', () => {
    const f = ensureArea({
      type: 'Feature',
      id: 'dot',
      properties: { name: 'Dot' },
      geometry: { type: 'Point', coordinates: [-68.26, 12.2] },
    });
    expect(f.id).toBe('dot');
    expect(f.properties).toEqual({ name: 'Dot' });
    expect(f.geometry.type).toBe('Polygon');
    expect(geoArea(f)).toBeGreaterThan(0.9 * disc);
    expect(geoArea(f)).toBeLessThan(1.1 * disc);
    expect(geoContains(f, [-68.26, 12.2])).toBe(true);
  });

  it('gives a point its own radiusKm, and the fallback when that is not a positive number', () => {
    const dot = (radiusKm?: unknown) =>
      ensureArea({
        type: 'Feature',
        id: 'dot',
        properties: { radiusKm },
        geometry: { type: 'Point', coordinates: [-63.237, 17.633] },
      });
    // Feature size is sqrt(area) in km: a disc of radius r is sqrt(pi) * r.
    const sizeKm = (f: AreaFeature) => Math.sqrt(geoArea(f)) * 6371;
    expect(sizeKm(dot(5))).toBeGreaterThan(0.95 * Math.sqrt(Math.PI) * 5);
    expect(sizeKm(dot(5))).toBeLessThan(1.05 * Math.sqrt(Math.PI) * 5);
    const fallback = sizeKm(dot());
    expect(fallback).toBeCloseTo(Math.sqrt(Math.PI) * POINT_FEATURE_RADIUS_KM, 1);
    for (const bad of [0, -3, NaN, Infinity, '5'])
      expect(sizeKm(dot(bad))).toBeCloseTo(fallback, 6);
  });

  it('turns a polygon with no area into a disc at its centre', () => {
    const f = ensureArea(
      poly([
        [12.45, 41.9],
        [12.46, 41.9],
        [12.45, 41.9],
      ]),
    );
    expect(geoArea(f)).toBeGreaterThan(0.9 * disc);
    expect(geoArea(f)).toBeLessThan(1.1 * disc);
    expect(geoContains(f, [12.455, 41.9])).toBe(true);
  });

  it('returns a feature with an area as it is', () => {
    expect(ensureArea(square)).toBe(square);
  });

  it('finds a centre for a zero-area MultiPolygon whose centroid is not finite', () => {
    // A NaN vertex makes d3's centroid NaN; the one finite vertex is the fallback centre.
    const line: LngLat[] = [
      [NaN, NaN],
      [12.45, 41.9],
      [NaN, NaN],
    ];
    const f: AreaFeature = {
      type: 'Feature',
      id: 'dot',
      properties: {},
      geometry: { type: 'MultiPolygon', coordinates: [[line]] },
    };
    expect(geoCentroid(f).every(Number.isFinite)).toBe(false);
    const out = ensureArea(f);
    expect(geoArea(out)).toBeGreaterThan(0.9 * disc);
    expect(geoContains(out, [12.45, 41.9])).toBe(true);
  });

  it('names a feature with no finite coordinate', () => {
    const f: AreaFeature = {
      type: 'Feature',
      id: 'nowhere',
      properties: {},
      geometry: { type: 'MultiPolygon', coordinates: [[[[NaN, NaN]]]] },
    };
    expect(() => ensureArea(f)).toThrow(/nowhere/);
  });
});

describe('[GLB-28, GLB-C03] midpoint', () => {
  it('is halfway along the great circle', () => {
    const [lng, lat] = midpoint([0, 0], [90, 0]);
    expect(lng).toBeCloseTo(45, 6);
    expect(lat).toBeCloseTo(0, 6);
    // Along a meridian through the pole, not along the parallel.
    expect(midpoint([0, 60], [180, 60])[1]).toBeCloseTo(90, 6);
  });

  it('crosses the antimeridian the short way, its longitude in [-180, 180]', () => {
    const [lng, lat] = midpoint([170, 10], [-170, 10]);
    expect(Math.abs(lng)).toBeCloseTo(180, 6);
    expect(lng).toBeGreaterThanOrEqual(-180);
    expect(lng).toBeLessThanOrEqual(180);
    expect(lat).toBeGreaterThan(10);
    const [west] = midpoint([175, 0], [-165, 0]);
    expect(west).toBeCloseTo(-175, 6);
  });
});

describe('[GLB-C01] spherical constants', () => {
  it('has the values the spec states', () => {
    expect({
      EARTH_RADIUS_KM,
      POINT_FEATURE_RADIUS_KM,
      MIN_AREA_SR,
      MAIN_PART_GAP_KM,
      MAIN_PART_MIN_SHARE,
      FRAME_SIZE,
      FRAME_PADDING,
      INTERIOR_GRID,
      INTERIOR_REFINES,
      INTERIOR_BOUNDARY_VERTICES,
      NEAR_BOUNDARY_TRIES,
      BORDER_CHUNK_EDGES,
    }).toEqual({
      EARTH_RADIUS_KM: 6371,
      POINT_FEATURE_RADIUS_KM: 2,
      MIN_AREA_SR: 1e-12,
      MAIN_PART_GAP_KM: 500,
      MAIN_PART_MIN_SHARE: 0.8,
      FRAME_SIZE: 480,
      FRAME_PADDING: 16,
      INTERIOR_GRID: 20,
      INTERIOR_REFINES: 3,
      INTERIOR_BOUNDARY_VERTICES: 250,
      NEAR_BOUNDARY_TRIES: 100,
      BORDER_CHUNK_EDGES: 32,
    });
  });
});

describe('[GLB-23, GLB-C03] distanceKm and targetPoint', () => {
  it('measures great-circle km on a 6371 km sphere', () => {
    expect(distanceKm([0, 0], [90, 0])).toBeCloseTo((Math.PI / 2) * 6371, 6);
    expect(distanceKm([0, 0], [180, 0])).toBeCloseTo(Math.PI * 6371, 6);
    expect(distanceKm([10, 20], [10, 20])).toBe(0);
  });

  it("is a place's point, or a feature's answer point", () => {
    expect(targetPoint({ point: [2.35, 48.85] })).toEqual([2.35, 48.85]);
    expect(targetPoint({ feature: square, answer: [1, 2] })).toEqual([1, 2]);
  });
});

describe('[GLB-24, GLB-C04] nearPoint', () => {
  it('is the centroid of the main part, even when that lies outside the feature, cached', () => {
    const f = parts([0, -5, 10, 5], [40, 0, 41, 1]);
    const [lng, lat] = nearPoint(f);
    expect(lng).toBeCloseTo(5, 6);
    expect(lat).toBeCloseTo(0, 6);
    expect(nearPoint(f)).toBe(nearPoint(f));
    // A C's centroid is in its mouth: nearPoint keeps it, where answerPoint moves inside.
    const c = poly([
      [0, 0],
      [0, 10],
      [10, 10],
      [10, 8],
      [2, 8],
      [2, 2],
      [10, 2],
      [10, 0],
      [0, 0],
    ]);
    expect(nearPoint(c)).toEqual(geoCentroid(c));
    expect(geoContains(c, nearPoint(c))).toBe(false);
  });
});

describe('[GLB-26, GLB-C05] ensureArea of a non-areal feature', () => {
  it('throws, naming the feature, for a geometry with no area and no point', () => {
    expect(() =>
      ensureArea({
        type: 'Feature',
        id: 'road',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [
            [0, 0],
            [1, 1],
          ],
        },
      }),
    ).toThrow(/road/);
  });
});

// The committed countries, as `loadCountries` builds them: topojson-client features, each with an area.
const COUNTRIES = new Map(
  feature(
    realCountries as unknown as Topology,
    (realCountries as unknown as Topology).objects.countries as GeometryCollection,
  ).features.map((f) => [String(f.id), ensureArea(f)] as const),
);
const country = (id: string): AreaFeature => {
  const f = COUNTRIES.get(id);
  if (!f) throw new Error(`no country ${id}`);
  return f;
};
/**
 * The definition of `borderDistanceKm` with no pruning: every edge pair. Written apart from it, in
 * cosines, with each edge's normal and the two vectors that test whether a point's foot is on it.
 */
function bruteBorderKm(a: AreaFeature, b: AreaFeature): number {
  const polygonsOf = (f: AreaFeature) =>
    f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  // Per edge, 15 numbers: its ends p and q, the unit normal n, then n x p and q x n.
  const edgesOf = (f: AreaFeature) => {
    const out: number[] = [];
    const vec = ([lng, lat]: number[]) => {
      const phi = (lat! * Math.PI) / 180;
      const lambda = (lng! * Math.PI) / 180;
      return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
    };
    const cr = (u: number[], v: number[]) => [
      u[1]! * v[2]! - u[2]! * v[1]!,
      u[2]! * v[0]! - u[0]! * v[2]!,
      u[0]! * v[1]! - u[1]! * v[0]!,
    ];
    for (const poly of polygonsOf(f)) {
      for (const ring of poly) {
        for (let i = 0; i + 1 < ring.length; i++) {
          if (isCut(ring[i]!, ring[i + 1]!)) continue;
          const p = vec(ring[i]!);
          const q = vec(ring[i + 1]!);
          const n = cr(p, q);
          const len = Math.hypot(n[0]!, n[1]!, n[2]!);
          // A degenerate edge has no great circle: only its ends count.
          const un = len < 1e-12 ? [0, 0, 0] : n.map((c) => c / len);
          out.push(...p, ...q, ...un, ...cr(un, p), ...cr(q, un));
        }
      }
    }
    return Float64Array.from(out);
  };
  // Containment, as the spec words it: a vertex of one inside the other.
  const firstVertices = (f: AreaFeature) =>
    polygonsOf(f)
      .filter((p) => p[0]?.length)
      .map((p) => p[0]![0]! as LngLat);
  if (
    firstVertices(a).some((v) => geoContains(b, v)) ||
    firstVertices(b).some((v) => geoContains(a, v))
  )
    return 0;

  const x = edgesOf(a);
  const y = edgesOf(b);
  // The cosine of the angle from the point at `p` in `from` to the edge at `e` in `to`.
  const cosTo = (from: Float64Array, p: number, to: Float64Array, e: number) => {
    const [px, py, pz] = [from[p]!, from[p + 1]!, from[p + 2]!];
    let best = Math.max(
      px * to[e]! + py * to[e + 1]! + pz * to[e + 2]!,
      px * to[e + 3]! + py * to[e + 4]! + pz * to[e + 5]!,
    );
    const pn = px * to[e + 6]! + py * to[e + 7]! + pz * to[e + 8]!;
    const onArc =
      px * to[e + 9]! + py * to[e + 10]! + pz * to[e + 11]! >= 0 &&
      px * to[e + 12]! + py * to[e + 13]! + pz * to[e + 14]! >= 0;
    if (onArc && (to[e + 6] !== 0 || to[e + 7] !== 0 || to[e + 8] !== 0)) {
      best = Math.max(best, Math.sqrt(Math.max(0, 1 - pn * pn)));
    }
    return best;
  };
  let bestCos = -1;
  for (let i = 0; i < x.length; i += 15) {
    for (let j = 0; j < y.length; j += 15) {
      // The great circles meet at ±m; the edges cross when m lies on both arcs.
      const mx = x[i + 7]! * y[j + 8]! - x[i + 8]! * y[j + 7]!;
      const my = x[i + 8]! * y[j + 6]! - x[i + 6]! * y[j + 8]!;
      const mz = x[i + 6]! * y[j + 7]! - x[i + 7]! * y[j + 6]!;
      if (Math.hypot(mx, my, mz) > 1e-12) {
        for (const s of [1, -1]) {
          const px = s * mx;
          const py = s * my;
          const pz = s * mz;
          const onX =
            px * x[i + 9]! + py * x[i + 10]! + pz * x[i + 11]! >= 0 &&
            px * x[i + 12]! + py * x[i + 13]! + pz * x[i + 14]! >= 0;
          const onY =
            px * y[j + 9]! + py * y[j + 10]! + pz * y[j + 11]! >= 0 &&
            px * y[j + 12]! + py * y[j + 13]! + pz * y[j + 14]! >= 0;
          if (onX && onY) return 0;
        }
      }
      bestCos = Math.max(
        bestCos,
        cosTo(x, i, y, j),
        cosTo(x, i + 3, y, j),
        cosTo(y, j, x, i),
        cosTo(y, j + 3, x, i),
      );
    }
  }
  return Math.acos(Math.min(1, bestCos)) * EARTH_RADIUS_KM;
}

const km = (a: string, b: string) => borderDistanceKm(country(a), country(b));

describe('[GLB-C21] borderDistanceKm', () => {
  // Pairs the brute force can check in a fraction of a second, the largest shapes (Canada, Russia,
  // the United States, Antarctica, Indonesia) each against a small or far one.
  const pairs: [string, string][] = [
    ['germany', 'poland'],
    ['france', 'england'],
    ['turkiye', 'cyprus'],
    ['fiji', 'tuvalu'], // Fiji is cut at the antimeridian
    ['denmark', 'greenland'],
    ['bonaire', 'venezuela'],
    ['bonaire', 'aruba'],
    ['bonaire', 'curacao'],
    ['spain', 'new-zealand'],
    ['canada', 'united-states'],
    ['united-states', 'cyprus'],
    ['russia', 'iceland'],
    ['russia', 'tuvalu'], // Russia crosses the antimeridian
    ['antarctica', 'fiji'],
    ['indonesia', 'fiji'],
  ];

  it.each(pairs)('equals the brute force on %s and %s, and is symmetric', (a, b) => {
    const fast = km(a, b);
    expect(fast).toBeCloseTo(bruteBorderKm(country(a), country(b)), 2);
    expect(km(b, a)).toBeCloseTo(fast, 6);
  });

  // Too many edge pairs for the brute force to check in a test: the spec's own figures instead.
  it.each([
    ['russia', 'united-states'],
    ['russia', 'antarctica'],
    ['indonesia', 'antarctica'],
    ['canada', 'russia'],
  ])('is symmetric on the giants %s and %s', (a, b) => {
    expect(km(b, a)).toBeCloseTo(km(a, b), 6);
  });

  it('gives 0 for the touching rows of GAM-12', () => {
    for (const [a, b] of [
      ['germany', 'poland'],
      ['brazil', 'france'],
      ['morocco', 'spain'],
    ] as const) {
      expect(km(a, b)).toBe(0);
    }
  });

  it('puts England 33 km, Cyprus 63 km and the rest of GAM-12 away', () => {
    expect(Math.abs(km('england', 'france') - 33)).toBeLessThan(2);
    expect(Math.abs(km('cyprus', 'turkiye') - 63)).toBeLessThan(2);
    expect(km('russia', 'canada')).toBeGreaterThan(1230 * 0.95);
    expect(km('russia', 'canada')).toBeLessThan(1230 * 1.05);
    expect(km('spain', 'new-zealand')).toBeGreaterThan(17170 * 0.95);
    expect(km('spain', 'new-zealand')).toBeLessThan(17170 * 1.05);
  });

  it('measures across the antimeridian and from a point-only disc', () => {
    expect(km('fiji', 'tuvalu')).toBeGreaterThan(300);
    expect(km('fiji', 'tuvalu')).toBeLessThan(700);
    expect(km('russia', 'united-states')).toBeLessThan(20);
    const bonaire = km('bonaire', 'venezuela');
    expect(bonaire).toBeGreaterThan(20);
    expect(bonaire).toBeLessThan(100);
    for (const near of ['aruba', 'curacao']) {
      expect(km('bonaire', near)).toBeGreaterThan(0);
      expect(km('bonaire', near)).toBeLessThan(200);
    }
  });

  it('gives 0 for a shape inside another and for crossing shapes with no vertex inside the other', () => {
    const outer = poly([
      [-10, -10],
      [-10, 10],
      [10, 10],
      [10, -10],
      [-10, -10],
    ]);
    const inner = poly([
      [-2, -2],
      [-2, 2],
      [2, 2],
      [2, -2],
      [-2, -2],
    ]);
    expect(borderDistanceKm(outer, inner)).toBe(0);
    const wide = poly([
      [-20, -1],
      [-20, 1],
      [20, 1],
      [20, -1],
      [-20, -1],
    ]);
    const tall = poly([
      [-1, -20],
      [-1, 20],
      [1, 20],
      [1, -20],
      [-1, -20],
    ]);
    expect(borderDistanceKm(wide, tall)).toBe(0);
  });

  it('gives 0 for a sliver inside another shape whose own cap pokes out of the other cap', () => {
    // The outer square's cap is about 14.1 degrees around the origin. The sliver's vertices are
    // within it (13.1 degrees), but its cap, 9 degrees about (0, 9.4), reaches past it (18.4 > 14.1).
    const outer = poly([
      [-10, -10],
      [-10, 10],
      [10, 10],
      [10, -10],
      [-10, -10],
    ]);
    const sliver = poly([
      [-9, 9],
      [-9, 9.8],
      [9, 9.8],
      [9, 9],
      [-9, 9],
    ]);
    expect(borderDistanceKm(outer, sliver)).toBe(0);
    expect(borderDistanceKm(sliver, outer)).toBe(0);
  });

  it('measures two separate squares by their nearest edges', () => {
    const left = poly([
      [-5, -1],
      [-5, 1],
      [-3, 1],
      [-3, -1],
      [-5, -1],
    ]);
    const right = poly([
      [3, -1],
      [3, 1],
      [5, 1],
      [5, -1],
      [3, -1],
    ]);
    expect(borderDistanceKm(left, right)).toBeCloseTo(6 * KM_PER_DEG, 0);
  });
});

describe('[GAM-12] a guess is measured border to border', () => {
  it('gives the distance of each row of the outline', () => {
    expect(km('germany', 'poland')).toBe(0);
    expect(km('brazil', 'france')).toBe(0);
    expect(km('morocco', 'spain')).toBe(0);
    expect(km('france', 'england')).toBeCloseTo(33, -1);
    expect(Math.abs(km('turkiye', 'cyprus') - 63)).toBeLessThan(0.05 * 63);
    expect(Math.abs(km('russia', 'canada') - 1230)).toBeLessThan(0.05 * 1230);
    expect(Math.abs(km('spain', 'new-zealand') - 17170)).toBeLessThan(0.05 * 17170);
  });

  it('measures a territory from its own shape', () => {
    expect(km('germany', 'denmark')).toBe(0);
    expect(km('germany', 'greenland')).toBeGreaterThan(1000);
  });
});

describe('[GLB-18, GLB-C11] featureAt', () => {
  const block = (id: string, lng: number): IdentifiedFeature => ({
    ...poly([
      [lng, 45],
      [lng, 47],
      [lng + 2, 47],
      [lng + 2, 45],
      [lng, 45],
    ]),
    id,
  });
  const blocks = [block('a', 0), block('b', 2)];

  it('finds the first feature holding the point on the sphere, or none', () => {
    expect(featureAt(blocks, [1, 46])).toBe('a');
    expect(featureAt(blocks, [3, 46])).toBe('b');
    expect(featureAt(blocks, [50, 46])).toBeUndefined();
  });
});

describe('[GLB-C21] prepareBorders', () => {
  const box = (lng: number) =>
    poly([
      [lng, 0],
      [lng, 2],
      [lng + 2, 2],
      [lng + 2, 0],
      [lng, 0],
    ]);

  it('changes no distance: a measure after it is the one without it', () => {
    const cold = borderDistanceKm(box(0), box(10));
    const near = box(0);
    prepareBorders(near);
    expect(borderDistanceKm(near, box(10))).toBe(cold);
  });

  it("builds the edges once, ahead: a later measure does not read the feature's rings again", () => {
    const feature = box(0);
    const geometry = feature.geometry as { coordinates: unknown };
    const rings = geometry.coordinates;
    let reads = 0;
    Object.defineProperty(geometry, 'coordinates', {
      get: () => {
        reads++;
        return rings;
      },
    });
    prepareBorders(feature);
    expect(reads).toBeGreaterThan(0);
    const built = reads;
    prepareBorders(feature);
    borderDistanceKm(feature, box(10));
    expect(reads).toBe(built);
  });
});
