// Hit areas for small island countries: each atoll or island group becomes one shape covering its
// land, its reefs and the lagoon between them, plus a margin, so a tap on what the imagery shows
// as the atoll counts as inside the country.
import turfDifference from '@turf/difference';
import { feature, featureCollection } from '@turf/helpers';
import turfUnion from '@turf/union';
import type { LineString, MultiLineString, Polygon, Position } from 'geojson';
import { type Area, type BBox, approxAreaKm2, areaContains, bboxOf, distanceToEdgeKm } from './geo';

/** A country whose largest part is smaller than this (km²) gets a hit area. */
export const HIT_AREA_MAX_PART_KM2 = 10_000;
/** A reef line goes to the nearest country's land when that is within this many km. */
export const REEF_REACH_KM = 30;
/** Land parts and reefs closer than this (km) are one atoll or island group. */
export const ATOLL_GAP_KM = 15;
/** How far (km) the hit area reaches past an atoll's hull. */
export const HIT_MARGIN_KM = 3;
/** Points on each margin circle. */
const MARGIN_STEPS = 16;

const KM_PER_DEGREE = (Math.PI * 6371) / 180;

export type Reef = LineString | MultiLineString;

export interface HitAreaCountry {
  id: string;
  area: Area | null;
}

export interface HitAreaResult {
  /** The hit area of each country that gets one, by id. */
  areas: Map<string, Area>;
  /** Reef lines given to each country, by id, for the report. */
  reefs: Map<string, number>;
}

function polygonsOf(area: Area): Position[][][] {
  return area.type === 'Polygon' ? [area.coordinates] : area.coordinates;
}

function linesOf(reef: Reef): Position[][] {
  return reef.type === 'LineString' ? [reef.coordinates] : reef.coordinates;
}

/** The largest polygon part of an area, by approximate km². */
export function largestPartKm2(area: Area): number {
  return Math.max(
    ...polygonsOf(area).map((p) => approxAreaKm2({ type: 'Polygon', coordinates: p })),
  );
}

const grow = (box: BBox, km: number): BBox => {
  const lat = Math.max(Math.abs(box[1]), Math.abs(box[3]));
  const dLng = km / (KM_PER_DEGREE * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
  const dLat = km / KM_PER_DEGREE;
  return [box[0] - dLng, box[1] - dLat, box[2] + dLng, box[3] + dLat];
};
/** Whether two boxes meet. */
const overlaps = (a: BBox, b: BBox) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
/**
 * Whether two boxes meet, `b` also tried a turn east or west (across ±180°): for which land
 * competes for a reef. Grouping and cutting stay unwrapped, so no hull spans ±180°.
 */
const overlapsWrapped = (a: BBox, b: BBox) =>
  [-360, 0, 360].some((shift) => overlaps(a, [b[0] + shift, b[1], b[2] + shift, b[3]]));
const pointsBox = (points: Position[]): BBox => {
  const box: BBox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [lng, lat] of points) {
    box[0] = Math.min(box[0], lng!);
    box[1] = Math.min(box[1], lat!);
    box[2] = Math.max(box[2], lng!);
    box[3] = Math.max(box[3], lat!);
  }
  return box;
};

/** km from a point to an area: 0 inside it. */
function kmToArea(area: Area, box: BBox, [lng, lat]: Position): number {
  return areaContains(area, box, lng!, lat!) ? 0 : distanceToEdgeKm(area, lng!, lat!);
}

/**
 * Whether segments ab and cd cross or touch (planar, in degrees). Collinear segments meet only
 * where they overlap; a segment of zero length meets nothing.
 */
export function segmentsMeet(a: Position, b: Position, c: Position, d: Position): boolean {
  const same = (p: Position, q: Position) => p[0] === q[0] && p[1] === q[1];
  if (same(a, b) || same(c, d)) return false;
  const side = (p: Position, q: Position, r: Position) =>
    Math.sign((q[0]! - p[0]!) * (r[1]! - p[1]!) - (q[1]! - p[1]!) * (r[0]! - p[0]!));
  const [abc, abd, cda, cdb] = [side(a, b, c), side(a, b, d), side(c, d, a), side(c, d, b)];
  if (abc === 0 && abd === 0) {
    // On one line: their boxes must overlap.
    const span = (p: Position, q: Position, k: 0 | 1) =>
      [Math.min(p[k]!, q[k]!), Math.max(p[k]!, q[k]!)] as const;
    return ([0, 1] as const).every((k) => {
      const [lo1, hi1] = span(a, b, k);
      const [lo2, hi2] = span(c, d, k);
      return lo1 <= hi2 && lo2 <= hi1;
    });
  }
  return abc * abd <= 0 && cda * cdb <= 0;
}

/**
 * km from a reef line to an area: 0 when a point of it is inside or a segment of it crosses the
 * area's outline, else the least distance from a point of either to a segment of the other. Only
 * the area's points inside `near` (the line's box, grown by the reach; longitudes wrapped to it)
 * are tried against the line.
 */
function kmLineToArea(line: Position[], near: BBox, area: Area, box: BBox): number {
  let best = Math.min(...line.map((p) => kmToArea(area, box, p)));
  if (best === 0) return 0;
  const segments: Area = { type: 'Polygon', coordinates: [line] };
  const middle = (near[0] + near[2]) / 2;
  const wrap = ([lng, lat]: Position): Position => [
    lng! + 360 * Math.round((middle - lng!) / 360),
    lat!,
  ];
  const isNear = ([lng, lat]: Position) =>
    lng! >= near[0] && lng! <= near[2] && lat! >= near[1] && lat! <= near[3];
  for (const polygon of polygonsOf(area)) {
    const ring = (polygon[0] ?? []).map(wrap);
    for (let i = 0; i < ring.length; i++) {
      const vertex = ring[i]!;
      const next = ring[i + 1];
      if (isNear(vertex)) {
        best = Math.min(best, distanceToEdgeKm(segments, vertex[0]!, vertex[1]!));
      }
      // An edge is tried for a crossing when its own box meets `near`, ends inside it or not.
      if (!next || !overlaps(pointsBox([vertex, next]), near)) continue;
      for (let j = 1; j < line.length; j++) {
        if (segmentsMeet(line[j - 1]!, line[j]!, vertex, next)) return 0;
      }
    }
  }
  return best;
}

/** An atoll's pieces: each a set of points, a land polygon's outer ring or a reef line. */
interface Piece {
  points: Position[];
  box: BBox;
}

/**
 * km between two pieces: the least distance from a point of either to a segment of the other, so
 * two long straight reef lines that run close together meet even where no two points do.
 */
function pieceGapKm(a: Piece, b: Piece, limitKm: number): number {
  if (!overlaps(grow(a.box, limitKm), b.box)) return Infinity;
  let best = Infinity;
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const) {
    // A piece's points as one ring: distanceToEdgeKm measures to each of its segments.
    const edges: Area = { type: 'Polygon', coordinates: [to.points] };
    for (const [lng, lat] of from.points) {
      best = Math.min(best, distanceToEdgeKm(edges, lng!, lat!));
      if (best <= limitKm) return best;
    }
  }
  return best;
}

/** Groups pieces closer than `gapKm` (single linkage). */
function clusters(pieces: Piece[], gapKm: number): Piece[][] {
  const parent = pieces.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < pieces.length; i++) {
    for (let j = i + 1; j < pieces.length; j++) {
      if (find(i) === find(j)) continue;
      if (pieceGapKm(pieces[i]!, pieces[j]!, gapKm) <= gapKm) parent[find(j)] = find(i);
    }
  }
  const groups = new Map<number, Piece[]>();
  pieces.forEach((p, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), p]));
  return [...groups.values()];
}

/** Convex hull (Andrew's monotone chain) of planar points, counter-clockwise, not closed. */
function convexHull(points: Array<[number, number]>): Array<[number, number]> {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  // One or two points are their own hull (the chain below would drop them).
  if (sorted.length < 3) return sorted;
  const cross = (o: number[], a: number[], b: number[]) =>
    (a[0]! - o[0]!) * (b[1]! - o[1]!) - (a[1]! - o[1]!) * (b[0]! - o[0]!);
  const half = (list: Array<[number, number]>) => {
    const out: Array<[number, number]> = [];
    for (const p of list) {
      while (out.length >= 2 && cross(out[out.length - 2]!, out[out.length - 1]!, p) <= 0) out.pop();
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half([...sorted].reverse())];
}

/**
 * The convex hull of a group's points grown by `marginKm`, as a polygon. Built in an
 * equirectangular plane centred on the group; fails when the result would cross ±180°.
 */
export function marginHull(points: Position[], marginKm: number): Polygon {
  const [w, s, e, n] = pointsBox(points);
  const lng0 = (w + e) / 2;
  const lat0 = (s + n) / 2;
  const kx = Math.cos((lat0 * Math.PI) / 180) * KM_PER_DEGREE;
  const plane = points.map(([lng, lat]): [number, number] => [
    (lng! - lng0) * kx,
    (lat! - lat0) * KM_PER_DEGREE,
  ]);
  const grown: Array<[number, number]> = [];
  for (const [x, y] of convexHull(plane)) {
    for (let i = 0; i < MARGIN_STEPS; i++) {
      const a = (2 * Math.PI * i) / MARGIN_STEPS;
      grown.push([x + marginKm * Math.cos(a), y + marginKm * Math.sin(a)]);
    }
  }
  const ring = convexHull(grown).map(([x, y]) => [lng0 + x / kx, lat0 + y / KM_PER_DEGREE]);
  if (ring.some(([lng]) => lng! < -180 || lng! > 180)) {
    throw new Error(`a hit area around ${lng0.toFixed(2)}, ${lat0.toFixed(2)} crosses ±180°`);
  }
  return { type: 'Polygon', coordinates: [[...ring, ring[0]!]] };
}

const union = (a: Area, b: Area): Area =>
  turfUnion(featureCollection([feature(a), feature(b)]))!.geometry;
const difference = (a: Area, b: Area): Area | null =>
  turfDifference(featureCollection([feature(a), feature(b)]))?.geometry ?? null;

/**
 * Hit areas for every country whose largest part is under `HIT_AREA_MAX_PART_KM2`: each reef
 * line goes to the country whose land is nearest, within `REEF_REACH_KM`; a country's land parts
 * and reefs are grouped into atolls (pieces within `ATOLL_GAP_KM`); each atoll becomes its convex
 * hull grown by `HIT_MARGIN_KM`; and all other land is cut out of the result. `unclaimed` is
 * Natural Earth land no country is made of (the islands behind the point-only countries): it is
 * cut out too, and a reef nearest it is no one's.
 */
export function hitAreas(
  countries: HitAreaCountry[],
  reefs: Reef[],
  unclaimed: Area[] = [],
): HitAreaResult {
  const withArea = countries
    .filter((c): c is HitAreaCountry & { area: Area } => c.area !== null)
    .map((c) => ({ ...c, box: bboxOf(c.area) }));
  const land: Array<{ id: string | null; area: Area; box: BBox }> = [
    ...withArea,
    ...unclaimed.map((area) => ({ id: null, area, box: bboxOf(area) })),
  ];
  const small = withArea.filter((c) => largestPartKm2(c.area) < HIT_AREA_MAX_PART_KM2);
  const smallIds = new Set(small.map((c) => c.id));

  const reefsOf = new Map<string, Position[][]>();
  for (const reef of reefs) {
    for (const line of linesOf(reef)) {
      const box = grow(pointsBox(line), REEF_REACH_KM);
      if (!small.some((c) => overlapsWrapped(box, c.box))) continue;
      let nearest: { id: string | null; km: number } | null = null;
      for (const c of land) {
        if (!overlapsWrapped(box, c.box)) continue;
        const km = kmLineToArea(line, box, c.area, c.box);
        if (!nearest || km < nearest.km) nearest = { id: c.id, km };
      }
      if (nearest?.id && nearest.km <= REEF_REACH_KM && smallIds.has(nearest.id)) {
        reefsOf.set(nearest.id, [...(reefsOf.get(nearest.id) ?? []), line]);
      }
    }
  }

  const areas = new Map<string, Area>();
  const reefCounts = new Map<string, number>();
  for (const c of small) {
    const lines = reefsOf.get(c.id) ?? [];
    const pieces: Piece[] = [
      ...polygonsOf(c.area).map((p) => p[0]!),
      ...lines,
    ].map((points) => ({ points, box: pointsBox(points) }));
    let hit: Area | null = null;
    for (const group of clusters(pieces, ATOLL_GAP_KM)) {
      const hull = marginHull(
        group.flatMap((p) => p.points),
        HIT_MARGIN_KM,
      );
      hit = hit ? union(hit, hull) : hull;
    }
    const hitBox = bboxOf(hit!);
    for (const other of land) {
      if (other.id === c.id || !overlaps(hitBox, other.box)) continue;
      hit = hit && difference(hit, other.area);
    }
    // The hull covers the land, but union it back so the outline keeps every coast exactly.
    areas.set(c.id, hit ? union(hit, c.area) : c.area);
    if (lines.length > 0) reefCounts.set(c.id, lines.length);
  }
  return { areas, reefs: reefCounts };
}

/**
 * Natural Earth land no matched country is made of, for `hitAreas`' `unclaimed`: every map unit
 * whose code no country's `ne` names, unless every subunit of its geounit (same GU_A3) is named
 * (Saint Helena's map unit, which its three subunit countries share).
 */
export function unclaimedLand(
  countries: Array<{ ne: string[] }>,
  mapUnits: Array<{ code: string; guA3: string; geometry: Area }>,
  mapSubunits: Array<{ code: string; guA3: string }>,
): Area[] {
  const named = new Set(countries.flatMap((c) => c.ne));
  const subunitsOf = new Map<string, string[]>();
  for (const s of mapSubunits) subunitsOf.set(s.guA3, [...(subunitsOf.get(s.guA3) ?? []), s.code]);
  const claimed = (u: { code: string; guA3: string }) => {
    if (named.has(u.code)) return true;
    const subunits = subunitsOf.get(u.guA3) ?? [];
    return subunits.length > 0 && subunits.every((code) => named.has(code));
  };
  return mapUnits.filter((u) => !claimed(u)).map((u) => u.geometry);
}
