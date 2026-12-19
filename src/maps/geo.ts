import {
  geoArea,
  geoAzimuthalEqualArea,
  geoBounds,
  geoCentroid,
  geoCircle,
  geoContains,
  geoDistance,
  geoInterpolate,
} from 'd3-geo';
import type {
  Feature,
  Geometry,
  MultiPoint,
  MultiPolygon,
  Point,
  Polygon,
  Position,
} from 'geojson';
import type { TapInput } from '../engine/grading';

/** [longitude, latitude] in degrees. */
export type LngLat = [number, number];

export type AreaFeature = Feature<Polygon | MultiPolygon>;
/** An area feature with an id (a country or region of the committed data). */
export type IdentifiedFeature = AreaFeature & { id: string };

export const EARTH_RADIUS_KM = 6371;

/**
 * Whether a ring's edge from `a` to `b` is a cut in the data, not a coast or border: both ends on
 * the antimeridian (the data splits Chukotka, Fiji and Antarctica there) or both on the south pole
 * (where Antarctica's ring closes). The data holds these coordinates exactly.
 */
export const isCut = (a: Position, b: Position) =>
  (Math.abs(a[0]!) === 180 && Math.abs(b[0]!) === 180) || (a[1] === -90 && b[1] === -90);

export type TapTarget =
  | {
      feature: AreaFeature;
      answer: LngLat;
      /** Other features that share the target's name: a tap in one of them also counts as inside. */
      alsoInside?: AreaFeature[];
    }
  | { point: LngLat };

/**
 * The radius in km of the disc `ensureArea` gives a feature with no area and no `radiusKm`
 * property: small, but big enough to tap once zoomed in.
 */
export const POINT_FEATURE_RADIUS_KM = 2;

/** Below this many steradians (about 40 m²) a polygon counts as having no area. */
export const MIN_AREA_SR = 1e-12;

/**
 * The feature with an area to draw, tap and measure: a Point or MultiPoint, or a (Multi)Polygon
 * with no area (the data stores a few tiny countries that way), becomes a disc of the feature's
 * own `radiusKm` property (a finite number above 0, else `POINT_FEATURE_RADIUS_KM`) around its
 * centroid (else its first coordinate), with the same id and properties. Any other feature comes
 * back as it is.
 */
export function ensureArea<P>(
  feature: Feature<Geometry | null, P>,
): Feature<Polygon | MultiPolygon, P> {
  const g = feature.geometry;
  const areal = g?.type === 'Polygon' || g?.type === 'MultiPolygon';
  if (areal && geoArea(g) >= MIN_AREA_SR) return feature as Feature<Polygon | MultiPolygon, P>;
  if (!g || !(areal || g.type === 'Point' || g.type === 'MultiPoint')) {
    throw new Error(`Feature ${feature.id} has no area and no point (${g?.type ?? 'null'})`);
  }
  const centroid = geoCentroid(g);
  const centre = centroid.every(Number.isFinite) ? centroid : firstCoordinate(g, feature.id);
  const own = (feature.properties as { radiusKm?: unknown } | null)?.radiusKm;
  const radiusKm = typeof own === 'number' && Number.isFinite(own) && own > 0 ? own : null;
  const disc = geoCircle()
    .center(centre)
    .radius(((radiusKm ?? POINT_FEATURE_RADIUS_KM) / EARTH_RADIUS_KM) * (180 / Math.PI))();
  return { ...feature, geometry: disc };
}

function firstCoordinate(
  g: Point | MultiPoint | Polygon | MultiPolygon,
  id?: string | number,
): LngLat {
  // Nesting depth of the coordinates: Point 1, MultiPoint 2, Polygon 3, MultiPolygon 4.
  const depth = { Point: 1, MultiPoint: 2, Polygon: 3, MultiPolygon: 4 }[g.type];
  const flat = (g.coordinates as unknown[]).flat(depth - 1) as number[];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const lng = flat[i]!;
    const lat = flat[i + 1]!;
    if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
  }
  throw new Error(`Feature ${id} has no finite coordinate`);
}

/** A tap target's point: a feature's answer point, or the place's point. */
export const targetPoint = (t: TapTarget): LngLat => ('point' in t ? t.point : t.answer);

/** A longitude wrapped to [-180, 180). */
export const wrapLng = (lng: number): number => ((((lng + 180) % 360) + 360) % 360) - 180;

/** The point halfway along the great circle from `a` to `b`, its longitude in [-180, 180). */
export function midpoint(a: LngLat, b: LngLat): LngLat {
  const [lng, lat] = geoInterpolate(a, b)(0.5);
  return [wrapLng(lng), lat];
}

export type TapMeasurement = Omit<TapInput, 'tier'>;

type Vec = [number, number, number];

const rad = (deg: number) => (deg * Math.PI) / 180;

function toVec([lng, lat]: LngLat | number[]): Vec {
  const phi = rad(lat);
  const lambda = rad(lng);
  return [Math.cos(phi) * Math.cos(lambda), Math.cos(phi) * Math.sin(lambda), Math.sin(phi)];
}

const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const angle = (a: Vec, b: Vec) => Math.atan2(Math.hypot(...cross(a, b)), dot(a, b));

/** Angle in radians from point p to the great-circle arc a-b (the shorter arc). */
function angleToArc(p: Vec, a: Vec, b: Vec): number {
  const endpoints = Math.min(angle(p, a), angle(p, b));
  const n = cross(a, b);
  const nLen = Math.hypot(...n);
  if (nLen < 1e-12) return endpoints; // degenerate: a and b coincide
  const nn: Vec = [n[0] / nLen, n[1] / nLen, n[2] / nLen];
  // The foot of the perpendicular from p onto the arc's great circle.
  const pn = dot(p, nn);
  const foot: Vec = [p[0] - pn * nn[0], p[1] - pn * nn[1], p[2] - pn * nn[2]];
  if (Math.hypot(...foot) < 1e-12) return endpoints; // p is the circle's pole: all points equal
  const within = dot(cross(a, foot), nn) >= 0 && dot(cross(foot, b), nn) >= 0;
  return within ? Math.min(endpoints, Math.asin(Math.min(1, Math.abs(pn)))) : endpoints;
}

function rings(feature: AreaFeature): number[][][] {
  const g = feature.geometry;
  return g.type === 'Polygon' ? g.coordinates : g.coordinates.flat();
}

/** Parts of a feature closer than this (boundary to boundary) belong to the same cluster. */
export const MAIN_PART_GAP_KM = 500;
/** The biggest cluster is the main part only when it holds at least this share of the area. */
export const MAIN_PART_MIN_SHARE = 0.8;

/** The smallest cap (centre, angular radius) around a ring's vertices, roughly. */
function cap(vs: Vec[]): { centre: Vec; radius: number } {
  const sum = vs.reduce<Vec>((s, v) => [s[0] + v[0], s[1] + v[1], s[2] + v[2]], [0, 0, 0]);
  const len = Math.hypot(...sum);
  if (len < 1e-9) return { centre: [0, 0, 1], radius: Math.PI };
  const centre: Vec = [sum[0] / len, sum[1] / len, sum[2] / len];
  return { centre, radius: Math.max(...vs.map((v) => angle(centre, v))) };
}

/**
 * Whether two parts are within `maxAngle` of each other. Measured vertex to vertex, which
 * overstates the gap by at most half an edge: close enough at a gap of hundreds of km.
 */
function near(a: Vec[], b: Vec[], maxAngle: number): boolean {
  const minDot = Math.cos(maxAngle);
  const [small, big] = a.length <= b.length ? [a, b] : [b, a];
  for (const p of small) for (const q of big) if (dot(p, q) > minDot) return true;
  return false;
}

interface Cluster {
  /** The cluster's polygons as a feature with the original's id and properties. */
  feature: AreaFeature;
  area: number;
}

/** The feature's polygons grouped into clusters: parts less than `MAIN_PART_GAP_KM` apart share one. */
function computeClusters(feature: AreaFeature): Cluster[] {
  const g = feature.geometry;
  if (g.type === 'Polygon') return [{ feature, area: geoArea(feature) }];
  // Quantization can collapse a tiny island to a polygon with no rings: it has no place to be.
  const polygons = g.coordinates.filter((p) => (p[0]?.length ?? 0) > 0);
  if (polygons.length < 2) return [{ feature, area: geoArea(feature) }];
  const areas = polygons.map((coordinates) => geoArea({ type: 'Polygon', coordinates }));
  const vertices = polygons.map((p) => (p[0] ?? []).map(toVec));
  const caps = vertices.map(cap);
  const gap = MAIN_PART_GAP_KM / EARTH_RADIUS_KM;

  const parent = polygons.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)));
  for (let i = 0; i < polygons.length; i++) {
    for (let j = i + 1; j < polygons.length; j++) {
      if (find(i) === find(j)) continue;
      const ci = caps[i]!;
      const cj = caps[j]!;
      // The caps alone prove most pairs far apart without visiting a vertex.
      if (angle(ci.centre, cj.centre) - ci.radius - cj.radius >= gap) continue;
      if (near(vertices[i]!, vertices[j]!, gap)) parent[find(j)] = find(i);
    }
  }

  const byRoot = new Map<number, { coordinates: Polygon['coordinates'][]; area: number }>();
  polygons.forEach((coordinates, i) => {
    const c = byRoot.get(find(i)) ?? { coordinates: [], area: 0 };
    c.coordinates.push(coordinates);
    c.area += areas[i]!;
    byRoot.set(find(i), c);
  });
  return [...byRoot.values()].map(({ coordinates, area }) => ({
    feature: { ...feature, geometry: { type: 'MultiPolygon', coordinates } },
    area,
  }));
}

const clusterCache = new WeakMap<AreaFeature, Cluster[]>();

function clustersOf(feature: AreaFeature): Cluster[] {
  const cached = clusterCache.get(feature);
  if (cached) return cached;
  const clusters = computeClusters(feature);
  clusterCache.set(feature, clusters);
  return clusters;
}

function computeMainPart<F extends AreaFeature>(feature: F): F {
  const clusters = clustersOf(feature);
  const best = clusters.reduce((m, c) => (c.area > m.area ? c : m));
  const total = clusters.reduce((s, c) => s + c.area, 0);
  if (clusters.length === 1 || !(total > 0) || best.area < MAIN_PART_MIN_SHARE * total) {
    return feature;
  }
  return best.feature as F;
}

const mainParts = new WeakMap<AreaFeature, AreaFeature>();

/**
 * The feature without its far-flung parts: its polygons are clustered (parts less than
 * `MAIN_PART_GAP_KM` apart share a cluster) and only the cluster with the most area is kept, as a
 * feature with the same id and properties. When that cluster holds under `MAIN_PART_MIN_SHARE` of
 * the area (a spread-out island nation), or there is only one cluster, the feature itself comes
 * back. Cached per feature object.
 */
export function mainPart<F extends AreaFeature>(feature: F): F {
  const cached = mainParts.get(feature);
  if (cached) return cached as F;
  const part = computeMainPart(feature);
  mainParts.set(feature, part);
  return part;
}

/** The square, and its padding, that `frameTest` fits a frame into. */
export const FRAME_SIZE = 480;
export const FRAME_PADDING = 16;

/**
 * A test of whether a point lies within `frame`'s padded extent: inside the square that an
 * azimuthal equal-area projection centred on the frame's centroid shows when fitted to the frame
 * with padding. The projection is built once, so testing many points against one frame is cheap.
 * `FRAME_SIZE` and `FRAME_PADDING` only set the margin beyond the frame's edge, through their
 * ratio: 16/448 of the frame's projected extent along its longer side, more along its shorter
 * one. It is the old flat map's rule, which the drill-down's "Not on this map" line
 * kept. A country's main part as the frame sets its outlying regions and places (overseas, far
 * islands) apart.
 */
export function frameTest(frame: AreaFeature): (point: LngLat) => boolean {
  const [lng, lat] = geoCentroid(frame);
  const project = geoAzimuthalEqualArea()
    .rotate([-lng, -lat])
    .fitExtent(
      [
        [FRAME_PADDING, FRAME_PADDING],
        [FRAME_SIZE - FRAME_PADDING, FRAME_SIZE - FRAME_PADDING],
      ],
      { type: 'FeatureCollection', features: [frame] },
    );
  return (point) => {
    const p = project(point);
    return !!p && p.every((v) => Number.isFinite(v) && v >= 0 && v <= FRAME_SIZE);
  };
}

const answerPoints = new WeakMap<AreaFeature, LngLat>();
const nearPoints = new WeakMap<AreaFeature, LngLat>();

/** Grid cells per side of the coarse and of each refining search for an interior point. */
export const INTERIOR_GRID = 20;
export const INTERIOR_REFINES = 3;
/** The boundary is measured against about this many vertices: the search only needs it roughly. */
export const INTERIOR_BOUNDARY_VERTICES = 250;

/** A ring as flat x, y pairs (longitude unwrapped) with its bounding box. */
interface PlanarRing {
  xy: Float64Array;
  box: [number, number, number, number];
}

/**
 * Whether the planar point (x, y) is inside the rings, by ray casting in lng/lat (even-odd over
 * every ring, so holes are respected). Cheap, and only as right as lng/lat are planar: callers
 * confirm with `geoContains`.
 */
function planarContains(planar: PlanarRing[], x: number, y: number) {
  let inside = false;
  for (const { xy, box } of planar) {
    // Outside the ring's box the ray crosses it an even number of times: skip it.
    if (y < box[1] || y > box[3] || x < box[0] || x > box[2]) continue;
    let px = xy[xy.length - 2]!;
    let py = xy[xy.length - 1]!;
    for (let i = 0; i < xy.length; i += 2) {
      const qx = xy[i]!;
      const qy = xy[i + 1]!;
      if (py > y !== qy > y && x < ((qx - px) * (y - py)) / (qy - py) + px) inside = !inside;
      px = qx;
      py = qy;
    }
  }
  return inside;
}

/**
 * An approximate pole of inaccessibility of an areal feature: a point inside it, roughly the
 * farthest from its boundary. A grid over its bounds is tested with a cheap planar point in
 * polygon and scored by distance to a thinned copy of the boundary, then a finer grid around the
 * best point repeats that. The best-scoring candidate that `geoContains` confirms is returned, so
 * the result is inside whatever the planar test says. When no candidate is (islands smaller than a
 * grid cell), the search moves to the feature's biggest polygon; failing that, points near its
 * boundary are tried (see `nearBoundaryPoint`), and failing those the centroid comes back, which
 * is then not confirmed to be inside.
 */
function interiorPoint(feature: AreaFeature): LngLat {
  const [[w, s], [e0, n]] = geoBounds(feature);
  const crosses = e0 < w; // bounds that cross the antimeridian
  const e = crosses ? e0 + 360 : e0;
  const unwrap = (lng: number) => (crosses && lng < 0 ? lng + 360 : lng);
  const all = rings(feature);
  const planar = all.map((ring): PlanarRing => {
    const xy = new Float64Array(ring.length * 2);
    ring.forEach(([lng, lat], i) => ([xy[2 * i], xy[2 * i + 1]] = [unwrap(lng!), lat!]));
    const xs = ring.map(([lng]) => unwrap(lng!));
    const ys = ring.map(([, lat]) => lat!);
    return { xy, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] };
  });
  const total = all.reduce((sum, r) => sum + r.length, 0);
  const step = Math.max(1, Math.ceil(total / INTERIOR_BOUNDARY_VERTICES));
  // The boundary in unwrapped lng/lat, thinned: distance to it is measured in a flat approximation
  // (longitude scaled by the candidate's cos(lat)), which ranks interior points well enough.
  const edges: [number, number, number, number][] = [];
  for (const ring of all) {
    const vs = ring.filter((_, i) => i % step === 0 || i === ring.length - 1);
    for (let i = 0; i + 1 < vs.length; i++) {
      edges.push([unwrap(vs[i]![0]!), vs[i]![1]!, unwrap(vs[i + 1]![0]!), vs[i + 1]![1]!]);
    }
  }
  const score = ([x, y]: LngLat) => {
    const k = Math.cos(rad(y));
    let best = Infinity;
    for (const [ax, ay, bx, by] of edges) {
      const [ex, ey] = [(bx - ax) * k, by - ay];
      const [fx, fy] = [(x - ax) * k, y - ay];
      const len2 = ex * ex + ey * ey;
      const t = len2 > 0 ? Math.max(0, Math.min(1, (fx * ex + fy * ey) / len2)) : 0;
      best = Math.min(best, (fx - t * ex) ** 2 + (fy - t * ey) ** 2);
    }
    return best;
  };
  const found: { at: LngLat; score: number }[] = [];
  let [x0, x1, y0, y1] = [w, e, s, n];
  for (let pass = 0; pass <= INTERIOR_REFINES; pass++) {
    const dx = (x1 - x0) / INTERIOR_GRID;
    const dy = (y1 - y0) / INTERIOR_GRID;
    let best: { at: LngLat; score: number; x: number } | undefined;
    for (let i = 0; i <= INTERIOR_GRID; i++) {
      for (let j = 0; j <= INTERIOR_GRID; j++) {
        const lng = x0 + i * dx;
        const at: LngLat = [lng > 180 ? lng - 360 : lng, y0 + j * dy];
        if (!planarContains(planar, lng, at[1])) continue;
        const sc = score([lng, at[1]]);
        found.push({ at, score: sc });
        if (!best || sc > best.score) best = { at, score: sc, x: lng };
      }
    }
    if (!best) break;
    [x0, x1, y0, y1] = [
      best.x - dx,
      best.x + dx,
      Math.max(-90, best.at[1] - dy),
      Math.min(90, best.at[1] + dy),
    ];
  }
  found.sort((a, b) => b.score - a.score);
  const sure = found.find((c) => geoContains(feature, c.at));
  if (sure) return sure.at;
  const g = feature.geometry;
  if (g.type === 'MultiPolygon' && g.coordinates.length > 1) {
    const polygons = g.coordinates.map((coordinates): AreaFeature => ({
      ...feature,
      geometry: { type: 'Polygon', coordinates },
    }));
    const biggest = polygons.reduce((m, p) => (geoArea(p) > geoArea(m) ? p : m));
    const centroid = geoCentroid(biggest);
    return geoContains(biggest, centroid) ? centroid : interiorPoint(biggest);
  }
  // Nothing the grid tried was inside: a sliver thinner than a cell. Try points just inside its
  // boundary before giving up.
  const near = nearBoundaryPoint(feature);
  if (near) return near;
  // Last resort: the centroid, which is NOT confirmed inside.
  return geoCentroid(feature);
}

/** The most triangles `nearBoundaryPoint` tests per ring, to bound its cost on a big boundary. */
export const NEAR_BOUNDARY_TRIES = 100;

/**
 * A point just inside `feature`'s biggest polygon, found without a grid: the centroid of each
 * triangle of three consecutive vertices of each ring (thinned to `NEAR_BOUNDARY_TRIES` per
 * ring), the first that `geoContains` confirms. A sliver's consecutive vertices lie close
 * together on its two edges, so such a triangle falls inside it. Undefined when none does.
 */
function nearBoundaryPoint(feature: AreaFeature): LngLat | undefined {
  const g = feature.geometry;
  const polygons = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  const biggest = polygons
    .map((coordinates): AreaFeature => ({ ...feature, geometry: { type: 'Polygon', coordinates } }))
    .reduce((m, p) => (geoArea(p) > geoArea(m) ? p : m));
  for (const ring of rings(biggest)) {
    const step = Math.max(1, Math.floor((ring.length - 2) / NEAR_BOUNDARY_TRIES));
    for (let i = 0; i + 2 < ring.length; i += step) {
      const [a, b, c] = [ring[i]!, ring[i + 1]!, ring[i + 2]!];
      // Longitudes relative to the first vertex, so a triangle over the antimeridian averages well.
      const dl = (v: number[]) => ((((v[0]! - a[0]!) % 360) + 540) % 360) - 180;
      const lng = a[0]! + (dl(b) + dl(c)) / 3;
      const at: LngLat = [
        lng > 180 ? lng - 360 : lng < -180 ? lng + 360 : lng,
        (a[1]! + b[1]! + c[1]!) / 3,
      ];
      if (geoContains(biggest, at)) return at;
    }
  }
  return undefined;
}

/**
 * A point to rank features by distance from, not to tap: the centroid of the feature's main part,
 * which may lie outside it. Much cheaper than `answerPoint`. Cached per feature object.
 */
export function nearPoint(feature: AreaFeature): LngLat {
  const cached = nearPoints.get(feature);
  if (cached) return cached;
  const point = geoCentroid(mainPart(feature));
  nearPoints.set(feature, point);
  return point;
}

/**
 * A country's or region's answer point: the centroid of its main part (see `mainPart`) when that
 * is inside it, else an interior point of the main part (see `interiorPoint`), since the centroid
 * of a crescent or an archipelago can fall in the sea or the next country. Cached per feature
 * object.
 */
export function answerPoint(feature: AreaFeature): LngLat {
  const cached = answerPoints.get(feature);
  if (cached) return cached;
  const main = mainPart(feature);
  const centroid = geoCentroid(main);
  const point = geoContains(main, centroid) ? centroid : interiorPoint(main);
  answerPoints.set(feature, point);
  return point;
}

/** The id of the first feature that holds `at` on the sphere, if any. */
export function featureAt(features: IdentifiedFeature[], at: LngLat): string | undefined {
  return features.find((f) => geoContains(f, at))?.id;
}

/** Great-circle distance between two points in km. */
export function distanceKm(a: LngLat, b: LngLat): number {
  return geoDistance(a, b) * EARTH_RADIUS_KM;
}

/** Great-circle km from a point to the nearest point of any ring of the feature (holes included). */
function kmToBoundary(feature: AreaFeature, tap: LngLat): number {
  const p = toVec(tap);
  let best = Infinity;
  for (const ring of rings(feature)) {
    for (let i = 0; i + 1 < ring.length; i++) {
      best = Math.min(best, angleToArc(p, toVec(ring[i]!), toVec(ring[i + 1]!)));
    }
  }
  return best * EARTH_RADIUS_KM;
}

/** The run of consecutive ring edges one cap bounds in `borderDistanceKm` (GLB-C01). */
export const BORDER_CHUNK_EDGES = 32;

/** Up to `BORDER_CHUNK_EDGES` consecutive edges of one ring, and a cap over their vertices. */
interface EdgeChunk {
  centre: Vec;
  radius: number;
  /** Per edge, flat: its ends a and b (3 each), the midpoint of its arc (3) and half its length (1). */
  edges: Float64Array;
}

interface PreparedPolygon {
  coordinates: Polygon['coordinates'];
  cap: { centre: Vec; radius: number };
}

interface PreparedShape {
  chunks: EdgeChunk[];
  polygons: PreparedPolygon[];
}

const EDGE_STRIDE = 10;

const TIGHT_CAP_STEPS = 24;

/**
 * A cap around the vertices tighter than `cap`'s, for a polygon that spans a continent: its
 * centre is moved towards the farthest vertex a few times (Badoiu-Clarkson); the radius is still
 * the exact farthest angle from the centre, so every vertex is inside whatever the centre.
 */
function tightCap(vs: Vec[]): { centre: Vec; radius: number } {
  let { centre } = cap(vs);
  for (let k = 1; k <= TIGHT_CAP_STEPS; k++) {
    let far = vs[0]!;
    let farDot = Infinity;
    for (const v of vs) {
      const d = dot(centre, v);
      if (d < farDot) [far, farDot] = [v, d];
    }
    const t = 1 / (k + 1);
    const moved: Vec = [
      centre[0] + (far[0] - centre[0]) * t,
      centre[1] + (far[1] - centre[1]) * t,
      centre[2] + (far[2] - centre[2]) * t,
    ];
    const len = Math.hypot(...moved);
    if (len < 1e-9) break;
    centre = [moved[0] / len, moved[1] / len, moved[2] / len];
  }
  return { centre, radius: Math.max(...vs.map((v) => angle(centre, v))) };
}

const preparedShapes = new WeakMap<AreaFeature, PreparedShape>();

function prepareShape(feature: AreaFeature): PreparedShape {
  const cached = preparedShapes.get(feature);
  if (cached) return cached;
  const g = feature.geometry;
  const polygonCoords = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  const chunks: EdgeChunk[] = [];
  const polygons: PreparedPolygon[] = [];
  for (const coordinates of polygonCoords) {
    // Quantization can collapse a tiny island to a polygon with no ring: it has no shape.
    if (!coordinates[0]?.length) continue;
    polygons.push({ coordinates, cap: tightCap(coordinates[0].map(toVec)) });
    for (const ring of coordinates) {
      let run: Vec[] = []; // a run's edge i goes from run[i] to run[i + 1]
      const flush = () => {
        if (run.length > 1) {
          const edges = new Float64Array((run.length - 1) * EDGE_STRIDE);
          for (let i = 0; i + 1 < run.length; i++) {
            const [a, b] = [run[i]!, run[i + 1]!];
            const sum: Vec = [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
            const len = Math.hypot(...sum);
            // Antipodal ends have no midpoint: a half-length of 180 degrees never prunes.
            const mid = len < 1e-9 ? a : ([sum[0] / len, sum[1] / len, sum[2] / len] as Vec);
            edges.set(
              [...a, ...b, ...mid, len < 1e-9 ? Math.PI : angle(a, b) / 2],
              i * EDGE_STRIDE,
            );
          }
          chunks.push({ ...cap(run), edges });
        }
        run = [];
      };
      for (let i = 0; i + 1 < ring.length; i++) {
        if (isCut(ring[i]!, ring[i + 1]!)) {
          flush();
          continue;
        }
        if (run.length === 0) run.push(toVec(ring[i]!));
        run.push(toVec(ring[i + 1]!));
        if (run.length > BORDER_CHUNK_EDGES) {
          const last = run[run.length - 1]!;
          flush();
          run = [last];
        }
      }
      flush();
    }
  }
  const prepared = { chunks, polygons };
  preparedShapes.set(feature, prepared);
  return prepared;
}

/** Builds and caches `feature`'s edges, which `borderDistanceKm` would on its first measure; no result changes. */
export function prepareBorders(feature: AreaFeature): void {
  prepareShape(feature);
}

/** Whether p, a point on the great circle of the arc a-b (normal n), lies on the shorter arc. */
const onArc = (a: Vec, b: Vec, n: Vec, p: Vec) =>
  dot(cross(a, p), n) >= 0 && dot(cross(p, b), n) >= 0;

/** Angle in radians between the edge at `i` of `x` and the edge at `j` of `y`: 0 when they cross. */
function edgeAngle(x: Float64Array, i: number, y: Float64Array, j: number): number {
  const a: Vec = [x[i]!, x[i + 1]!, x[i + 2]!];
  const b: Vec = [x[i + 3]!, x[i + 4]!, x[i + 5]!];
  const c: Vec = [y[j]!, y[j + 1]!, y[j + 2]!];
  const d: Vec = [y[j + 3]!, y[j + 4]!, y[j + 5]!];
  const n1 = cross(a, b);
  const n2 = cross(c, d);
  const meet = cross(n1, n2);
  const len = Math.hypot(...meet);
  if (len > 1e-12) {
    // The two great circles meet at ±p: the edges cross when one of them lies on both arcs.
    const p: Vec = [meet[0] / len, meet[1] / len, meet[2] / len];
    const q: Vec = [-p[0], -p[1], -p[2]];
    if ((onArc(a, b, n1, p) && onArc(c, d, n2, p)) || (onArc(a, b, n1, q) && onArc(c, d, n2, q)))
      return 0;
  }
  return Math.min(
    angleToArc(a, c, d),
    angleToArc(b, c, d),
    angleToArc(c, a, b),
    angleToArc(d, a, b),
  );
}

/** Whether the first vertex of any polygon of `inner` lies inside a polygon of `outer`. */
function vertexInside(inner: PreparedShape, outer: PreparedShape): boolean {
  for (const { coordinates } of inner.polygons) {
    const vertex = coordinates[0]![0]! as LngLat;
    const vertexVec = toVec(vertex);
    for (const o of outer.polygons) {
      // A vertex inside a polygon lies within its cap, unless that is 90 degrees or more wide,
      // which may not hold its polygon. The cap test spares most `geoContains` calls.
      const maybe = o.cap.radius >= Math.PI / 2 || angle(o.cap.centre, vertexVec) <= o.cap.radius;
      if (maybe && geoContains({ type: 'Polygon', coordinates: o.coordinates }, vertex))
        return true;
    }
  }
  return false;
}

/**
 * The least great-circle distance in km between two shapes: 0 when an edge of one meets or crosses
 * an edge of the other or a vertex of one lies inside the other, else the least endpoint-to-arc
 * distance over every pair of edges (cut edges, `isCut`, left out). Exact for the polygons given;
 * caps around runs of `BORDER_CHUNK_EDGES` edges only skip pairs that cannot beat the best so far.
 */
export function borderDistanceKm(a: AreaFeature, b: AreaFeature): number {
  const pa = prepareShape(a);
  const pb = prepareShape(b);
  if (pa.chunks.length === 0 || pb.chunks.length === 0) return Infinity;
  if (vertexInside(pa, pb) || vertexInside(pb, pa)) return 0;

  // A cap bounds the arcs inside it only below 90 degrees; a wider one gives bound 0.
  const nb = pb.chunks.length;
  const bounds = new Float64Array(pa.chunks.length * nb);
  let seed = 0;
  pa.chunks.forEach((ca, i) => {
    pb.chunks.forEach((cb, j) => {
      const wide = ca.radius >= Math.PI / 2 || cb.radius >= Math.PI / 2;
      const k = i * nb + j;
      // acos of the dot product: centres are unit vectors, and this runs for every pair of chunks.
      const between = Math.acos(Math.min(1, Math.max(-1, dot(ca.centre, cb.centre))));
      bounds[k] = wide ? 0 : Math.max(0, between - ca.radius - cb.radius);
      if (bounds[k] < bounds[seed]!) seed = k;
    });
  });

  let best = Infinity;
  const measure = (k: number) => {
    const ea = pa.chunks[Math.floor(k / nb)]!.edges;
    const eb = pb.chunks[k % nb]!.edges;
    for (let i = 0; i < ea.length && best > 0; i += EDGE_STRIDE) {
      for (let j = 0; j < eb.length && best > 0; j += EDGE_STRIDE) {
        // An arc stays within its half-length of its midpoint: edges too far apart for that skip.
        const between = Math.acos(
          Math.min(
            1,
            Math.max(
              -1,
              ea[i + 6]! * eb[j + 6]! + ea[i + 7]! * eb[j + 7]! + ea[i + 8]! * eb[j + 8]!,
            ),
          ),
        );
        if (between - ea[i + 9]! - eb[j + 9]! >= best) continue;
        best = Math.min(best, edgeAngle(ea, i, eb, j));
      }
    }
  };
  measure(seed); // the closest pair of caps sets a best that prunes most of the rest
  const rest: number[] = [];
  for (let k = 0; k < bounds.length; k++) if (k !== seed && bounds[k]! < best) rest.push(k);
  // Nearest caps first, so the best falls fast and the later pairs are skipped.
  rest.sort((p, q) => bounds[p]! - bounds[q]!);
  for (const k of rest) {
    if (bounds[k]! >= best) break;
    measure(k);
  }
  return best * EARTH_RADIUS_KM;
}

/**
 * Measure a tap against its target, in the quantities `gradeTap` takes. A tap in the target or in
 * any of its `alsoInside` features is inside; a tap outside all of them is as far outside the
 * border as the nearest of them. A place target has no polygon: `inside` is false and
 * the border and size distances are 0.
 */
export function measureTap(target: TapTarget, tap: LngLat): TapMeasurement {
  if ('point' in target) {
    return {
      inside: false,
      kmFromAnswer: distanceKm(tap, target.point),
      kmOutsideBorder: 0,
      featureSizeKm: 0,
    };
  }
  const inside =
    geoContains(target.feature, tap) || (target.alsoInside ?? []).some((f) => geoContains(f, tap));
  return {
    inside,
    kmFromAnswer: distanceKm(tap, target.answer),
    kmOutsideBorder: inside
      ? 0
      : Math.min(
          ...[target.feature, ...(target.alsoInside ?? [])].map((f) => kmToBoundary(f, tap)),
        ),
    // The main part, like the answer point: a far part (Alaska) is not the country's size.
    featureSizeKm: Math.sqrt(geoArea(mainPart(target.feature))) * EARTH_RADIUS_KM,
  };
}
