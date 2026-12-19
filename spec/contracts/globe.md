# Globe: the map, its layers, the camera and the shell (GLB)

`src/maps/` holds the MapLibre globe (`Globe.tsx`, `GlobeProvider.tsx`, `globeContext.ts`) and
its pure parts (`globeLayers.ts`, `globeOptions.ts`, `camera.ts`), which only take types from
MapLibre and run in Node. The app shell is `src/App.tsx`, `src/main.tsx`,
`src/components/GlobeLayout.tsx` and `src/components/Footer.tsx`.

### GLB-C07 The imagery style
Up: GLB-02, GLB-03, GLB-39, GLB-40

`imageryStyle()` in `src/maps/globeLayers.ts`: a MapLibre v8 style with no glyphs, no sprite
and two sources of the same EOX imagery: the detailed imagery, and a coarse backdrop under it
that never asks for a tile deeper than `BACKDROP_MAXZOOM`. One backdrop tile at that zoom
covers about 2,500 km at the equator (256 cover the world). The first visit keeps every backdrop
tile in the browser (GLB-C19), so wherever the detailed tiles are still loading the backdrop is
there, stretched.

Until that preload is done, a backdrop tile the view needs is one of a few against the detailed
view's dozens, and it asks first. MapLibre fetches every source's tiles through one queue (16 at
a time, 8 new per frame while the map moves) and updates the sources in the style's order, so
the backdrop is listed first and queues ahead of the detailed tiles of the same update. Both
carry the same attribution, which the credit shows once.

Where the two would ask for the same tiles, only the backdrop draws. That is a covering tile zoom
of `BACKDROP_MAXZOOM` or less: the opening view of any globe under about 1,430 px on its short
side, or any globe zoomed out that far. The `imagery` layer's `minzoom` hides it there, and
MapLibre loads no tiles for a source whose layers are all hidden. A 256px raster source covers
the view at `round(zoom + 1)`, so that is every zoom below `BACKDROP_MAXZOOM - 0.5`. *Why:* drawing and uploading every tile twice on a phone's opening
view cost half as much again of the page's work while it loaded.

| Part | Value |
|---|---|
| `projection` | `{ type: 'globe' }` |
| sources, in order | `imagery-backdrop`, then `imagery` |
| source `imagery` | raster, `EOX_TILES`, `tileSize` 256, `maxzoom` 14, `EOX_ATTRIBUTION` |
| source `imagery-backdrop` | the same, but tiles `BACKDROP_TILES` (GLB-C19) and `maxzoom` `BACKDROP_MAXZOOM` 4 |
| tiles (`EOX_TILES`) | `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg` |
| attribution (`EOX_ATTRIBUTION`) | `Sentinel-2 cloudless – <a href="https://s2maps.eu">https://s2maps.eu</a> by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2025)` |
| layers | `sphere` (background, `SPHERE_COLOUR` `#0b2545`), then `imagery-backdrop` (raster, source `imagery-backdrop`), then `imagery` (raster, source `imagery`, `minzoom` `IMAGERY_MINZOOM` 3.5) |
| `sky` | `{ 'atmosphere-blend': 0 }` |
| space behind the globe (`SPACE_COLOUR`) | `#05070d`, the globe element's background |

### GLB-C08 The map's options
Up: GLB-04, GLB-16, GLB-17, GLB-03, GLB-41

`mapOptions(zoom)` in `src/maps/globeOptions.ts`, which `Globe.tsx` spreads into
`new maplibregl.Map` with the container and a pixel ratio of `min(devicePixelRatio,
MAX_PIXEL_RATIO)`, followed when the screen's ratio changes.

| Option or constant | Value |
|---|---|
| `center` (`START`) | `[0, 20]` |
| `zoom`, `minZoom` | the fitted zoom of the container (GLB-C14) |
| `maxZoom` | `MAX_ZOOM` (GLB-C14) |
| `maxPitch` | 0 |
| `dragRotate`, `pitchWithRotate`, `touchPitch` | false (touch and keyboard rotation are disabled after creation too) |
| `doubleClickZoom` | false |
| `clickTolerance` | `HOLD_SLOP_PX` (GLB-C20): a press moving that far or more starts a drag and is no click, so a finger's tremble within the slop neither turns the globe nor ends a hold |
| `attributionControl` | false: the globe adds an `AttributionControl`, `compact` below `WIDE_SCREEN` and collapsed to its button there |
| `MAX_PIXEL_RATIO` | 2 |
| `WIDE_SCREEN` | `(min-width: 48em)` (768px) |

### GLB-C09 Globe modes and their layers
Up: GLB-09, GLB-10, GLB-11, GLB-18, GLB-42

```ts
type GlobeMode =
  | { kind: 'bare' }
  | { kind: 'countryBorders'; countries: CountryFeature[] }
  | { kind: 'regionBorders'; country: CountryFeature; regions?: RegionFeature[] }
  | { kind: 'highlight'; target:
      | { kind: 'country'; feature: CountryFeature; countries: CountryFeature[] }
      | { kind: 'region'; feature: RegionFeature; country: CountryFeature; regions: RegionFeature[] }
      | { kind: 'place'; place: Place; country: CountryFeature; regions?: RegionFeature[] } }
  | { kind: 'progress'; features: IdentifiedFeature[]; fills: Record<string, string>;
      dots?: { id: string; at: LngLat; colour: string }[]; fillOpacity?: number; emphasis?: string };
modeLayers(mode: GlobeMode): { sources: Record<string, GeoJsonSource>; layers: GlobeLayer[] }
```

Every source and layer id starts with `OUR_PREFIX` `gt-`; every layer reads only its own set's
sources. Layers, bottom to top:

| Mode | Layers |
|---|---|
| bare | none |
| countryBorders | `gt-country-borders` |
| regionBorders | `gt-region-borders` (only with `regions`), `gt-country-outline` |
| highlight country | `gt-country-borders`, `gt-highlight-fill`, `gt-highlight-line` |
| highlight region | `gt-region-borders`, `gt-country-outline`, `gt-highlight-fill`, `gt-highlight-line` |
| highlight place | `gt-region-borders` (only with `regions`), `gt-country-outline`, `gt-highlight-dot` |
| progress | `gt-progress-fill` (filter `['has', 'fill']`, colour from each feature's `fill` property), `gt-progress-borders`, `gt-progress-emphasis` (only with `emphasis`: `borderLines` of that one feature), `gt-progress-dots` (`PROGRESS_DOTS_LAYER`, only with dots; each dot's `id` and `colour` are properties) |

Paint:

| Layer | Type | Colour | Width / radius | Opacity |
|---|---|---|---|---|
| `gt-country-borders`, `gt-progress-borders` | line | `#ffffff` | 1 | 0.85 |
| `gt-country-outline` | line | `#ffffff` | 1.5 | 0.85 |
| `gt-region-borders` | line | `#ffd43b` | 1 | 0.85 |
| `gt-highlight-fill` | fill | `#ffd43b` | | 0.35 |
| `gt-highlight-line` | line | `#ffd43b` | 2 | 0.85 |
| `gt-highlight-dot` | circle | `#ff922b` | `PROGRESS_DOT_RADIUS` 6, white stroke 2 | |
| `gt-progress-fill` | fill | each feature's `fill` | | `fillOpacity ?? 0.55` |
| `gt-progress-emphasis` | line | `#ffffff` | 3 | 1 |
| `gt-progress-dots` | circle | each dot's `colour` | `PROGRESS_DOT_RADIUS` 6, white stroke 2 | |

Line layers draw `borderLines(features)`: each ring split at its cut edges, an edge with both ends
at longitude ±180 or both at latitude −90, which the data holds exactly. Fill layers keep the
polygons. `borderLines` and each source are memoised per array, so the same features give the
same data object and the globe skips `setData`. A mode's set replaces the previous one's in place,
below the reveal's first layer: a layer whose definition is the same in both sets stays on the map
untouched, and only the layers that are new or changed are removed and added, in the set's order. The
fill source's data is memoised per `features` and `fills` objects, and the dots source's per `dots`
array, so a change of `emphasis` alone sends no fill or dot data and re-adds no layer but the emphasis.

### GLB-C10 The reveal and markers
Up: GLB-12

```ts
interface Reveal {
  target: { kind: 'area'; feature: AreaFeature } | { kind: 'point'; at: LngLat };
  tap?: { at: LngLat; answer: LngLat };   // absent for a multiple-choice answer
}
type GlobeMarker = { kind: 'name'; at: LngLat; text: string };
```

| Part | Value |
|---|---|
| `gt-reveal-target-line` (area) | line `#40c057`, width 2.5, opacity 0.85 |
| `gt-reveal-target-dot` (point) | circle `#40c057`, radius 6, white stroke 2 |
| `gt-reveal-path` (with `tap`) | line `#ffffff`, width 2, dash `[2, 1]`, along `greatCircle(tap.at, tap.answer)` |
| tap pin (`REVEAL_TAP_PIN`) | `#fa5252`, `opacityWhenCovered` `'0'` |
| answer pin (`REVEAL_ANSWER_PIN`) | `#40c057`, `opacityWhenCovered` `'0'` |
| name marker | an HTML label anchored at its top, offset `NAME_MARKER_OFFSET` `[0, 6]` px; at most `NAME_MARKER_MAX_WIDTH` = 2 × `REVEAL_PADDING` (144 CSS px) wide, its text centred and wrapping, so a long name (United Kingdom (Gibraltar and the Cyprus bases)) at a point the reveal framed stays inside the globe on a phone |

`greatCircle(a, b)` returns `max(1, ceil(degrees apart))` + 1 points with the ends exactly `a` and
`b`, its longitudes unwrapped so consecutive points never differ by more than 180°. The pin
colours live in `src/maps/globeOptions.ts`, the layers in `src/maps/globeLayers.ts`.

### GLB-C11 Taps and progress selection
Up: GLB-14, GLB-15, GLB-18, GLB-42

The globe listens to MapLibre's `click` (which a drag or pinch does not fire):

1. A click whose target is inside a `.maplibregl-marker` is ignored.
2. A click whose point, unprojected and projected back, moves more than `OFF_GLOBE_PX` is off the
   sphere and ignored.
3. The point is wrapped to [-180, 180]. In progress mode the selection is the nearest dot within
   `DOT_DRAWN_PX` of the click, else `featureAt(features, point)` (in `src/maps/geo.ts`: the first feature
   `geoContains` holds it), else the nearest dot within `DOT_SLACK_PX`, and `onSelect(id)` gets it, or
   `onSelect(null)` when nothing is hit; `onTap` is never called. In every other mode `onTap(point)` gets it.
4. In progress mode with `onHover`, MapLibre's `mousemove`, at most once per frame and not while the
   camera moves, hit-tests the same way (dot within `DOT_DRAWN_PX`, else `featureAt`; off the sphere is
   nothing) and calls `onHover(id | null)` only when the result changes; `mouseout` calls
   `onHover(null)`, unless the pointer went to something on the globe itself (a name marker).
   The canvas cursor is `pointer` over a hit. What was last reported is forgotten, without a call,
   when the settings shown stop listening for hover or another caller's settings replace them.

| Constant (`src/maps/globeOptions.ts`) | Value |
|---|---|
| `OFF_GLOBE_PX` | 2 CSS px |
| `DOT_DRAWN_PX` | `PROGRESS_DOT_RADIUS` + 2 = 8 CSS px |
| `DOT_SLACK_PX` | `PROGRESS_DOT_RADIUS` + 8 = 14 CSS px |

### GLB-C12 `useGlobe` and the provider
Up: GLB-01, GLB-13, GLB-21, GLB-41, GLB-42

```ts
interface GlobeSettings {
  mode?: GlobeMode; reveal?: Reveal | null; markers?: GlobeMarker[];
  onTap?: (at: LngLat) => void; onHold?: (at: LngLat) => void; onSelect?: (id: string | null) => void;
  onHover?: (id: string | null) => void;   // progress mode only
}
useGlobe(settings?: GlobeSettings): GlobeCamera
moveCamera(camera: GlobeCamera, move: CameraMove): void
```

- `onSelect` gets `null` when a progress-mode tap hits nothing (GLB-C11); Home and Progress ignore null.
- `GlobeProvider` wraps the app; `SharedGlobe` renders the one `Globe` inside `GlobeLayout`.
  `useGlobe` outside a provider throws.
- A caller with `settings` shows them while it is mounted; the latest caller to show wins. On its
  unmount its settings are cleared together (only if they are still the ones shown), leaving the
  bare globe with no reveal, markers or handlers. Without `settings`, a caller only gets the camera.
- `mode`, `reveal` and `markers` are compared by identity: callers memoise them. Handlers may be new
  each render; the latest one is called.
- The camera's calls do nothing while there is no map (no WebGL). A call before the style has
  loaded is held, the last one only, and runs right after the opening jump; a `zoomOut` drops a held call.
- `GlobeCamera` is `{ move(move: CameraMove): void; whenStill(fn: () => void): () => void }`: `moveCamera(camera, move)`
  is `camera.move(move)`, and `whenStill` runs `fn` once, after a render frame, when no camera movement is in
  progress (a drag and its glide included), returning a function that cancels it; it runs `fn` at once when there is no map.

### GLB-C13 Camera moves
Up: GLB-20, GLB-21

```ts
type CameraMove =
  | { kind: 'fit'; feature: AreaFeature }                          // fitBounds(featureBounds(f), padding FIT_PADDING)
  | { kind: 'span'; at: LngLat; km: number }                       // flyTo(at, spanZoom(km, shorter side, lat))
  | { kind: 'pair'; a: LngLat; b: LngLat; feature?: AreaFeature }  // fitBounds(pairBounds ∪ featureBounds, padding REVEAL_PADDING, maxZoom spanZoom(NEIGHBOURHOOD_VIEW_KM, …))
  | { kind: 'world'; at?: LngLat }                                 // flyTo(at ?? START, minZoom + latAllowance(lat))
  | { kind: 'zoomOut'; km: number };                              // stop(), then easeTo(zoom spanZoom(km, shorter side, centre lat)), centre kept, only when that zoom is below getZoom()
```

| Function (`src/maps/camera.ts`, `globeLayers.ts`) | Contract |
|---|---|
| `spanZoom(km, sizePx, lat)` | `log2(sizePx · 2π · EARTH_RADIUS_KM · max(MIN_COS_LAT, cos lat) / (TILE_PX · km))`, capped at `MAX_ZOOM`; `MAX_ZOOM` for a span or size that is not a positive finite number |
| `pairBounds(a, b)` | `[[west, south], [east, north]]` of two points, the shorter way in longitude; across 180° east is above 180 |
| `unionBounds(a, b)` | the narrowest box holding both, `b` tried shifted by 0 and ±360° |
| `featureBounds(f)` | `geoBounds(mainPart(f))`, east raised by 360 when it is below west |
| `boundsCentre(b)` | the middle of `[[west, south], [east, north]]` in longitude and latitude, longitude wrapped to [−180, 180) |
| `featureSpanKm(f)` | for `featureBounds(f)` and its middle latitude `φ`: `max(north − south, (east − west) · cos φ) · π/180 · EARTH_RADIUS_KM`, the larger of its height and its width along `φ` |

| Constant | Value | Lives in |
|---|---|---|
| `NEIGHBOURHOOD_VIEW_KM` | 600 km | `src/maps/camera.ts` |
| `TILE_PX` | 512 CSS px around the world at zoom 0 | `src/maps/camera.ts` |
| `MIN_COS_LAT` | 0.01 (about 89.4°) | `src/maps/camera.ts` |
| `FIT_PADDING` | 40 CSS px | `src/maps/globeOptions.ts` |
| `REVEAL_PADDING` | 72 CSS px | `src/maps/globeOptions.ts` |

### GLB-C14 The fitted zoom
Up: GLB-04, GLB-31

`fittedZoom(width, height)` in `src/maps/globeLayers.ts` is the zoom at the equator at which the
sphere's outline, seen by MapLibre's perspective camera, fits the container with a 5% margin
each side. With `v = 0.9 · min(w, h) / 2` and `d = h / 2 / tan(FOV_DEG / 2)`, the radius is
`R = (v² + v · √(v² + d²)) / d` and the zoom `log2(2πR / 512)`, clamped to
`[LOWEST_ZOOM, MAX_ZOOM]`. A container with no size, or a non-finite one, gets `LOWEST_ZOOM`.

The globe sets `minZoom` to it at creation, when the style loads and on every resize (skipped
while hidden), and opens at `minZoom + latAllowance(START lat)`. A view within `FITTED_EPSILON`
of the old fit follows the new one; a moving camera finishes first.

| Constant | Value | Lives in |
|---|---|---|
| `LOWEST_ZOOM` | −2 | `src/maps/globeLayers.ts` |
| `FOV_DEG` | `atan(0.75)` in degrees, about 36.87 (MapLibre's default) | `src/maps/globeLayers.ts` |
| `MAX_ZOOM` | 14 | `src/maps/globeLayers.ts` |
| `FITTED_EPSILON` | 0.01 zoom | `src/maps/globeOptions.ts` |
| `latAllowance(lat)` | `log2(cos lat)` (−1 at 60°) | `src/maps/globeOptions.ts` |

### GLB-C15 The test-only globe hook
Up: GLB-01, GLB-09, GLB-12, GLB-18

Dev builds only (`import.meta.env.DEV`), set when the style loads and deleted on unmount:

```ts
window.__globe: {
  project(at: LngLat): { x: number; y: number };   // viewport CSS px
  center(): LngLat;
  zoom(): number;
  minZoom(): number;
  jumpTo(at: LngLat, zoom: number): void;          // stops any flight
  moving(): boolean;                               // a camera movement is in progress (MapLibre's isMoving)
  layerIds(): string[];                            // our gt- layers, bottom to top
  instanceId(): number;                            // one number per map created
  markers(): { kind: 'name' | 'reveal'; text: string; lngLat: LngLat }[];  // in the order added
  progress(): { fills: Record<string, string>; dots: ProgressDot[]; features: string[];   // null outside progress mode
                fillOpacity: number | undefined; emphasis: string | undefined } | null;     // features: their ids
}
```

Also dev-only: the map's container carries `data-mode` (the mode's `kind`) and, once the camera has
settled after the opening jump and the map has first gone idle, `data-ready="true"`. `e2e/globeHook.ts`
wraps these for the specs.

### GLB-C16 Layout
Up: GLB-29, GLB-30, GLB-31, GLB-35, EXR-31

`src/components/GlobeLayout.module.css` and `src/App.tsx`:

| Rule | Value |
|---|---|
| wide-screen breakpoint | `min-width: 48em` (768px, Mantine's `sm`) |
| wide: column | 320px wide, on the left, full height, a right border |
| phone: order | globe on top (`flex-direction: column-reverse`), column below |
| phone: column | at most 50dvh, scrolls inside itself |
| phone: globe | at least 50dvh |
| column padding (the gutter) | 16px |
| root | fixed to the viewport, 100dvh, `overflow: hidden` |
| the on-screen keyboard | `index.html`'s viewport meta has `interactive-widget=resizes-content`, so an open keyboard shrinks the root rather than covering the column (EXR-31) |
| pages that hide the globe at phone width (`NO_PHONE_GLOBE`) | `/settings`, `/credits`; the globe stays mounted with `display: none` |
| colour scheme | Mantine, forced dark |

The router's basename is `import.meta.env.BASE_URL` without its trailing slash (`/` stays `/`),
in `src/main.tsx`.

### GLB-C17 The app bar
Up: GLB-36, GLB-37

`src/components/AppBar.tsx`, rendered by `src/App.tsx` at the top of the column, above `<main>`
and outside `<Routes>`, so every route gets it and it never remounts. The bar: the app's name
(Home), Play, Progress and Settings.

| Link | Text | Path | Current (`aria-current="page"`) when the path is |
|---|---|---|---|
| Home | `Geography Trainer` | `/` | `/` |
| Play | `Play` | `/play` | `/play`, or anything under `/play/` |
| Progress | `Progress` | `/progress` | `/progress`, or anything under `/progress/` |
| Settings | `Settings` | `/settings` | `/settings` |

The bar is a `<nav>` with `aria-label="Main"`. Following the current page's own link does not
navigate (GLB-37's same page). It keeps to the column's 16px gutter and sticks to the top of the
column as it scrolls, on the column's background.

On a pathname change (not a search or hash change) the column's `scrollTop` goes to 0, and focus
moves to the page's first `h1`, made focusable with `tabIndex={-1}`, or else to the column. The
first load is not a change, and neither is a redirect it makes before the learner has followed any
link (an unknown address replaced by `/`, SCR-C05): focus stays where the browser put it.

A bar link that is the current page by the rule above does not navigate for a plain click (the
primary button, no modifier key); a click with a modifier or another button is left to the
browser, so it can open the page in a new tab. A trailing slash does not change which link is
current (`/progress/` is Progress).

### GLB-C18 Tab titles
Up: GLB-38

`APP_NAME` is `Geography Trainer`. A page sets `document.title` to `<page> · ${APP_NAME}`, Home to
`APP_NAME` alone, through one hook (`usePageTitle`), so a page that sets none falls back to
`APP_NAME`. Titles set by pages shown inside one another stack: the tab shows the most recently
set title still in place, whichever order the pages go in, and `APP_NAME` once none is left.

| Page | `<page>` |
|---|---|
| Progress | `Progress` |
| a drill-down page | the country's or region's name; `Not found` for a not-found address; `Progress` while it loads or after its load fails |
| a session | `Study` |
| the placement test | `Placement test` |
| a test-out | its heading (PLC-18); `Test out` while it loads, after its load fails, or while unavailable |
| Play | `Play` |
| Five Taps | `Five Taps` |
| Hot & Cold | `Hot & Cold` |
| Settings | `Settings` |
| Credits | `Credits` |
| the playground | `Playground` |

### GLB-C19 The backdrop tile cache
Up: GLB-40, GLB-39

`src/maps/backdropCache.ts`, with `BACKDROP_PROTOCOL` and `BACKDROP_TILES` beside the style in
`src/maps/globeLayers.ts`. The backdrop source's tiles are `BACKDROP_TILES`: `EOX_TILES` with
its `https` scheme swapped for `BACKDROP_PROTOCOL` `eox-backdrop`, a protocol the globe
registers with MapLibre (`addProtocol`) once, before any map is made. Its loader
(`backdropLoader`) turns the URL back into the EOX `https` one, and:

- answers from the Cache Storage cache `BACKDROP_CACHE` `eox-s2cloudless-2025-backdrop-v1`
  (keyed by the `https` URL) when the tile is there, without a request;
- otherwise fetches it (CORS) and, when the answer is OK, hands MapLibre the bytes at once and
  keeps a copy in the cache as well; an answer that is not OK is an error and is not kept;
- fetches a tile at most once at a time: a second ask for a tile already on its way (the map's
  and the preload's) waits on the same fetch. MapLibre aborting a tile ends only its own wait;
  the fetch finishes and the tile is kept;
- where the browser has no Cache Storage (an insecure origin), just fetches.

`preloadBackdrop()` puts every backdrop tile, zooms 0 to `BACKDROP_MAXZOOM` (`backdropTileUrls()`,
341 tiles, about 2 MB), in the cache: it fetches those the cache lacks through the same
fetch, `PRELOAD_CONCURRENCY` 4 at a time, and ignores a tile that fails (the next visit tries
it again). Before each tile it waits until the map is idle (not moving, its tiles loaded), so
it takes the gaps between the learner's moves rather than competing with them. A visit whose
cache is full fetches nothing. It first deletes any other cache whose name starts
`eox-s2cloudless-` (an older backdrop's), and does nothing where the cache cannot be read. The
globe starts it once per page, when the map first goes idle after its style has loaded, and
skips it where `navigator.connection.saveData` is true or `navigator.webdriver` is true
(automation: the e2e suite opts in only in the test that covers it). *Why zooms 0 to 3 as
well:* the zoomed-out globe draws only the backdrop (GLB-C07), so with them kept a later visit
opens without asking EOX for anything. Kept tiles do not expire: the backdrop is a blurred
stand-in, and a new imagery year is a new cache name.

| Constant | Value |
|---|---|
| `BACKDROP_PROTOCOL` | `eox-backdrop` |
| `BACKDROP_TILES` | `eox-backdrop://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg` |
| `BACKDROP_CACHE` | `eox-s2cloudless-2025-backdrop-v1` |
| `PRELOAD_CONCURRENCY` | 4 |
| tiles preloaded | every `{z}/{y}/{x}` with `0 ≤ z ≤ BACKDROP_MAXZOOM`, `0 ≤ x, y < 2^z`: 341 |

### GLB-C20 Holds
Up: GLB-41

A hold is reported only while the shown settings have an `onHold` and the mode is not progress.
`Globe.tsx` listens to the map container's pointer events beside MapLibre's own handlers:

1. A press starts a hold when it is a mouse's main button (`button === 0`) with Ctrl not held (a
   Mac's Ctrl-click is its secondary click), or a touch with no other touch down, its target is not inside a `.maplibregl-marker` or a map control (`.maplibregl-ctrl`), and its point passes
   GLB-C11's `OFF_GLOBE_PX` check. The press calls `map.stop()`, and the point held is the press
   point unprojected at that moment, wrapped to [-180, 180].
2. The ring is an SVG over the map, centred on the press point, `pointer-events: none`, with
   `data-testid="hold-ring"`: a full track circle and an arc over it. It is in the DOM from the
   press but `visibility: hidden` until `HOLD_RING_DELAY_MS` after it, so a press that turns into a
   drag sooner (rule 4) never shows it; from then the arc grows clockwise from the top, from empty
   to the full circle at `HOLD_MS`.
3. `HOLD_MS` after the press, still held, `onHold(point)` is called once and the ring is removed.
   The `click` MapLibre fires for that press's release is then ignored: no `onTap`, no `onSelect`.
4. The hold is cancelled (ring removed, `onHold` never called) by: the press's release before
   `HOLD_MS`; the pointer moving `HOLD_SLOP_PX` or more from the press (where MapLibre's drag starts, GLB-C08); another touch going down;
   a `pointercancel`; a `wheel` over the map; the shown settings losing `onHold` or changing mode;
   the map being removed or losing its WebGL context. A release before `HOLD_MS` is still MapLibre's click, so `onTap` gets it
   as before (GLB-C11).
5. The map's container has `user-select: none` and `-webkit-touch-callout: none`, and its
   `contextmenu` event is prevented, except inside a map control (`.maplibregl-ctrl`), so the
   attribution's links keep their menu.

The timer is `setTimeout`; the ring's showing and the arc's growth are CSS animations (a delay of
`HOLD_RING_DELAY_MS`, then `HOLD_MS − HOLD_RING_DELAY_MS`), for show only.

| Constant (`src/maps/globeOptions.ts`) | Value |
|---|---|
| `HOLD_MS` | 600 ms |
| `HOLD_SLOP_PX` | 6 CSS px |
| `HOLD_RING_DELAY_MS` | 200 ms (the ring shows this long after the press) |
| `HOLD_RING_RADIUS` | 32 CSS px (to the stroke's centre) |
| `HOLD_RING_WIDTH` | 4 CSS px |
| track | `#ffffff` at opacity 0.35 |
| arc | `#ffffff`, with a `rgba(0, 0, 0, 0.5)` drop shadow of 2 px so it reads on bright imagery |
