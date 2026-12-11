import * as maplibregl from 'maplibre-gl';
import type { GeoJSONSource, MapMouseEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { useEffect, useImperativeHandle, useRef, useState, type Ref, type RefObject } from 'react';
import { backdropLoader, browserEnv, preloadBackdrop, shouldPreload } from './backdropCache';
import { featureBounds, NEIGHBOURHOOD_VIEW_KM, pairBounds, spanZoom, unionBounds } from './camera';
import type { AreaFeature, LngLat } from './geo';
import classes from './Globe.module.css';
import {
  BACKDROP_PROTOCOL,
  featureAt,
  fittedZoom,
  modeLayers,
  OUR_PREFIX,
  PROGRESS_DOTS_LAYER,
  revealLayers,
  SPACE_COLOUR,
  type GlobeMarker,
  type GlobeMode,
  type LayerSet,
  type ProgressDot,
  type Reveal,
} from './globeLayers';
import {
  DOT_DRAWN_PX,
  DOT_SLACK_PX,
  FIT_PADDING,
  FITTED_EPSILON,
  HOLD_MS,
  HOLD_RING_DELAY_MS,
  HOLD_RING_ARC,
  HOLD_RING_RADIUS,
  HOLD_RING_SHADOW,
  HOLD_RING_SHADOW_PX,
  HOLD_RING_TRACK,
  HOLD_RING_TRACK_OPACITY,
  HOLD_RING_WIDTH,
  HOLD_SLOP_PX,
  latAllowance,
  mapOptions,
  MAX_PIXEL_RATIO,
  NAME_MARKER_MAX_WIDTH,
  NAME_MARKER_OFFSET,
  OFF_GLOBE_PX,
  REVEAL_ANSWER_PIN,
  REVEAL_PADDING,
  REVEAL_TAP_PIN,
  START,
  WIDE_SCREEN,
} from './globeOptions';
import { createHold, holdEnds, type Hold, type HoldSettings } from './hold';

export interface GlobeHandle {
  /** Fly to frame the feature's main part. */
  fitFeature(feature: AreaFeature): void;
  /** Fly to centre `at`, showing about `km` of ground across the globe's shorter side. */
  flyToSpan(at: LngLat, km: number): void;
  /** Fly to frame both points (and `feature`'s main part, when given), never closer than
   * `NEIGHBOURHOOD_VIEW_KM` across, with room around them for the pins and the name. */
  fitPoints(a: LngLat, b: LngLat, feature?: AreaFeature): void;
  /** Fly to the opening view's zoom, the whole sphere, centred on `at` (by default where it starts). */
  worldView(at?: LngLat): void;
  /** Stop any flight where it has reached, then ease out, centre kept, to about `km` across the
   * globe's shorter side; a view already that wide or wider (or at the minimum zoom) does not move. */
  zoomOut(km: number): void;
  /** Stop a camera flight where it has reached (and drop one held for the opening jump). */
  stop(): void;
  /** Run `fn` once, after a render frame, when no camera movement is in progress (a drag made
   * before it and its glide included, which wait for their end); returns a function that cancels it. */
  whenStill(fn: () => void): () => void;
}

/** What the test hook reports of a marker: `reveal` for the reveal's tap and answer pins. */
export interface MarkerReading {
  kind: GlobeMarker['kind'] | 'reveal';
  text: string;
  lngLat: LngLat;
}

/** Progress mode as the test hook reports it. */
export interface ProgressReading {
  fills: Record<string, string>;
  dots: ProgressDot[];
  features: string[];
  fillOpacity: number | undefined;
  emphasis: string | undefined;
}

/** Dev builds only: what e2e specs read off the mounted globe. */
export interface GlobeTestHook {
  /** A point's position in viewport CSS pixels. */
  project(at: LngLat): { x: number; y: number };
  center(): LngLat;
  zoom(): number;
  /** The zoom-out limit: the zoom (at the equator) that fits the whole sphere in the container. */
  minZoom(): number;
  /** Move the camera at once, stopping any flight: to bring a target into view before a tap. */
  jumpTo(at: LngLat, zoom: number): void;
  /** Our layers now in the style, bottom to top (the imagery's excluded). */
  layerIds(): string[];
  /** A number of its own for each map instance created, so a spec can tell it is the same map. */
  instanceId(): number;
  /** The HTML markers now on the globe, in the order they were added. */
  markers(): MarkerReading[];
  /** A camera movement is in progress (MapLibre's isMoving). */
  moving(): boolean;
  /**
   * In progress mode, its fills (id → colour), dots, the ids of its features, its fill opacity (if
   * set) and the id it outlines (if any); null in any other mode.
   */
  progress(): ProgressReading | null;
}

declare global {
  interface Window {
    __globe?: GlobeTestHook;
  }
}

export interface GlobeProps {
  mode: GlobeMode;
  /** Shown over any mode; absent or null shows none. Pass a memoised object: a new one redraws. */
  reveal?: Reveal | null | undefined;
  /** HTML markers over any mode. Pass a memoised array: a new one re-adds them. */
  markers?: GlobeMarker[] | undefined;
  /** A tap on the globe (not a drag, not the space around it), lng in [-180, 180]. Not in progress mode. */
  onTap?: ((at: LngLat) => void) | undefined;
  /** Progress mode: a tap on one of its dots, else inside one of its features, by id; null for a tap on neither. */
  onSelect?: ((id: string | null) => void) | undefined;
  /** Progress mode: the dot or feature the mouse is over, by id, or null; reported when it changes. */
  onHover?: ((id: string | null) => void) | undefined;
  /** A press held until its ring filled (GLB-C20): the point pressed, lng in [-180, 180]. Not in progress mode. */
  onHold?: ((at: LngLat) => void) | undefined;
  ref?: Ref<GlobeHandle>;
}

// MapLibre looks for its worker next to its own module, which Vite's bundling moves: point it at
// the worker file as Vite serves (and, in a build, emits) it.
maplibregl.setWorkerUrl(workerUrl);
// The backdrop's tiles load cache first, and once per page every one of them is preloaded
// (GLB-C19).
maplibregl.addProtocol(BACKDROP_PROTOCOL, backdropLoader());
let backdropPreloadStarted = false;

/** Map instances created so far, for the test hook's `instanceId`. */
let instancesCreated = 0;

export const NO_WEBGL = "This browser can't draw the globe: WebGL is off or unsupported.";

const EMPTY: LayerSet = { sources: {}, layers: [] };

/** The id of the progress dot drawn nearest `point` and within `r` CSS px of it, if any. */
function dotAt(map: maplibregl.Map, point: maplibregl.Point, r: number): string | undefined {
  if (!map.getLayer(PROGRESS_DOTS_LAYER)) return undefined;
  let nearest: { id: string; px: number } | undefined;
  const hits = map.queryRenderedFeatures(
    [
      [point.x - r, point.y - r],
      [point.x + r, point.y + r],
    ],
    { layers: [PROGRESS_DOTS_LAYER] },
  );
  for (const hit of hits) {
    if (hit.geometry.type !== 'Point') continue;
    const at = map.project(hit.geometry.coordinates as LngLat);
    const px = Math.hypot(at.x - point.x, at.y - point.y);
    if (px <= r && (!nearest || px < nearest.px)) nearest = { id: String(hit.properties.id), px };
  }
  return nearest?.id;
}

/**
 * Replace the `prev` group of our layers and sources with `next`: sources that stay get their
 * new data (unless it is the same object), the rest are removed or added. Layers go below
 * `beforeId` when it is in the style.
 */
function applyLayers(map: maplibregl.Map, prev: LayerSet, next: LayerSet, beforeId?: string) {
  for (const layer of prev.layers) if (map.getLayer(layer.id)) map.removeLayer(layer.id);
  for (const id of Object.keys(prev.sources)) {
    if (!(id in next.sources) && map.getSource(id)) map.removeSource(id);
  }
  for (const [id, source] of Object.entries(next.sources)) {
    const existing = map.getSource<GeoJSONSource>(id);
    if (existing) {
      if (prev.sources[id]?.data !== source.data) void existing.setData(source.data);
    } else map.addSource(id, source);
  }
  const before = beforeId && map.getLayer(beforeId) ? beforeId : undefined;
  for (const layer of next.layers) map.addLayer(layer, before);
}

/** The zoom that fits the whole sphere in the container as it is now. */
function fitContainer(container: HTMLElement) {
  const { width, height } = container.getBoundingClientRect();
  return fittedZoom(width, height);
}

/**
 * The attribution control: in full on wide screens; at phone width, compact and collapsed to the
 * ⓘ button, so the text does not cover the sphere (MapLibre's compact control starts expanded
 * until a drag). Placed again when the screen crosses the width. Returns its cleanup.
 */
function attachAttribution(map: maplibregl.Map, container: HTMLElement): () => void {
  const wide = window.matchMedia(WIDE_SCREEN);
  let attribution: maplibregl.AttributionControl | null = null;
  const collapseAttribution = () => {
    const el = container.querySelector('.maplibregl-ctrl-attrib');
    // The control turns compact once it has text, after the imagery source has loaded.
    if (!el?.classList.contains('maplibregl-compact')) return;
    el.classList.remove('maplibregl-compact-show');
    map.off('styledata', collapseAttribution);
    map.off('sourcedata', collapseAttribution);
  };
  const placeAttribution = () => {
    map.off('styledata', collapseAttribution);
    map.off('sourcedata', collapseAttribution);
    if (attribution) map.removeControl(attribution);
    attribution = new maplibregl.AttributionControl({ compact: !wide.matches });
    map.addControl(attribution);
    if (wide.matches) return;
    map.on('styledata', collapseAttribution);
    map.on('sourcedata', collapseAttribution);
    collapseAttribution();
  };
  placeAttribution();
  wide.addEventListener('change', placeAttribution);
  return () => wide.removeEventListener('change', placeAttribution);
}

/**
 * Follow the screen's pixel ratio when it changes (another monitor, browser zoom). A media
 * query matches one ratio, so each change re-arms it for the new one. Returns its cleanup.
 */
function attachPixelRatio(map: maplibregl.Map): () => void {
  let ratioQuery: MediaQueryList;
  const watchRatio = () => {
    ratioQuery = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    ratioQuery.addEventListener('change', onRatioChange, { once: true });
  };
  const onRatioChange = () => {
    map.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
    watchRatio();
  };
  watchRatio();
  return () => ratioQuery.removeEventListener('change', onRatioChange);
}

/**
 * A lost context drops the style (MapLibre keeps a snapshot of it): stop applying layers
 * until the snapshot, restored with the context, has loaded. The layer effects then diff
 * the current props against `applied`, which describes what the snapshot holds.
 */
function attachContextLoss(
  map: maplibregl.Map,
  setFailed: (failed: boolean) => void,
  setReadyMap: (map: maplibregl.Map | null) => void,
  onLost: () => void,
) {
  map.on('webglcontextlost', () => {
    onLost();
    setFailed(true);
    setReadyMap(null);
  });
  map.on('webglcontextrestored', () => {
    setFailed(false);
    map.once('style.load', () => setReadyMap(map));
  });
}

type Latest = RefObject<{
  mode: GlobeMode;
  onTap: GlobeProps['onTap'];
  onSelect: GlobeProps['onSelect'];
  onHover: GlobeProps['onHover'];
  onHold: GlobeProps['onHold'];
}>;
type CameraState = RefObject<{ opened: boolean; held: ((map: maplibregl.Map) => void) | null }>;
type ShownMarkers = RefObject<Map<maplibregl.Marker, Omit<MarkerReading, 'lngLat'>>>;

/** A tap on the globe: `onTap` with where, or in progress mode `onSelect` with the dot or feature. */
function attachTap(map: maplibregl.Map, latest: Latest, heldClick: RefObject<boolean>) {
  map.on('click', (e: MapMouseEvent) => {
    // The release that ends a completed hold is not a tap (GLB-C20).
    if (heldClick.current) return;
    // A tap on a reveal marker is not a tap on the globe.
    const target = e.originalEvent.target;
    if (target instanceof Element && target.closest('.maplibregl-marker')) return;
    const back = map.project(e.lngLat);
    if (Math.hypot(back.x - e.point.x, back.y - e.point.y) > OFF_GLOBE_PX) return;
    const { lng, lat } = e.lngLat.wrap();
    const { mode: current, onTap: tap, onSelect: select } = latest.current;
    if (current.kind === 'progress') {
      // A tap on a dot as drawn is the dot's, as it sits over the features. A tap beside it is
      // the feature's it lands in; only a tap in no feature gets a fingertip's slack to a dot.
      const id =
        dotAt(map, e.point, DOT_DRAWN_PX) ??
        featureAt(current.features, [lng, lat]) ??
        dotAt(map, e.point, DOT_SLACK_PX);
      select?.(id ?? null);
    } else {
      tap?.([lng, lat]);
    }
  });
}

/**
 * What the mouse is over in progress mode (GLB-C11 step 4): `onHover` with the dot or feature
 * under it, when that changes. At most one hit test per animation frame, none while the camera
 * moves; the first one after it stops is on the next `mousemove`. Returns the detach, and a reset
 * that forgets what is shown and the pointer cursor without calling `onHover` (for when the page
 * or the mode that was listening changes).
 */
function attachHover(map: maplibregl.Map, latest: Latest): { detach: () => void; reset: () => void } {
  const canvas = map.getCanvas();
  let frame = 0;
  let shown: string | null = null;
  let moved: MapMouseEvent | null = null;

  const report = (id: string | null) => {
    canvas.style.cursor = id === null ? '' : 'pointer';
    if (id === shown) return;
    shown = id;
    latest.current.onHover?.(id);
  };
  const hit = (e: MapMouseEvent): string | null => {
    const current = latest.current.mode;
    if (current.kind !== 'progress') return null;
    // The space around the sphere unprojects to a point on its edge: not a hit.
    const back = map.project(e.lngLat);
    if (Math.hypot(back.x - e.point.x, back.y - e.point.y) > OFF_GLOBE_PX) return null;
    const { lng, lat } = e.lngLat.wrap();
    return dotAt(map, e.point, DOT_DRAWN_PX) ?? featureAt(current.features, [lng, lat]) ?? null;
  };
  const test = () => {
    frame = 0;
    if (moved && !map.isMoving()) report(hit(moved));
  };
  const onMove = (e: MapMouseEvent) => {
    if (!latest.current.onHover) return;
    moved = e;
    if (!frame && !map.isMoving()) frame = requestAnimationFrame(test);
  };
  const onOut = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    moved = null;
    report(null);
  };
  map.on('mousemove', onMove);
  map.on('mouseout', onOut);
  const reset = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    moved = null;
    shown = null;
    canvas.style.cursor = '';
  };
  const detach = () => {
    cancelAnimationFrame(frame);
    map.off('mousemove', onMove);
    map.off('mouseout', onOut);
  };
  return { detach, reset };
}

/** Where the hold ring is drawn, in the globe's own CSS px; `id` is the press, so each press mounts a fresh ring. */
interface RingAt {
  id: number;
  x: number;
  y: number;
}

/**
 * Press and hold (GLB-C20): the pointer events on the map's container feed a hold state machine,
 * which shows the ring through `setRing` and calls the latest `onHold` once the ring fills. Returns
 * the hold, for the page's settings to cancel, and a flag set while the click that ends a
 * completed hold is due.
 */
function attachHold(
  map: maplibregl.Map,
  container: HTMLElement,
  latest: Latest,
  setRing: (at: RingAt | null) => void,
  heldClick: { current: boolean },
): { hold: Hold; detach: () => void } {
  let origin = { left: 0, top: 0 };
  let presses = 0;
  const hold = createHold({
    ms: HOLD_MS,
    slop: HOLD_SLOP_PX,
    schedule: (fn, ms) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
    ring: (centre) => setRing(centre && { id: ++presses, x: centre.x - origin.left, y: centre.y - origin.top }),
    fire: (at) => {
      const { mode, onHold } = latest.current;
      if (mode.kind === 'progress' || !onHold) return;
      heldClick.current = true;
      onHold(at);
    },
  });
  const touches = new Set<number>();

  const onDown = (e: PointerEvent) => {
    heldClick.current = false;
    hold.down(e.pointerId);
    const otherTouch = touches.size > 0;
    if (e.pointerType === 'touch') touches.add(e.pointerId);
    const { mode, onHold } = latest.current;
    if (!onHold || mode.kind === 'progress') return;
    if (e.pointerType === 'touch' ? otherTouch : e.button !== 0 || e.ctrlKey) return;
    if (e.target instanceof Element && e.target.closest('.maplibregl-marker, .maplibregl-ctrl')) return;
    const rect = container.getBoundingClientRect();
    const point: [number, number] = [e.clientX - rect.left, e.clientY - rect.top];
    const back = map.project(map.unproject(point));
    if (Math.hypot(back.x - point[0], back.y - point[1]) > OFF_GLOBE_PX) return;
    // The ground under the press stays put while the ring fills.
    map.stop();
    origin = rect;
    hold.start(e.pointerId, e.clientX, e.clientY, map.unproject(point).wrap().toArray());
  };
  const onMove = (e: PointerEvent) => hold.move(e.pointerId, e.clientX, e.clientY);
  const onEnd = (e: PointerEvent) => {
    touches.delete(e.pointerId);
    hold.up(e.pointerId);
  };
  const onWheel = () => hold.cancel();
  const onContextMenu = (e: Event) => {
    // The attribution's links keep their menu (GLB-C20).
    if (e.target instanceof Element && e.target.closest('.maplibregl-ctrl')) return;
    e.preventDefault();
  };

  container.addEventListener('pointerdown', onDown);
  container.addEventListener('wheel', onWheel, { passive: true });
  container.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onEnd);
  window.addEventListener('pointercancel', onEnd);
  return {
    hold,
    detach: () => {
      hold.cancel();
      container.removeEventListener('pointerdown', onDown);
      container.removeEventListener('wheel', onWheel);
      container.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onEnd);
      window.removeEventListener('pointercancel', onEnd);
    },
  };
}

/** What the resize fit and the opening share. */
interface FitState {
  /** The zoom-out limit now in force (the fit at the equator). */
  fitted: number;
  /** The fit before the first resize during the movement in progress, if one came. */
  beforeMove: number | null;
}

/**
 * MapLibre watches the container's size and fires `resize`: refit the zoom-out limit to it.
 * A view the user had not zoomed in follows the new fit, so a shrunk container still shows
 * the whole sphere; a zoomed-in view keeps its zoom, unless it is now past the limit, when
 * MapLibre pulls it in to it. The centre stays. A camera movement is left to finish: `jumpTo`
 * would stop it (a page's column often changes height just as its first question flies).
 * When it ends at the fit from before the resize (a `worldView` flight aims at the minZoom
 * of when it started), it follows the new fit then.
 */
function attachFit(
  map: maplibregl.Map,
  container: HTMLElement,
  camera: CameraState,
  state: FitState,
) {
  const atFit = (zoom: number) =>
    map.getZoom() <= zoom + latAllowance(map.getCenter().lat) + FITTED_EPSILON;
  const followFit = () => map.jumpTo({ zoom: state.fitted + latAllowance(map.getCenter().lat) });
  map.on('resize', () => {
    // Hidden (a page hides the globe at phone width): nothing to fit until it shows again.
    if (container.clientWidth === 0 || container.clientHeight === 0) return;
    const zoom = fitContainer(container);
    if (!Number.isFinite(zoom)) return;
    const moving = map.isMoving();
    if (moving) state.beforeMove ??= state.fitted;
    const follows = camera.current.opened && !moving && atFit(state.fitted);
    state.fitted = zoom;
    map.setMinZoom(zoom);
    if (follows) followFit();
  });
  map.on('moveend', () => {
    // `setMinZoom` fires one mid-flight when it pulls the zoom in: wait for the flight's own.
    if (state.beforeMove === null || map.isMoving()) return;
    const before = state.beforeMove;
    state.beforeMove = null;
    if (camera.current.opened && atFit(before)) followFit();
  });
}

/** Once the first view is in, keep the whole world's backdrop for later, a tile at a time
 * whenever the map is idle, so it never competes with the learner's moves. */
function startBackdropPreload(map: maplibregl.Map) {
  map.once('idle', () => {
    if (backdropPreloadStarted || !shouldPreload(navigator)) return;
    backdropPreloadStarted = true;
    const idle = () =>
      !map.isMoving() && map.areTilesLoaded()
        ? Promise.resolve()
        : new Promise<void>((done) => map.once('idle', () => done()));
    void preloadBackdrop(browserEnv(), idle);
  });
}

/** Dev builds: mark the container ready and publish the test hook `window.__globe`. */
function installTestHook(
  map: maplibregl.Map,
  container: HTMLElement,
  shownMarkers: ShownMarkers,
  latest: Latest,
  instanceId: number,
) {
  // Ready once the camera has settled after the opening jump and the first tiles are in.
  const markReady = () => {
    if (map.isMoving()) map.once('idle', markReady);
    else container.dataset.ready = 'true';
  };
  map.once('idle', markReady);
  window.__globe = {
    project: (at) => {
      const p = map.project(at);
      const box = container.getBoundingClientRect();
      return { x: box.left + p.x, y: box.top + p.y };
    },
    center: () => map.getCenter().toArray(),
    zoom: () => map.getZoom(),
    moving: () => map.isMoving(),
    minZoom: () => map.getMinZoom(),
    jumpTo: (at, zoom) => map.jumpTo({ center: at, zoom }),
    layerIds: () =>
      map
        .getStyle()
        .layers.map((l) => l.id)
        .filter((id) => id.startsWith(OUR_PREFIX)),
    instanceId: () => instanceId,
    markers: () =>
      [...shownMarkers.current].map(([marker, reading]) => ({
        ...reading,
        lngLat: marker.getLngLat().toArray(),
      })),
    progress: () => {
      const current = latest.current.mode;
      return current.kind === 'progress'
        ? {
            fills: current.fills,
            dots: current.dots ?? [],
            features: current.features.map((f) => f.id),
            fillOpacity: current.fillOpacity,
            emphasis: current.emphasis,
          }
        : null;
    },
  };
}

/**
 * The opening, at the style, not `load`, which also waits for the first imagery tiles: fit the
 * zoom-out limit and jump to the first view, run the camera call held for it, and mark the map
 * ready. Returns its cleanup (the dev test hook goes).
 */
function attachOpening(
  map: maplibregl.Map,
  ctx: {
    container: HTMLElement;
    camera: CameraState;
    fitState: FitState;
    latest: Latest;
    shownMarkers: ShownMarkers;
    instanceId: number;
    setReadyMap: (map: maplibregl.Map | null) => void;
  },
): () => void {
  const { container, camera, fitState, latest, shownMarkers, instanceId, setReadyMap } = ctx;
  map.once('style.load', () => {
    // The container may have changed size since the map was made: fit to it as it is now.
    const minZoom = fitContainer(container);
    fitState.fitted = minZoom;
    map.setMinZoom(minZoom);
    // MapLibre's globe grows by 1 / cos(lat) at a zoom, and its minZoom is the zoom at the
    // equator (it clamps to minZoom + log2(cos lat)): this zoom, below minZoom, fits the whole
    // sphere at the starting latitude. Only now, in globe projection: before the style loads,
    // the zoom is clamped to minZoom without that allowance.
    map.jumpTo({ zoom: minZoom + latAllowance(START[1]) });
    camera.current.opened = true;
    camera.current.held?.(map);
    camera.current.held = null;
    setReadyMap(map);
    startBackdropPreload(map);
    if (import.meta.env.DEV) installTestHook(map, container, shownMarkers, latest, instanceId);
  });
  return () => {
    if (import.meta.env.DEV) delete window.__globe;
  };
}

/**
 * The ring around a press: a track circle and an arc. It is hidden until `HOLD_RING_DELAY_MS` after
 * the press (CSS animation, show only), so a press that turns into a drag shows none; then the arc
 * grows clockwise from the top, empty to full at `HOLD_MS`.
 */
function HoldRing({ at }: { at: RingAt }) {
  const half = HOLD_RING_RADIUS + HOLD_RING_WIDTH / 2 + HOLD_RING_SHADOW_PX * 2;
  const circle = { cx: half, cy: half, r: HOLD_RING_RADIUS, fill: 'none', strokeWidth: HOLD_RING_WIDTH };
  return (
    <svg
      data-testid="hold-ring"
      className={classes.ring}
      width={half * 2}
      height={half * 2}
      style={{
        left: at.x - half,
        top: at.y - half,
        pointerEvents: 'none',
        ['--hold-ms' as string]: `${HOLD_MS}ms`,
        ['--ring-delay' as string]: `${HOLD_RING_DELAY_MS}ms`,
      }}
      aria-hidden="true"
    >
      <circle {...circle} stroke={HOLD_RING_TRACK} strokeOpacity={HOLD_RING_TRACK_OPACITY} />
      <circle
        {...circle}
        className={classes.ringArc}
        pathLength={1}
        stroke={HOLD_RING_ARC}
        transform={`rotate(-90 ${half} ${half})`}
        style={{ filter: `drop-shadow(0 0 ${HOLD_RING_SHADOW_PX}px ${HOLD_RING_SHADOW})` }}
      />
    </svg>
  );
}

/**
 * The MapLibre globe: EOX imagery in globe projection, north up, with our layers for `mode` and
 * `reveal` on top. One map per mount; props update its layers in place. Map movement never
 * re-renders it.
 */
export default function Globe({ mode, reveal, markers, onTap, onSelect, onHover, onHold, ref }: GlobeProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [failed, setFailed] = useState(false);
  // The mounted map once its style has loaded; null before that and after it is removed.
  const [readyMap, setReadyMap] = useState<maplibregl.Map | null>(null);
  // The latest props, for the map's event handlers, which are bound once.
  const latest = useRef({ mode, onTap, onSelect, onHover, onHold });
  useEffect(() => {
    latest.current = { mode, onTap, onSelect, onHover, onHold };
  });
  // The hold ring's centre while a hold is live, and the live hold, for the settings to cancel.
  const [ring, setRing] = useState<RingAt | null>(null);
  const holdRef = useRef<Hold | null>(null);
  const resetHover = useRef<(() => void) | null>(null);
  // A page that stops listening for holds, or another page's mode, ends a hold under way.
  const heldSettings = useRef<HoldSettings>({ mode, onHold });
  useEffect(() => {
    if (holdEnds(heldSettings.current, { mode, onHold })) holdRef.current?.cancel();
    heldSettings.current = { mode, onHold };
  }, [mode, onHold]);
  const applied = useRef({ mode: EMPTY, reveal: EMPTY });
  // The HTML markers now on the map, for the test hook.
  const shownMarkers = useRef(new Map<maplibregl.Marker, Omit<MarkerReading, 'lngLat'>>());
  // Camera calls through the handle before the opening jump, which would undo them: the last one
  // is held and runs right after it.
  const camera = useRef<{ opened: boolean; held: ((map: maplibregl.Map) => void) | null }>({
    opened: false,
    held: null,
  });

  useEffect(() => {
    const container = containerRef.current!;
    const mountZoom = fitContainer(container);
    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        ...mapOptions(mountZoom),
        container,
        pixelRatio: Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO),
      });
    } catch (error) {
      console.error(error);
      // Deferred, so the effect itself does not set state.
      queueMicrotask(() => setFailed(true));
      return;
    }
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();
    mapRef.current = map;
    const instanceId = ++instancesCreated;

    const detachAttribution = attachAttribution(map, container);
    const detachPixelRatio = attachPixelRatio(map);
    attachContextLoss(map, setFailed, setReadyMap, () => holdRef.current?.cancel());
    const heldClick = { current: false };
    const holding = attachHold(map, container, latest, setRing, heldClick);
    holdRef.current = holding.hold;
    attachTap(map, latest, heldClick);
    const hover = attachHover(map, latest);
    resetHover.current = hover.reset;
    const fitState: FitState = { fitted: mountZoom, beforeMove: null };
    attachFit(map, container, camera, fitState);
    const detachOpening = attachOpening(map, {
      container,
      camera,
      fitState,
      latest,
      shownMarkers,
      instanceId,
      setReadyMap,
    });

    return () => {
      holding.detach();
      hover.detach();
      resetHover.current = null;
      holdRef.current = null;
      detachPixelRatio();
      detachAttribution();
      detachOpening();
      map.remove();
      mapRef.current = null;
      applied.current = { mode: EMPTY, reveal: EMPTY };
      camera.current = { opened: false, held: null };
      setReadyMap(null);
    };
  }, []);

  // Hover reporting is for progress mode with a listener: once either goes, what was shown is stale.
  const hovering = mode.kind === 'progress' && !!onHover;
  useEffect(() => {
    if (!hovering) resetHover.current?.();
  }, [hovering]);

  useEffect(() => {
    const map = readyMap;
    if (!map) return;
    const next = modeLayers(mode);
    // Below the reveal, which stays on top.
    applyLayers(map, applied.current.mode, next, applied.current.reveal.layers[0]?.id);
    applied.current.mode = next;
  }, [mode, readyMap]);

  useEffect(() => {
    const map = readyMap;
    if (!map) return;
    const next = reveal ? revealLayers(reveal) : EMPTY;
    applyLayers(map, applied.current.reveal, next);
    applied.current.reveal = next;
    if (!reveal?.tap) return;
    const shown = shownMarkers.current;
    const added = [
      // Hidden, not faded, on the far side: a faint pin there looks like it is on the near side.
      new maplibregl.Marker({ color: REVEAL_TAP_PIN, opacityWhenCovered: '0' }).setLngLat(reveal.tap.at).addTo(map),
      new maplibregl.Marker({ color: REVEAL_ANSWER_PIN, opacityWhenCovered: '0' }).setLngLat(reveal.tap.answer).addTo(map),
    ];
    for (const m of added) shown.set(m, { kind: 'reveal', text: '' });
    return () =>
      added.forEach((m) => {
        m.remove();
        shown.delete(m);
      });
  }, [reveal, readyMap]);

  useEffect(() => {
    const map = readyMap;
    if (!map || !markers?.length) return;
    const shown = shownMarkers.current;
    const added = markers.map((m) => {
      const element = document.createElement('div');
      element.className = classes.name!;
      element.textContent = m.text;
      element.style.maxWidth = `${NAME_MARKER_MAX_WIDTH}px`;
      const marker = new maplibregl.Marker({ element, anchor: 'top', offset: NAME_MARKER_OFFSET });
      shown.set(marker, { kind: 'name', text: m.text });
      return marker.setLngLat(m.at).addTo(map);
    });
    return () =>
      added.forEach((m) => {
        m.remove();
        shown.delete(m);
      });
  }, [markers, readyMap]);

  useImperativeHandle(ref, () => {
    const shortSide = () => {
      const { width, height } = containerRef.current!.getBoundingClientRect();
      return Math.min(width, height);
    };
    const move = (call: (map: maplibregl.Map) => void) => {
      const map = mapRef.current;
      if (!map) return;
      if (camera.current.opened) call(map);
      else camera.current.held = call;
    };
    return {
      fitFeature: (feature) =>
        move((map) => map.fitBounds(featureBounds(feature), { padding: FIT_PADDING })),
      flyToSpan: (at, km) =>
        move((map) => map.flyTo({ center: at, zoom: spanZoom(km, shortSide(), at[1]) })),
      fitPoints: (a, b, feature) =>
        move((map) =>
          map.fitBounds(feature ? unionBounds(pairBounds(a, b), featureBounds(feature)) : pairBounds(a, b), {
            padding: REVEAL_PADDING,
            maxZoom: spanZoom(NEIGHBOURHOOD_VIEW_KM, shortSide(), (a[1] + b[1]) / 2),
          }),
        ),
      // minZoom is the fitted zoom at the equator; the same allowance below it as the opening jump.
      worldView: (at = START) =>
        move((map) => map.flyTo({ center: at, zoom: map.getMinZoom() + latAllowance(at[1]) })),
      zoomOut: (km) => {
        camera.current.held = null;
        mapRef.current?.stop();
        move((map) => {
          const lat = map.getCenter().lat;
          const zoom = Math.max(spanZoom(km, shortSide(), lat), map.getMinZoom() + latAllowance(lat));
          if (zoom < map.getZoom()) map.easeTo({ zoom });
        });
      },
      stop: () => {
        camera.current.held = null;
        mapRef.current?.stop();
      },
      whenStill: (fn) => {
        const map = mapRef.current;
        if (!map) {
          fn();
          return () => {};
        }
        let frame = 0;
        let stopWaiting = () => {};
        // Judged a frame later. A drag MapLibre has queued but not drawn counts in isMoving() only
        // from its next render frame, which it requested at the drag's move, before this one. A
        // drag already drawn counts until the frame that handles its release, whichever runs
        // first. A moveend is no proof: another movement may follow it.
        const check = () => {
          if (!map.isMoving()) {
            fn();
            return;
          }
          const again = () => (frame = requestAnimationFrame(check));
          map.once('moveend', again);
          stopWaiting = () => void map.off('moveend', again);
        };
        frame = requestAnimationFrame(check);
        return () => {
          cancelAnimationFrame(frame);
          stopWaiting();
        };
      },
    };
  }, []);

  return (
    <div className={classes.frame} style={{ background: SPACE_COLOUR }}>
      {failed ? (
        <p role="alert" className={classes.noWebgl}>
          {NO_WEBGL}
        </p>
      ) : null}
      <div
        ref={containerRef}
        className={classes.canvas}
        data-mode={import.meta.env.DEV ? mode.kind : undefined}
        style={{ visibility: failed ? 'hidden' : undefined }}
      />
      {ring ? <HoldRing key={ring.id} at={ring} /> : null}
    </div>
  );
}
