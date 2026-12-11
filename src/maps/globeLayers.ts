// The globe's style and each mode's sources and layers, as plain data. Only types come from
// MapLibre, so this runs (and is tested) without a browser.
import { geoContains, geoDistance, geoInterpolate } from 'd3-geo';
import type {
  Feature,
  FeatureCollection,
  LineString,
  MultiLineString,
  Point,
  Position,
} from 'geojson';
import type {
  AddLayerObject,
  CustomLayerInterface,
  MapOptions,
  RasterSourceSpecification,
} from 'maplibre-gl';
import type { CountryFeature, RegionFeature } from '../data/loaders';
import type { Place } from '../engine/types';
import { isCut, type AreaFeature, type IdentifiedFeature, type LngLat } from './geo';

export type GlobeStyle = Exclude<MapOptions['style'], string | undefined>;
export type GlobeLayer = Exclude<AddLayerObject, CustomLayerInterface>;
export interface GeoJsonSource {
  type: 'geojson';
  data: FeatureCollection;
}

/** A group of our sources and layers, added and removed together. */
export interface LayerSet {
  sources: Record<string, GeoJsonSource>;
  layers: GlobeLayer[];
}

export const EOX_TILES =
  'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg';
export const EOX_ATTRIBUTION =
  'Sentinel-2 cloudless – <a href="https://s2maps.eu">https://s2maps.eu</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2025)';

/** Every layer and source of ours has an id with this prefix; the imagery's do not. */
export const OUR_PREFIX = 'gt-';

/** The colour of the sphere under the imagery, so a missing tile shows dark blue. */
export const SPHERE_COLOUR = '#0b2545';
/** The space behind the globe. */
export const SPACE_COLOUR = '#05070d';

const BORDER = '#ffffff';
const REGION_BORDER = '#ffd43b';
const HIGHLIGHT = '#ffd43b';
const PLACE_DOT = '#ff922b';
const REVEAL_TARGET = '#40c057';
const REVEAL_PATH = '#ffffff';

/**
 * The coarse backdrop never asks for a tile deeper than this. MapLibre stands in only a coarser
 * tile it already has for one still loading; the backdrop (256 tiles for the whole world at this
 * zoom, kept in the browser by a one-time preload: `backdropCache.ts`) is there to stand in.
 */
export const BACKDROP_MAXZOOM = 4;
/**
 * Below this zoom the detailed imagery would cover the view with the backdrop's own tiles
 * (a 256px raster source covers at `round(zoom + 1)`), so its layer hides and only the backdrop
 * loads and draws them, not both.
 */
export const IMAGERY_MINZOOM = BACKDROP_MAXZOOM - 0.5;
/** The protocol the backdrop's tiles load through: cache first (`backdropCache.ts`). */
export const BACKDROP_PROTOCOL = 'eox-backdrop';
export const BACKDROP_TILES = EOX_TILES.replace(/^https/, BACKDROP_PROTOCOL);

const eoxSource = (tiles: string, maxzoom: number): RasterSourceSpecification => ({
  type: 'raster',
  tiles: [tiles],
  tileSize: 256,
  maxzoom,
  attribution: EOX_ATTRIBUTION,
});

/** Imagery only: no vector basemap, labels, glyphs or sprite. */
export function imageryStyle(): GlobeStyle {
  return {
    version: 8,
    projection: { type: 'globe' },
    // The backdrop first: MapLibre updates sources in this order through one shared request
    // queue, so its tile for a new view asks before the detailed ones.
    sources: {
      'imagery-backdrop': eoxSource(BACKDROP_TILES, BACKDROP_MAXZOOM),
      imagery: eoxSource(EOX_TILES, 14),
    },
    layers: [
      { id: 'sphere', type: 'background', paint: { 'background-color': SPHERE_COLOUR } },
      { id: 'imagery-backdrop', type: 'raster', source: 'imagery-backdrop' },
      { id: 'imagery', type: 'raster', source: 'imagery', minzoom: IMAGERY_MINZOOM },
    ],
    sky: { 'atmosphere-blend': 0 },
  };
}

/** An HTML marker on the globe: a name as text. */
export type GlobeMarker = { kind: 'name'; at: LngLat; text: string };

/** What the globe draws on top of the imagery. Pass a memoised object: a new one redraws. */
export type GlobeMode =
  | { kind: 'bare' }
  | { kind: 'countryBorders'; countries: CountryFeature[] }
  /** `regions` absent: the country has no regions tier (or they failed to load), so its outline only. */
  | { kind: 'regionBorders'; country: CountryFeature; regions?: RegionFeature[] | undefined }
  | { kind: 'highlight'; target: HighlightTarget }
  /**
   * One tier's features, each filled with its colour in `fills` (id → colour) or left unfilled,
   * and `dots` over them. Colours are ones MapLibre parses (hex, `rgb()`), not CSS variables.
   */
  | {
      kind: 'progress';
      features: IdentifiedFeature[];
      fills: Record<string, string>;
      dots?: ProgressDot[] | undefined;
      /** The fill's opacity, 0.55 by default. */
      fillOpacity?: number | undefined;
      /** The id of a feature of `features` to outline in white over the borders. */
      emphasis?: string | undefined;
    };

export type GlobeModeKind = GlobeMode['kind'];

/** A dot in progress mode: a place, or a country too small to see filled, by id. */
export interface ProgressDot {
  id: string;
  at: LngLat;
  colour: string;
}

/** Progress mode's dot layer, which the globe hit-tests a tap against before the features. */
export const PROGRESS_DOTS_LAYER = 'gt-progress-dots';
/** A progress dot's radius in CSS px, at every zoom. */
export const PROGRESS_DOT_RADIUS = 6;

/** The highlighted item with the data for its tier's context borders. */
export type HighlightTarget =
  | { kind: 'country'; feature: CountryFeature; countries: CountryFeature[] }
  | { kind: 'region'; feature: RegionFeature; country: CountryFeature; regions: RegionFeature[] }
  | { kind: 'place'; place: Place; country: CountryFeature; regions?: RegionFeature[] | undefined };

/**
 * The answer shown after a question: the target, and for a tap the tap and the answer point. A
 * multiple-choice answer (L1) has no `tap`.
 */
export interface Reveal {
  target: { kind: 'area'; feature: AreaFeature } | { kind: 'point'; at: LngLat };
  tap?: { at: LngLat; answer: LngLat };
}

const collections = new WeakMap<Feature[], GeoJsonSource>();

/** A source of `features`: the same object for the same array, so the globe can skip `setData`. */
function collection(features: Feature[]): GeoJsonSource {
  let source = collections.get(features);
  if (!source) {
    source = { type: 'geojson', data: { type: 'FeatureCollection', features } };
    collections.set(features, source);
  }
  return source;
}

/** A ring as the lines between its cut edges. */
function ringLines(ring: Position[]): Position[][] {
  const lines: Position[][] = [];
  let current: Position[] = [];
  for (let i = 1; i < ring.length; i++) {
    const a = ring[i - 1]!;
    const b = ring[i]!;
    if (isCut(a, b)) {
      if (current.length) lines.push(current);
      current = [];
    } else {
      if (!current.length) current.push(a);
      current.push(b);
    }
  }
  if (current.length) lines.push(current);
  return lines;
}

const borderLineSets = new WeakMap<AreaFeature[], Feature<MultiLineString>[]>();

/**
 * Each feature's border as lines, for the line layers: its rings without their cut edges (see
 * `isCut`), which a stroked polygon would draw as false borders. Fills keep the polygons. The same
 * array for the same `features`, so `collection` gives the same source.
 */
export function borderLines(features: AreaFeature[]): Feature<MultiLineString>[] {
  let lines = borderLineSets.get(features);
  if (!lines) {
    lines = features.map((f) => {
      const polygons =
        f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
      return {
        type: 'Feature',
        id: f.id,
        properties: f.properties,
        geometry: { type: 'MultiLineString', coordinates: polygons.flat().flatMap(ringLines) },
      };
    });
    borderLineSets.set(features, lines);
  }
  return lines;
}

const line = (id: string, source: string, colour: string, width: number, opacity = 0.85): GlobeLayer => ({
  id,
  type: 'line',
  source,
  paint: { 'line-color': colour, 'line-width': width, 'line-opacity': opacity },
});

const dot = (
  id: string,
  source: string,
  colour: string | ['get', string],
): GlobeLayer => ({
  id,
  type: 'circle',
  source,
  paint: {
    'circle-color': colour,
    'circle-radius': PROGRESS_DOT_RADIUS,
    'circle-stroke-color': '#ffffff',
    'circle-stroke-width': 2,
  },
});

const point = (at: LngLat): Feature<Point> => ({
  type: 'Feature',
  properties: {},
  geometry: { type: 'Point', coordinates: at },
});

const countryBorders = (countries: CountryFeature[]): LayerSet => ({
  sources: { 'gt-countries': collection(borderLines(countries)) },
  layers: [line('gt-country-borders', 'gt-countries', BORDER, 1)],
});

/** A country's region borders (when it has them) and its outline. */
function regionBorders(country: CountryFeature, regions?: RegionFeature[]): LayerSet {
  const outline: LayerSet = {
    sources: { 'gt-country-outline': collection(borderLines([country])) },
    layers: [line('gt-country-outline', 'gt-country-outline', BORDER, 1.5)],
  };
  if (!regions) return outline;
  return {
    sources: { 'gt-regions': collection(borderLines(regions)), ...outline.sources },
    layers: [line('gt-region-borders', 'gt-regions', REGION_BORDER, 1), ...outline.layers],
  };
}

function highlight(target: HighlightTarget): LayerSet {
  const context =
    target.kind === 'country'
      ? countryBorders(target.countries)
      : regionBorders(target.country, target.regions);
  const shown: LayerSet =
    target.kind === 'place'
      ? {
          sources: { 'gt-highlight': collection([point([target.place.lng, target.place.lat])]) },
          layers: [dot('gt-highlight-dot', 'gt-highlight', PLACE_DOT)],
        }
      : {
          sources: {
            'gt-highlight': collection([target.feature]),
            'gt-highlight-border': collection(borderLines([target.feature])),
          },
          layers: [
            {
              id: 'gt-highlight-fill',
              type: 'fill',
              source: 'gt-highlight',
              paint: { 'fill-color': HIGHLIGHT, 'fill-opacity': 0.35 },
            },
            line('gt-highlight-line', 'gt-highlight-border', HIGHLIGHT, 2),
          ],
        };
  return {
    sources: { ...context.sources, ...shown.sources },
    layers: [...context.layers, ...shown.layers],
  };
}

const fillSources = new WeakMap<IdentifiedFeature[], WeakMap<Record<string, string>, GeoJsonSource>>();

/**
 * The fill source: each feature with its colour as a property, so one fill layer draws every one
 * of them. The same source for the same `features` and `fills` objects, so a change of anything
 * else sends no fill data.
 */
function fillSource(features: IdentifiedFeature[], fills: Record<string, string>): GeoJsonSource {
  let byFills = fillSources.get(features);
  if (!byFills) fillSources.set(features, (byFills = new WeakMap()));
  let source = byFills.get(fills);
  if (!source) {
    source = collection(
      features.map((f) => {
        const fill = fills[f.id];
        return { ...f, properties: fill ? { ...f.properties, fill } : f.properties };
      }),
    );
    byFills.set(fills, source);
  }
  return source;
}

const dotSources = new WeakMap<ProgressDot[], GeoJsonSource>();

/** The dots source: the same one for the same `dots` array, so a change of anything else sends no dot data. */
function dotSource(dots: ProgressDot[]): GeoJsonSource {
  let source = dotSources.get(dots);
  if (!source) {
    // MapLibre drops string feature ids, so the id rides as a property.
    source = collection(dots.map(({ id, at, colour }) => ({ ...point(at), properties: { id, colour } })));
    dotSources.set(dots, source);
  }
  return source;
}

const alone = new WeakMap<AreaFeature, AreaFeature[]>();

/** The feature in an array of its own, the same one each time (so `borderLines` is memoised). */
function only(feature: AreaFeature): AreaFeature[] {
  let list = alone.get(feature);
  if (!list) alone.set(feature, (list = [feature]));
  return list;
}

function progress(
  features: IdentifiedFeature[],
  fills: Record<string, string>,
  dots: ProgressDot[] = [],
  fillOpacity = 0.55,
  emphasis?: string,
): LayerSet {
  const emphasised = emphasis === undefined ? undefined : features.find((f) => f.id === emphasis);
  return {
    sources: {
      'gt-progress': fillSource(features, fills),
      'gt-progress-borders': collection(borderLines(features)),
      ...(emphasised ? { 'gt-progress-emphasis': collection(borderLines(only(emphasised))) } : {}),
      ...(dots.length ? { [PROGRESS_DOTS_LAYER]: dotSource(dots) } : {}),
    },
    layers: [
      {
        id: 'gt-progress-fill',
        type: 'fill',
        source: 'gt-progress',
        filter: ['has', 'fill'],
        paint: { 'fill-color': ['get', 'fill'], 'fill-opacity': fillOpacity },
      },
      line('gt-progress-borders', 'gt-progress-borders', BORDER, 1),
      ...(emphasised ? [line('gt-progress-emphasis', 'gt-progress-emphasis', '#ffffff', 3, 1)] : []),
      // Above the fills and borders; absent without dots (the globe's hit test checks for it).
      ...(dots.length ? [dot(PROGRESS_DOTS_LAYER, PROGRESS_DOTS_LAYER, ['get', 'colour'])] : []),
    ],
  };
}

/** The part of MapLibre's `Map` that `applyLayers` calls, so it can be tested without a browser. */
export interface LayerMap {
  getLayer(id: string): unknown;
  removeLayer(id: string): unknown;
  addLayer(layer: GlobeLayer, beforeId?: string): unknown;
  getSource(id: string): unknown;
  addSource(id: string, source: GeoJsonSource): unknown;
  removeSource(id: string): unknown;
}

/**
 * Replace the `prev` group of our layers and sources on `map` with `next` (GLB-C09): a layer whose
 * definition is the same in both stays on the map, the rest of `prev`'s are removed and `next`'s
 * new or changed ones added in order, each below the next staying layer, else below `beforeId`
 * when it is in the style. Staying layers that are not in the same order in both sets are
 * rebuilt with the rest. Sources that stay get their new data (unless it is the same object).
 */
export function applyLayers(map: LayerMap, prev: LayerSet, next: LayerSet, beforeId?: string): void {
  const before = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
  const was = new Map(prev.layers.map((l) => [l.id, JSON.stringify(l)]));
  let stays = next.layers.filter((l) => was.get(l.id) === JSON.stringify(l) && map.getLayer(l.id));
  const stayIds = new Set(stays.map((l) => l.id));
  const order = (layers: GlobeLayer[]) => layers.filter((l) => stayIds.has(l.id)).map((l) => l.id).join();
  if (order(prev.layers) !== order(next.layers)) stays = [];
  const kept = new Set(stays.map((l) => l.id));
  for (const layer of prev.layers) if (!kept.has(layer.id) && map.getLayer(layer.id)) map.removeLayer(layer.id);
  for (const id of Object.keys(prev.sources)) {
    if (!(id in next.sources) && map.getSource(id)) map.removeSource(id);
  }
  for (const [id, source] of Object.entries(next.sources)) {
    const existing = map.getSource(id) as { setData(data: FeatureCollection): unknown } | undefined;
    if (existing) {
      if (prev.sources[id]?.data !== source.data) void existing.setData(source.data);
    } else map.addSource(id, source);
  }
  next.layers.forEach((layer, i) => {
    if (kept.has(layer.id)) return;
    const above = next.layers.slice(i + 1).find((l) => kept.has(l.id));
    map.addLayer(layer, above?.id ?? before);
  });
}

/** The sources and layers a mode draws. */
export function modeLayers(mode: GlobeMode): LayerSet {
  switch (mode.kind) {
    case 'bare':
      return { sources: {}, layers: [] };
    case 'countryBorders':
      return countryBorders(mode.countries);
    case 'regionBorders':
      return regionBorders(mode.country, mode.regions);
    case 'highlight':
      return highlight(mode.target);
    case 'progress':
      return progress(mode.features, mode.fills, mode.dots, mode.fillOpacity, mode.emphasis);
  }
}

/**
 * The reveal's target outline (a dot for a point) and, for a tap, the great-circle path from the
 * tap to the answer.
 */
export function revealLayers(reveal: Reveal): LayerSet {
  const { target, tap } = reveal;
  const shown: LayerSet = {
    sources: {
      'gt-reveal-target': collection(
        target.kind === 'area' ? borderLines([target.feature]) : [point(target.at)],
      ),
    },
    layers: [
      target.kind === 'area'
        ? line('gt-reveal-target-line', 'gt-reveal-target', REVEAL_TARGET, 2.5)
        : dot('gt-reveal-target-dot', 'gt-reveal-target', REVEAL_TARGET),
    ],
  };
  if (!tap) return shown;
  const path: Feature<LineString> = {
    type: 'Feature',
    properties: {},
    geometry: { type: 'LineString', coordinates: greatCircle(tap.at, tap.answer) },
  };
  return {
    sources: { ...shown.sources, 'gt-reveal-path': collection([path]) },
    layers: [
      ...shown.layers,
      {
        id: 'gt-reveal-path',
        type: 'line',
        source: 'gt-reveal-path',
        paint: { 'line-color': REVEAL_PATH, 'line-width': 2, 'line-dasharray': [2, 1] },
      },
    ],
  };
}

/**
 * The great circle from `a` to `b` as points about a degree apart, with longitudes unwrapped so
 * that consecutive points never differ by more than 180°: a path over the antimeridian runs past
 * ±180 instead of jumping back across the world.
 */
export function greatCircle(a: LngLat, b: LngLat): LngLat[] {
  const steps = Math.max(1, Math.ceil((geoDistance(a, b) * 180) / Math.PI));
  // Between exact antipodes every great circle joins them, so geoInterpolate's points are rounding
  // noise: finite, but with no one direction (the path zigzags).
  const at = geoInterpolate(a, b);
  const points: LngLat[] = [];
  for (let i = 0; i <= steps; i++) {
    // The ends exactly as given; interpolation drifts them by a rounding error.
    const [lng, lat] = i === 0 ? a : i === steps ? b : at(i / steps);
    const prev = points[i - 1];
    const unwrapped = prev ? lng + 360 * Math.round((prev[0] - lng) / 360) : lng;
    points.push([unwrapped, lat]);
  }
  return points;
}

/** The id of the first feature that holds `at` on the sphere, if any. */
export function featureAt(features: IdentifiedFeature[], at: LngLat): string | undefined {
  return features.find((f) => geoContains(f, at))?.id;
}

/** The map's zoom-in limit; `setMinZoom` throws above it. */
export const MAX_ZOOM = 14;
/** The lowest zoom MapLibre accepts for `minZoom`; `setMinZoom` throws below it. */
export const LOWEST_ZOOM = -2;

/** MapLibre's default vertical field of view, in degrees. */
export const FOV_DEG = (Math.atan(0.75) * 180) / Math.PI;

/**
 * The zoom (at the equator) at which the whole sphere fits a `width` × `height` container with a
 * 5% margin on each side. At the equator the sphere's radius is `512 · 2^zoom / (2π)` CSS px, but
 * MapLibre views it through a perspective camera `d` px from its near surface (`d` set by the
 * container's height and the field of view), so its outline on screen is the smaller
 * `d · R / √(d² + 2dR)`. Solved for R. Clamped to [LOWEST_ZOOM, MAX_ZOOM], the range `setMinZoom`
 * accepts on our map; a container with no size (or a non-finite one) gets LOWEST_ZOOM.
 */
export function fittedZoom(width: number, height: number): number {
  if (!(width > 0 && height > 0 && Number.isFinite(width) && Number.isFinite(height))) {
    return LOWEST_ZOOM;
  }
  const visible = (0.9 * Math.min(width, height)) / 2;
  const d = height / 2 / Math.tan((FOV_DEG * Math.PI) / 360);
  const radius = (visible * visible + visible * Math.hypot(visible, d)) / d;
  const zoom = Math.log2((radius * 2 * Math.PI) / 512);
  return Math.min(MAX_ZOOM, Math.max(LOWEST_ZOOM, zoom));
}
