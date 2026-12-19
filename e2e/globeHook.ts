import { expect, type Page } from './test';

export type LngLat = [number, number];

/** A marker as the hook reports it (see `MarkerReading` in `src/maps/Globe.tsx`). */
export interface MarkerReading {
  kind: 'name' | 'reveal';
  text: string;
  lngLat: LngLat;
}

/** `window.__globe`, the dev-only hook the app's globe exposes. */
interface GlobeHook {
  project(at: LngLat): { x: number; y: number };
  center(): LngLat;
  zoom(): number;
  minZoom(): number;
  jumpTo(at: LngLat, zoom: number): void;
  layerIds(): string[];
  instanceId(): number;
  markers(): MarkerReading[];
  moving(): boolean;
  progress(): ProgressReading | null;
}

/** Progress mode as the hook reports it (see `GlobeTestHook` in `src/maps/Globe.tsx`). */
export interface ProgressReading {
  fills: Record<string, string>;
  dots: { id: string; at: LngLat; colour: string }[];
  /** The ids of every feature drawn. */
  features: string[];
  fillOpacity?: number;
  /** The id of the feature outlined, if any. */
  emphasis?: string;
}

/** The page's `window.__globe` (the e2e specs have no DOM types, so no `window`). */
type HookWindow = { __globe: GlobeHook };

/** Calls on the page's `window.__globe`. */
export const hook = {
  project: (page: Page, at: LngLat) =>
    page.evaluate((p) => (globalThis as unknown as HookWindow).__globe.project(p), at),
  center: (page: Page) =>
    page.evaluate(() => (globalThis as unknown as HookWindow).__globe.center()),
  zoom: (page: Page) => page.evaluate(() => (globalThis as unknown as HookWindow).__globe.zoom()),
  minZoom: (page: Page) =>
    page.evaluate(() => (globalThis as unknown as HookWindow).__globe.minZoom()),
  jumpTo: (page: Page, at: LngLat, zoom: number) =>
    page.evaluate(([a, z]) => (globalThis as unknown as HookWindow).__globe.jumpTo(a, z), [
      at,
      zoom,
    ] as const),
  /**
   * Centres the camera `offset` degrees of longitude west of `at` (at `zoom`), choosing the offset in
   * [0, `max`] that puts `at` at screen x = `wantedX`, and returns the offset. The whole search runs in
   * one page call (jumpTo and project are synchronous), so a busy machine's frames don't slow each step.
   */
  placeAtX: (page: Page, at: LngLat, zoom: number, wantedX: number, max: number) =>
    page.evaluate(
      ([a, z, x, m]) => {
        const globe = (globalThis as unknown as HookWindow).__globe;
        const centred = (offset: number): LngLat => [a[0] - offset, a[1]];
        let [low, high] = [0, m];
        for (let step = 0; step < 12; step++) {
          const mid = (low + high) / 2;
          globe.jumpTo(centred(mid), z);
          if (globe.project(a).x < x) low = mid;
          else high = mid;
        }
        globe.jumpTo(centred(high), z);
        return high;
      },
      [at, zoom, wantedX, max] as const,
    ),
  layerIds: (page: Page) =>
    page.evaluate(() => (globalThis as unknown as HookWindow).__globe.layerIds()),
  instanceId: (page: Page) =>
    page.evaluate(() => (globalThis as unknown as HookWindow).__globe.instanceId()),
  markers: (page: Page) =>
    page.evaluate(() => (globalThis as unknown as HookWindow).__globe.markers()),
  moving: (page: Page) =>
    page.evaluate(() => (globalThis as unknown as HookWindow).__globe.moving()),
  progress: (page: Page) =>
    page.evaluate(() => (globalThis as unknown as Partial<HookWindow>).__globe?.progress() ?? null),
};

/** The page's size and how far it scrolls. */
export const viewport = (page: Page) =>
  page.locator('html').evaluate((el) => ({
    width: el.clientWidth,
    height: el.clientHeight,
    scrollWidth: el.scrollWidth,
    scrollHeight: el.scrollHeight,
  }));

/** The app's globe once its map has loaded its style and first gone idle. */
export const globeReady = (page: Page) =>
  page.locator('[data-ready="true"]').waitFor({ state: 'attached', timeout: 20_000 });

/** Two frames, so the globe has drawn its dots where the camera now is (taps are hit-tested on them). */
export const twoFrames = (page: Page) =>
  page.evaluate(() => {
    const frame = (globalThis as unknown as { requestAnimationFrame(cb: () => void): void })
      .requestAnimationFrame;
    return new Promise<void>((done) => frame(() => frame(done)));
  });

/** The app's globe once its style has loaded and the hook is there (the imagery may not be). */
export const globeHooked = (page: Page) =>
  expect
    .poll(
      () =>
        page.evaluate(
          () => (globalThis as unknown as Partial<HookWindow>).__globe?.instanceId() ?? null,
        ),
      { timeout: 20_000 },
    )
    .not.toBeNull();

/** The camera is at the whole world at the opening view. */
export async function expectWorldView(page: Page) {
  await expect
    .poll(async () => {
      const [lng, lat] = await hook.center(page);
      const fit = (await hook.minZoom(page)) + Math.log2(Math.cos((lat * Math.PI) / 180));
      return (
        Math.abs(lng) < 0.01 &&
        Math.abs(lat - 20) < 0.01 &&
        Math.abs((await hook.zoom(page)) - fit) < 0.02
      );
    })
    .toBe(true);
}
