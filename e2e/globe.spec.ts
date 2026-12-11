import { fileURLToPath } from 'node:url';
import type { Route } from '@playwright/test';
import { globeReady, hook, viewport } from './globeHook';
import { HOLD_RING_DELAY_MS } from '../src/maps/globeOptions';
import { pointer, PAST_HOLD_MS, touchSession } from './press';
import { EOX_ROUTE, expect, FIXTURE_TILE, test, type Page } from './test';

const EOX_TILE = /\/s2cloudless-2025_3857\/default\/GoogleMapsCompatible\/\d+\/\d+\/\d+\.jpg/;

/** The playground's Globe tab, once its column has rendered. */
async function globeTab(page: Page) {
  await page.goto('/playground?mode=globe');
  const slot = page.getByTestId('globe-slot');
  await expect(slot).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Globe playground' })).toBeVisible();
  return { slot, panel: page.getByTestId('column') };
}

test('[GLB-29, GLB-C16] wide screens put a 320px panel left of the globe, and the page does not scroll', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'wide screens only');
  const { slot, panel } = await globeTab(page);
  const panelBox = (await panel.boundingBox())!;
  const slotBox = (await slot.boundingBox())!;
  const vp = await viewport(page);
  expect(panelBox.x).toBe(0);
  expect(Math.abs(panelBox.width - 320)).toBeLessThanOrEqual(2);
  expect(panelBox.height).toBeCloseTo(vp.height, 0);
  expect(slotBox.x).toBeGreaterThanOrEqual(panelBox.x + panelBox.width);
  expect(slotBox.x + slotBox.width).toBeCloseTo(vp.width, 0);
  expect(slotBox.height).toBeCloseTo(vp.height, 0);
  expect(vp.scrollHeight).toBeLessThanOrEqual(vp.height);
  expect(vp.scrollWidth).toBeLessThanOrEqual(vp.width);
});

test('[GLB-30, GLB-C16] phone width puts the globe above the panel, all inside the viewport', { tag: '@mobile' }, async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'phone width only');
  const { slot, panel } = await globeTab(page);
  const panelBox = (await panel.boundingBox())!;
  const slotBox = (await slot.boundingBox())!;
  const vp = await viewport(page);
  expect(slotBox.y).toBeCloseTo(0, 0);
  expect(slotBox.y + slotBox.height).toBeLessThanOrEqual(panelBox.y);
  expect(slotBox.height).toBeGreaterThanOrEqual(vp.height / 2);
  expect(vp.scrollWidth).toBeLessThanOrEqual(vp.width);
  const choices = page.getByTestId('demo-choice');
  await expect(choices).toHaveCount(4);
  for (const choice of await choices.all()) {
    const box = (await choice.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(16);
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width - 16);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
  }
});

/** A tab's link in the playground's own nav, which the Exercises tab shows. */
const playgroundTab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Playground', exact: true }).getByRole('link', { name });

test('[GLB-32] the column links back to the Exercises tab', async ({ page }) => {
  await globeTab(page);
  const panelNav = page.getByRole('navigation', { name: 'Playground tabs' });
  await expect(panelNav.getByRole('link')).toHaveText(['Exercises']);
  await panelNav.getByRole('link', { name: 'Exercises', exact: true }).click();
  await expect(page).toHaveURL(/\/playground\?mode=exercises$/);
  await expect(page.getByRole('heading', { name: 'Globe playground' })).toHaveCount(0);
  await expect(playgroundTab(page, 'Exercises')).toHaveAttribute('aria-current', 'page');
});

test('[GLB-32] the playground nav opens the Globe tab, without the page heading and nav', async ({
  page,
}) => {
  await page.goto('/playground');
  await playgroundTab(page, 'Globe').click();
  await expect(page.getByRole('heading', { name: 'Globe playground' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Map playground' })).toHaveCount(0);
  await expect(page.getByRole('navigation', { name: 'Playground', exact: true })).toHaveCount(0);
});

test('[GLB-01, GLB-13, GLB-32, GLB-C12] Back from the Globe tab shows the Exercises tab on the same globe, its reveal gone', async ({
  page,
  isMobile,
}) => {
  await page.goto('/playground');
  await globeReady(page);
  const instance = await hook.instanceId(page);
  await playgroundTab(page, 'Globe').click();
  await expect(page.locator('[data-mode]')).toHaveAttribute('data-mode', 'countryBorders');
  await expect.poll(() => hook.layerIds(page)).toContain('gt-country-borders');
  await tapAt(page, isMobile, await hook.project(page, [2.35, 48.85]));
  await page.getByRole('switch', { name: 'Show reveal' }).check();
  await expect.poll(async () => (await hook.markers(page)).length).toBeGreaterThan(0);
  await page.goBack();
  await expect(playgroundTab(page, 'Exercises')).toHaveAttribute('aria-current', 'page');
  // The Exercises tab's L1 question owns the globe again: its highlight, no markers.
  await expect(page.locator('[data-mode]')).toHaveAttribute('data-mode', 'highlight');
  await expect.poll(() => hook.layerIds(page)).toContain('gt-highlight-fill');
  expect(await hook.markers(page)).toEqual([]);
  await expect(page.locator('html')).toHaveAttribute('data-mantine-color-scheme', 'dark');
  expect(await hook.instanceId(page)).toBe(instance);
});

/** The Globe tab once the map has loaded its style and first gone idle. */
async function readyGlobe(page: Page) {
  const tab = await globeTab(page);
  await globeReady(page);
  const box = (await tab.slot.boundingBox())!;
  return { ...tab, box, lastTap: page.getByTestId('globe-last-tap') };
}

const tapAt = (page: Page, isMobile: boolean, { x, y }: { x: number; y: number }) =>
  isMobile ? page.touchscreen.tap(x, y) : page.mouse.click(x, y);

/** Wait for the next frame, so a tap's handlers have run and React has rendered. */
const nextFrame = (page: Page) =>
  page.evaluate(() => {
    const { requestAnimationFrame } = globalThis as unknown as {
      requestAnimationFrame(callback: () => void): number;
    };
    return new Promise((done) => requestAnimationFrame(() => done(null)));
  });

async function pickMode(page: Page, mode: string) {
  await page.getByRole('combobox', { name: 'Mode' }).click();
  await page.getByRole('option', { name: mode, exact: true }).click();
}

test('[GLB-02, GLB-03] the globe loads stubbed EOX imagery and credits EOX', { tag: '@smoke' }, async ({ page, eoxRequests }) => {
  await readyGlobe(page);
  expect(eoxRequests.some((url) => EOX_TILE.test(url))).toBe(true);
  await expect(page.locator('.maplibregl-ctrl-attrib')).toContainText('EOX');
});

test('[GLB-14, GLB-C11] a tap on Paris puts Paris in the last-tap readout', { tag: '@mobile' }, async ({ page, isMobile }) => {
  const { lastTap } = await readyGlobe(page);
  await expect(lastTap).toHaveText('none');
  await tapAt(page, isMobile, await hook.project(page, [2.35, 48.85]));
  await expect(lastTap).not.toHaveText('none');
  const [lng, lat] = (await lastTap.textContent())!.split(',').map(Number);
  expect(Math.abs(lng! - 2.35)).toBeLessThan(0.5);
  expect(Math.abs(lat! - 48.85)).toBeLessThan(0.5);
});

test('[GLB-07] with EOX never answering, the borders still draw and a tap still registers', async ({
  page,
  isMobile,
}) => {
  await page.unroute(EOX_ROUTE);
  // Left hanging: the imagery never arrives.
  await page.route(EOX_ROUTE, () => {});
  await globeTab(page);
  // The hook is there once the style has loaded, which does not wait for the imagery.
  const layerIds = () => hook.layerIds(page).catch(() => []);
  await expect.poll(layerIds).toContain('gt-country-borders');
  const lastTap = page.getByTestId('globe-last-tap');
  await tapAt(page, isMobile, await hook.project(page, [2.35, 48.85]));
  await expect(lastTap).not.toHaveText('none');
  await expect(page.locator('[data-ready="true"]')).toHaveCount(0);
});

/** A flat green tile, told apart at a glance from the fixture tile and the dark blue sphere. */
const COARSE_TILE = fileURLToPath(new URL('./fixtures/eox-tile-coarse.jpg', import.meta.url));
const COARSE_RGB = [46, 158, 68];
/** `FIXTURE_TILE`'s flat colour, 16 or more per channel from the sphere's `#0b2545`. */
const DETAIL_RGB = [27, 60, 91];

/** The page's colour at a point, as `[r, g, b]`: a 1px screenshot, decoded by the browser. */
async function pixelAt(page: Page, { x, y }: { x: number; y: number }) {
  const clip = { x: Math.round(x), y: Math.round(y), width: 1, height: 1 };
  const png = await page.screenshot({ clip });
  return page.evaluate(async (b64) => {
    // The e2e specs have no DOM types.
    const g = globalThis as unknown as {
      fetch(url: string): Promise<{ blob(): Promise<unknown> }>;
      createImageBitmap(blob: unknown): Promise<unknown>;
      OffscreenCanvas: new (w: number, h: number) => {
        getContext(kind: '2d'): {
          drawImage(image: unknown, x: number, y: number): void;
          getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
        };
      };
    };
    const blob = await (await g.fetch(`data:image/png;base64,${b64}`)).blob();
    const context = new g.OffscreenCanvas(1, 1).getContext('2d');
    context.drawImage(await g.createImageBitmap(blob), 0, 0);
    return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png.toString('base64'));
}

// Flat tiles render within a point or two of their colour; 6 keeps well clear of the sphere.
const near = (rgb: number[], want: number[]) => rgb.every((c, i) => Math.abs(c - want[i]!) <= 6);

test('[GLB-39] a jump onto new ground shows coarse imagery until the detail arrives', async ({
  page,
}) => {
  // Tiles at zoom 4 or coarser (the backdrop's) answer in green. Deeper ones answer too until the
  // opening view has loaded, and are held after that, until released.
  const held: Route[] = [];
  let holding = false;
  const detail = (route: Route) => route.fulfill({ path: FIXTURE_TILE, contentType: 'image/jpeg' });
  await page.unroute(EOX_ROUTE);
  await page.route(EOX_ROUTE, (route) => {
    const z = Number(/GoogleMapsCompatible\/(\d+)\//.exec(route.request().url())![1]);
    if (z <= 4) return route.fulfill({ path: COARSE_TILE, contentType: 'image/jpeg' });
    if (!holding) return detail(route);
    held.push(route);
    return undefined;
  });
  await readyGlobe(page);
  holding = true;
  // Inland Queensland, on the far side from the opening view, so no tile of it has loaded.
  const spot: [number, number] = [144, -22];
  await hook.jumpTo(page, spot, 8);
  const at = await hook.project(page, spot);
  await expect.poll(async () => near(await pixelAt(page, at), COARSE_RGB)).toBe(true);
  expect(held.length).toBeGreaterThan(0);
  holding = false;
  // A held request MapLibre gave up on (an evicted tile) can no longer be answered.
  await Promise.all(held.splice(0).map((route) => detail(route).catch(() => {})));
  await expect.poll(async () => near(await pixelAt(page, at), DETAIL_RGB)).toBe(true);
});

/** A tile URL's zoom. */
const tileZoom = (url: string) => Number(/GoogleMapsCompatible\/(\d+)\//.exec(url)![1]);

test('[GLB-40, GLB-C19] the first visit keeps every backdrop tile, and the next asks EOX for nothing', async ({
  page,
  eoxRequests,
}) => {
  // An automated browser skips the preload: this one says it is not automated.
  await page.addInitScript(() =>
    Object.defineProperty((globalThis as unknown as { navigator: object }).navigator, 'webdriver', {
      get: () => false,
    }),
  );
  await readyGlobe(page);
  const kept = () =>
    page.evaluate(async (name) => {
      // The e2e specs have no DOM types.
      const { caches } = globalThis as unknown as {
        caches: { open(name: string): Promise<{ keys(): Promise<unknown[]> }> };
      };
      return (await (await caches.open(name)).keys()).length;
    }, 'eox-s2cloudless-2025-backdrop-v1');
  await expect.poll(kept, { timeout: 30_000 }).toBe(341);
  // Each backdrop tile was asked for once: what the opening view drew was kept, not fetched again.
  const backdrop = eoxRequests.filter((url) => tileZoom(url) <= 4);
  expect(backdrop).toHaveLength(341);
  expect(new Set(backdrop).size).toBe(341);
  // The next visit opens zoomed out, on the backdrop alone, all of it kept.
  eoxRequests.splice(0);
  await page.reload();
  await globeReady(page);
  expect(await hook.zoom(page)).toBeLessThan(3.5);
  expect(eoxRequests).toEqual([]);
});

test('[GLB-15, GLB-17] a drag spins the globe and is not a tap', { tag: '@mobile' }, async ({ page, isMobile }) => {
  const { box, lastTap } = await readyGlobe(page);
  const before = await hook.center(page);
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  if (isMobile) {
    const touch = await touchSession(page);
    await touch('touchStart', [[cx, cy]]);
    for (let i = 1; i <= 5; i++) await touch('touchMove', [[cx + 12 * i, cy + 6 * i]]);
    await touch('touchEnd', []);
  } else {
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 60, cy + 30, { steps: 5 });
    await page.mouse.up();
  }
  await expect.poll(() => hook.center(page)).not.toEqual(before);
  await nextFrame(page);
  await expect(lastTap).toHaveText('none');
});

test('[GLB-17] wheel zooms the globe in', async ({ page, isMobile }) => {
  test.skip(isMobile, 'no wheel on a phone; the pinch test covers zoom there');
  const { box } = await readyGlobe(page);
  const before = await hook.zoom(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, -300);
  await expect.poll(() => hook.zoom(page)).toBeGreaterThan(before);
});

test('[GLB-15, GLB-17] a two-finger pinch zooms the globe in', { tag: '@mobile' }, async ({ page, isMobile }) => {
  test.skip(!isMobile, 'touch only');
  const { box, lastTap } = await readyGlobe(page);
  const before = await hook.zoom(page);
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  const touch = await touchSession(page);
  await touch('touchStart', [
    [cx - 20, cy],
    [cx + 20, cy],
  ]);
  for (let i = 1; i <= 5; i++) {
    await touch('touchMove', [
      [cx - 20 - 10 * i, cy],
      [cx + 20 + 10 * i, cy],
    ]);
  }
  await touch('touchEnd', []);
  await expect.poll(() => hook.zoom(page)).toBeGreaterThan(before);
  await expect(lastTap).toHaveText('none');
});

test('[GLB-16, GLB-C08] a double click or double tap is two taps, not a zoom', { tag: '@mobile' }, async ({ page, isMobile }) => {
  const { lastTap } = await readyGlobe(page);
  const before = await hook.zoom(page);
  const { x, y } = await hook.project(page, [2.35, 48.85]);
  if (isMobile) {
    await page.touchscreen.tap(x, y);
    await page.touchscreen.tap(x, y);
  } else {
    await page.mouse.dblclick(x, y);
  }
  await expect(lastTap).not.toHaveText('none');
  // A double-click zoom would be easing by now. Elapsed time is what this checks: nothing
  // happening has no signal to wait for.
  await page.waitForTimeout(500);
  expect(await hook.zoom(page)).toBe(before);
});

test('[GLB-09, GLB-C15] each mode draws its own layers', async ({ page }) => {
  await readyGlobe(page);
  const map = page.locator('[data-mode]');
  await expect(map).toHaveAttribute('data-mode', 'countryBorders');
  await expect.poll(() => hook.layerIds(page)).toContain('gt-country-borders');

  await pickMode(page, 'Bare');
  await expect(map).toHaveAttribute('data-mode', 'bare');
  await expect.poll(() => hook.layerIds(page)).toEqual([]);

  await pickMode(page, 'Highlight');
  await expect(page.getByRole('combobox', { name: 'Country' })).toHaveValue('France');
  await expect(map).toHaveAttribute('data-mode', 'highlight');
  await expect.poll(() => hook.layerIds(page)).toContain('gt-highlight-fill');
});

test('[GLB-15, GLB-C11] a tap in the space beside the globe is not a tap', { tag: '@mobile' }, async ({ page, isMobile }) => {
  const { box, lastTap } = await readyGlobe(page);
  // The slot's top-left corner: the sphere is a disc in the middle, with a margin around it.
  await tapAt(page, isMobile, { x: box.x + 8, y: box.y + 8 });
  await nextFrame(page);
  await expect(lastTap).toHaveText('none');
});

test('[GLB-15, GLB-C11] a tap on a reveal marker is not a tap on the globe', { tag: '@mobile' }, async ({ page, isMobile }) => {
  const { lastTap } = await readyGlobe(page);
  await tapAt(page, isMobile, await hook.project(page, [2.35, 48.85]));
  await expect(lastTap).not.toHaveText('none');
  const tapped = await lastTap.textContent();
  await page.getByRole('switch', { name: 'Show reveal' }).check();
  // The tap's marker, then the answer's.
  const answer = page.locator('.maplibregl-marker').nth(1);
  await expect(answer).toBeVisible();
  await (isMobile ? answer.tap() : answer.click());
  await nextFrame(page);
  await expect(lastTap).toHaveText(tapped!);
});

test('[GLB-12, GLB-C10, GLB-C15] the reveal shows its pins and the target named as a marker, read through the hook', async ({
  page,
  isMobile,
}) => {
  const { lastTap } = await readyGlobe(page);
  expect(await hook.markers(page)).toEqual([]);
  await tapAt(page, isMobile, await hook.project(page, [2.35, 48.85]));
  await expect(lastTap).not.toHaveText('none');
  await page.getByRole('switch', { name: 'Show reveal' }).check();
  await expect
    .poll(async () => (await hook.markers(page)).map((m) => [m.kind, m.text]))
    .toEqual([
      ['reveal', ''],
      ['reveal', ''],
      ['name', 'France'],
    ]);
  const [tap, answer, name] = await hook.markers(page);
  expect(Math.abs(tap!.lngLat[0] - 2.35)).toBeLessThan(0.5);
  expect(name!.lngLat).toEqual(answer!.lngLat);
  await expect(page.locator('.maplibregl-marker', { hasText: 'France' })).toBeVisible();
  await page.getByRole('switch', { name: 'Show reveal' }).uncheck();
  await expect.poll(() => hook.markers(page)).toEqual([]);
});

/**
 * Lose or restore the globe canvas's WebGL context through its WEBGL_lose_context extension (no DOM
 * types here). A lost context hands out no extensions, so the one fetched before the loss is kept
 * on the canvas.
 */
const webglContext = (page: Page, call: 'loseContext' | 'restoreContext') =>
  page.locator('canvas.maplibregl-canvas').evaluate((el, name) => {
    type LoseContext = Record<'loseContext' | 'restoreContext', () => void>;
    const canvasEl = el as unknown as {
      loseContextExt?: LoseContext;
      getContext(kind: string): { getExtension(ext: string): LoseContext | null } | null;
    };
    canvasEl.loseContextExt ??= canvasEl.getContext('webgl2')!.getExtension('WEBGL_lose_context')!;
    canvasEl.loseContextExt[name]();
  }, call);

test('[GLB-06] a lost WebGL context shows the message until the context comes back', async ({ page }) => {
  await readyGlobe(page);
  const canvas = page.locator('canvas.maplibregl-canvas');
  const message = page.getByRole('alert').filter({ hasText: "This browser can't draw the globe" });
  await expect.poll(() => hook.layerIds(page)).toContain('gt-country-borders');
  await webglContext(page, 'loseContext');
  await expect(message).toBeVisible();
  // A mode change while the context is lost is drawn once it comes back.
  await pickMode(page, 'Bare');
  await webglContext(page, 'restoreContext');
  await expect(message).toHaveCount(0);
  await expect(canvas).toBeVisible();
  // Until the restored style has loaded, the hook may throw or list the old layers.
  const layerIds = () => hook.layerIds(page).catch(() => null);
  await expect.poll(layerIds).toEqual([]);
});

/** How far the zoom is from the one that fits the whole sphere at the current centre. */
const offFit = async (page: Page) => {
  const [, lat] = await hook.center(page);
  const fit = (await hook.minZoom(page)) + Math.log2(Math.cos((lat * Math.PI) / 180));
  return Math.abs((await hook.zoom(page)) - fit);
};

test('[GLB-04, GLB-C08, GLB-C14] the globe opens on the whole sphere at 0°, 20°N and zooms out no further', { tag: '@mobile' }, async ({
  page,
  isMobile,
}) => {
  const { box } = await readyGlobe(page);
  const [lng, lat] = await hook.center(page);
  expect(Math.abs(lng)).toBeLessThan(0.01);
  expect(Math.abs(lat - 20)).toBeLessThan(0.01);
  await expect.poll(() => offFit(page)).toBeLessThan(0.02);
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  if (isMobile) {
    // Two fingers pinched together: a zoom out.
    const touch = await touchSession(page);
    await touch('touchStart', [
      [cx - 80, cy],
      [cx + 80, cy],
    ]);
    for (let i = 1; i <= 5; i++) {
      await touch('touchMove', [
        [cx - 80 + 12 * i, cy],
        [cx + 80 - 12 * i, cy],
      ]);
    }
    await touch('touchEnd', []);
  } else {
    await page.mouse.move(cx, cy);
    await page.mouse.wheel(0, 600);
  }
  // A zoom out would have eased by now. Elapsed time is what this checks: nothing happening has
  // no signal to wait for.
  await page.waitForTimeout(500);
  expect(await offFit(page)).toBeLessThan(0.02);
});

test('[GLB-09] region borders mode draws the country’s regions and its outline', async ({
  page,
}) => {
  await readyGlobe(page);
  await pickMode(page, 'Region borders');
  await expect(page.locator('[data-mode]')).toHaveAttribute('data-mode', 'regionBorders');
  // France's regions load lazily; until then the outline alone.
  await expect
    .poll(() => hook.layerIds(page))
    .toEqual(['gt-region-borders', 'gt-country-outline']);
});

test('[GLB-10] the reveal stays above the mode as the mode changes', async ({ page, isMobile }) => {
  const { lastTap } = await readyGlobe(page);
  await tapAt(page, isMobile, await hook.project(page, [2.35, 48.85]));
  await expect(lastTap).not.toHaveText('none');
  await page.getByRole('switch', { name: 'Show reveal' }).check();
  const reveal = ['gt-reveal-target-line', 'gt-reveal-path'];
  await expect.poll(() => hook.layerIds(page)).toEqual(['gt-country-borders', ...reveal]);
  await pickMode(page, 'Bare');
  await expect.poll(() => hook.layerIds(page)).toEqual(reveal);
  await pickMode(page, 'Region borders');
  await expect
    .poll(() => hook.layerIds(page))
    .toEqual(['gt-region-borders', 'gt-country-outline', ...reveal]);
});

test('[GLB-18, GLB-42, GLB-C11, GLB-C15] in progress mode a tap selects the feature it lands in, nothing on the sea, and is no tap', async ({
  page,
  isMobile,
}) => {
  const { lastTap } = await readyGlobe(page);
  await pickMode(page, 'Progress');
  await expect(page.locator('[data-mode]')).toHaveAttribute('data-mode', 'progress');
  await expect.poll(async () => Object.keys((await hook.progress(page))?.fills ?? {}).length).toBeGreaterThan(0);
  const selected = page.getByTestId('globe-selected');
  await expect(selected).toHaveText('none');
  await tapAt(page, isMobile, await hook.project(page, [2.35, 48.85]));
  await expect(selected).toHaveText('france');
  // Mid-Atlantic: in no feature and far from any dot.
  await tapAt(page, isMobile, await hook.project(page, [-30, 30]));
  await expect(selected).toHaveText('none');
  await expect(lastTap).toHaveText('none');
  await pickMode(page, 'Bare');
  await expect.poll(() => hook.progress(page)).toBeNull();
});

test('[GLB-42, GLB-C11] in progress mode the mouse reports the dot or feature it is over, once, and nothing elsewhere', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'a mouse');
  const { box } = await readyGlobe(page);
  await pickMode(page, 'Progress');
  await expect.poll(async () => (await hook.progress(page))?.dots.length).toBe(1);
  // The pointer is only tested while the camera is still.
  await expect.poll(() => hook.moving(page)).toBe(false);
  const hovered = page.getByTestId('globe-hovered');
  const log = page.getByTestId('globe-hover-log');
  const cursor = () => page.locator('canvas.maplibregl-canvas').evaluate((el) => (el as unknown as { style: { cursor: string } }).style.cursor);
  const over = async (at: [number, number]) => {
    const { x, y } = await hook.project(page, at);
    await page.mouse.move(x, y);
  };
  await expect(hovered).toHaveText('none');

  await over([2.35, 48.85]);
  await expect(hovered).toHaveText('france');
  expect(await cursor()).toBe('pointer');
  // Moving within the feature, then on to the dot, reports the dot with no second France.
  await over([2, 47]);
  await over([-40, 20]);
  await expect(hovered).toHaveText('demo-dot');
  expect(await cursor()).toBe('pointer');
  // The space around the sphere is nothing.
  await page.mouse.move(box.x + 2, box.y + 2);
  await expect(hovered).toHaveText('none');
  expect(await cursor()).toBe('');
  await over([2.35, 48.85]);
  await expect(hovered).toHaveText('france');
  // In no feature and clear of every dot.
  await over([-30, 30]);
  await expect(hovered).toHaveText('none');
  await over([2.35, 48.85]);
  await expect(hovered).toHaveText('france');
  // Leaving the globe, into the panel beside it.
  await page.mouse.move(box.x - 10, box.y + box.height / 2);
  await expect(hovered).toHaveText('none');
  await expect(log).toHaveText('france,demo-dot,none,france,none,france,none');
});

test('[GLB-20, GLB-C13] fitting a country frames its main part', async ({ page }) => {
  await readyGlobe(page);
  await pickMode(page, 'Highlight');
  await expect(page.getByRole('combobox', { name: 'Country' })).toHaveValue('France');
  await page.getByRole('button', { name: 'Fit country' }).click();
  // Metropolitan France, not French Guiana: centred on it, zoomed well past the whole sphere.
  await expect
    .poll(async () => {
      const [lng, lat] = await hook.center(page);
      return lng > -5 && lng < 9 && lat > 42 && lat < 51.5 && (await offFit(page)) > 2;
    })
    .toBe(true);
});

const ring = (page: Page) => page.getByTestId('hold-ring');

test.describe('[GLB-41, GLB-C20] press and hold', () => {
  test('[GLB-41, GLB-C20, GLB-C12, SCR-31] holding until the ring fills reports the point pressed, and the release is not a tap', { tag: '@mobile' }, async ({
    page,
    isMobile,
  }) => {
    const { lastTap } = await readyGlobe(page);
    const lastHold = page.getByTestId('globe-last-hold');
    await expect(lastHold).toHaveText('none');
    const { x, y } = await hook.project(page, [2.35, 48.85]);
    const finger = await pointer(page, isMobile);
    await finger.down(x, y);
    // Read in one page task as soon as the ring is there: the hold fires, and takes the ring away,
    // HOLD_MS after the press, and separate round-trips could land after that.
    const seen = await page.evaluate<{ pointerEvents: string; x: number; y: number; width: number; height: number } | null>(`(async () => {
      const start = performance.now();
      for (;;) {
        const el = document.querySelector('[data-testid="hold-ring"]');
        if (el) {
          const r = el.getBoundingClientRect();
          return { pointerEvents: getComputedStyle(el).pointerEvents, x: r.x, y: r.y, width: r.width, height: r.height };
        }
        if (performance.now() - start > 1000) return null;
        await new Promise((resolve) => requestAnimationFrame(() => resolve()));
      }
    })()`);
    expect(seen, 'the ring is in the page from the press').not.toBeNull();
    expect(seen!.pointerEvents).toBe('none');
    const box = seen!;
    expect(box.width).toBeGreaterThanOrEqual(64);
    expect(Math.abs(box.x + box.width / 2 - x)).toBeLessThan(1);
    expect(Math.abs(box.y + box.height / 2 - y)).toBeLessThan(1);
    await expect(lastHold).not.toHaveText('none');
    await expect(ring(page)).toHaveCount(0);
    const [lng, lat] = (await lastHold.textContent())!.split(',').map(Number);
    expect(Math.abs(lng! - 2.35)).toBeLessThan(0.5);
    expect(Math.abs(lat! - 48.85)).toBeLessThan(0.5);
    await finger.up();
    await nextFrame(page);
    await expect(lastTap).toHaveText('none');
  });

  test('[GLB-41, GLB-C20] the ring is in the page from the press but hidden until the delay passes', { tag: '@mobile' }, async ({
    page,
    isMobile,
  }) => {
    const { box } = await readyGlobe(page);
    // Sampled in the page from the ring's mount, so a slow round-trip cannot miss the hidden stretch.
    await page.evaluate(`(() => {
      const w = globalThis;
      w.__ringLog = [];
      let watching = false;
      const sample = () => {
        const el = document.querySelector('[data-testid="hold-ring"]');
        if (!el) { watching = false; return; }
        w.__ringLog.push(getComputedStyle(el).visibility);
        requestAnimationFrame(sample);
      };
      new MutationObserver(() => {
        if (watching || !document.querySelector('[data-testid="hold-ring"]')) return;
        watching = true;
        sample();
      }).observe(document.body, { childList: true, subtree: true });
    })()`);
    const finger = await pointer(page, isMobile);
    await finger.down(box.x + box.width / 2, box.y + box.height / 2);
    // Let go only once a frame has seen the ring visible: the release removes the ring.
    await expect.poll(() => page.evaluate<string[]>(`globalThis.__ringLog`)).toContain('visible');
    await finger.up();
    const log = await page.evaluate<string[]>(`globalThis.__ringLog`);
    expect(log[0]).toBe('hidden');
    expect(log).toContain('visible');
  });

  test('[GLB-41, GLB-C20] a press that becomes a drag at once shows no ring, and the globe turns', async ({
    page,
    isMobile,
  }) => {
    // The press, a rendered frame and the drag must all fall inside HOLD_RING_DELAY_MS, which two
    // round-trips to the browser cannot promise; so desktop's mouse events are sent from the page.
    test.skip(isMobile, 'synthetic mouse events: desktop only');
    const { box } = await readyGlobe(page);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    type Attempt = { moveAt: number; mountedFrames: number; everVisible: boolean };
    // The press, a rendered frame and the drag must all fall inside HOLD_RING_DELAY_MS. On a loaded
    // machine frames can be far apart, so an attempt that missed that is let go and tried again on a
    // fresh press; the ring's visibility is asserted only on one that held.
    await expect(async () => {
      await expect(ring(page)).toHaveCount(0);
      await nextFrame(page);
      const before = await hook.center(page);
      const result = await page.evaluate<Attempt>(`(async () => {
        const target = document.elementFromPoint(${cx}, ${cy});
        const ringEl = () => document.querySelector('[data-testid="hold-ring"]');
        const send = (kind, x, y, buttons) => {
          const at = { clientX: x, clientY: y, bubbles: true, pointerId: 1, button: 0, buttons };
          target.dispatchEvent(new PointerEvent('pointer' + kind, at));
          target.dispatchEvent(new MouseEvent('mouse' + kind, at));
        };
        const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
        const start = performance.now();
        send('down', ${cx}, ${cy}, 1);
        let mountedFrames = 0;
        let everVisible = false;
        const look = () => {
          const el = ringEl();
          if (!el) return;
          mountedFrames += 1;
          if (getComputedStyle(el).visibility === 'visible') everVisible = true;
        };
        // Until a frame has drawn the ring, so a ring with no delay would be seen.
        while (!ringEl() && performance.now() - start < ${HOLD_RING_DELAY_MS / 2}) await frame();
        look();
        await frame();
        look();
        const moveAt = performance.now() - start;
        send('move', ${cx + 40}, ${cy + 20}, 1);
        look();
        await frame();
        look();
        send('up', ${cx + 40}, ${cy + 20}, 0);
        return { moveAt, mountedFrames, everVisible };
      })()`);
      const held = result.moveAt < HOLD_RING_DELAY_MS && result.mountedFrames > 0;
      expect(held, 'no attempt had the drag inside the delay with the ring drawn, so the test proves nothing').toBe(true);
      expect(result.everVisible).toBe(false);
      await expect(ring(page)).toHaveCount(0);
      await expect.poll(() => hook.center(page)).not.toEqual(before);
    }).toPass({ timeout: 30_000 });
  });

  test('[GLB-41, GLB-C20] a press that replaces a live hold gets a fresh ring, hidden again for the delay', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'a mouse hold, then a synthetic touch press: desktop only');
    const { box } = await readyGlobe(page);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    type Result = { raced: boolean; count: number; first: boolean; visibility: string };
    let result!: Result;
    // One page task from "the first ring is visible" to the touch press, so no round-trip falls
    // inside the window before the mouse hold fires (HOLD_MS) and removes that ring. An attempt
    // whose first ring went before it was seen visible is let go and tried again on a fresh press.
    await expect(async () => {
      await expect(ring(page)).toHaveCount(0);
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      try {
        // The touch press cancels the mouse hold and starts its own in the same event.
        result = await page.evaluate<Result>(`(async () => {
          const frame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
          const ringEl = () => document.querySelector('[data-testid="hold-ring"]');
          const start = performance.now();
          let first = ringEl();
          while (!(first && getComputedStyle(first).visibility === 'visible')) {
            if (performance.now() - start > 1500) return { raced: true, count: 0, first: false, visibility: 'none' };
            await frame();
            const now = ringEl();
            if (first && !now) return { raced: true, count: 0, first: false, visibility: 'none' };
            first = now;
          }
          first.setAttribute('data-first', '');
          document.elementFromPoint(${cx}, ${cy}).dispatchEvent(new PointerEvent('pointerdown', {
            clientX: ${cx}, clientY: ${cy}, bubbles: true, pointerId: 7, pointerType: 'touch', button: 0, buttons: 1,
          }));
          await frame();
          const rings = document.querySelectorAll('[data-testid="hold-ring"]');
          const el = rings[0];
          return { raced: false, count: rings.length, first: !!el && el.hasAttribute('data-first'), visibility: el ? getComputedStyle(el).visibility : 'none' };
        })()`);
      } finally {
        await page.mouse.up();
      }
      expect(result.raced, 'the first ring went before it was seen visible').toBe(false);
    }).toPass({ timeout: 30_000 });
    expect(result.count).toBe(1);
    expect(result.first, 'the new press must mount a new ring').toBe(false);
    expect(result.visibility).toBe('hidden');
  });

  test('[GLB-41] letting go before the ring fills is a tap and no hold', { tag: '@mobile' }, async ({ page, isMobile }) => {
    const { lastTap } = await readyGlobe(page);
    await tapAt(page, isMobile, await hook.project(page, [2.35, 48.85]));
    await expect(lastTap).not.toHaveText('none');
    await page.waitForTimeout(PAST_HOLD_MS);
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
    await expect(ring(page)).toHaveCount(0);
  });

  test('[GLB-41] moving further than the slop cancels the hold, and the drag turns the globe', { tag: '@mobile' }, async ({
    page,
    isMobile,
  }) => {
    const { box } = await readyGlobe(page);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    const before = await hook.center(page);
    const finger = await pointer(page, isMobile);
    await finger.down(cx, cy);
    await expect(ring(page)).toBeAttached();
    await finger.moveTo(cx + 40, cy + 20);
    await expect(ring(page)).toHaveCount(0);
    await page.waitForTimeout(PAST_HOLD_MS);
    await finger.up();
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
    await expect.poll(() => hook.center(page)).not.toEqual(before);
  });

  test('[GLB-41, GLB-C20] a second finger down cancels the hold', { tag: '@mobile' }, async ({ page, isMobile }) => {
    test.skip(!isMobile, 'a second finger is touch only');
    const { box } = await readyGlobe(page);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    const touch = await touchSession(page);
    await touch('touchStart', [[cx, cy]]);
    await expect(ring(page)).toBeAttached();
    await touch('touchStart', [
      [cx, cy],
      [cx + 60, cy],
    ]);
    await expect(ring(page)).toHaveCount(0);
    await page.waitForTimeout(PAST_HOLD_MS);
    await touch('touchEnd', []);
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
  });

  test('[GLB-41, GLB-C20] the wheel cancels the hold', async ({ page, isMobile }) => {
    test.skip(isMobile, 'no wheel on a phone');
    const { box } = await readyGlobe(page);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await expect(ring(page)).toBeAttached();
    await page.mouse.wheel(0, -100);
    await expect(ring(page)).toHaveCount(0);
    await page.waitForTimeout(PAST_HOLD_MS);
    await page.mouse.up();
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
  });

  test('[GLB-41] changing the mode during a hold takes the ring away and reports no hold', async ({ page, isMobile }) => {
    test.skip(isMobile, 'drives the mode control by keyboard while the mouse button is down');
    const { box } = await readyGlobe(page);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await expect(ring(page)).toBeAttached();
    await page.getByRole('combobox', { name: 'Mode' }).focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(page.locator('[data-mode]')).not.toHaveAttribute('data-mode', 'countryBorders');
    await expect(ring(page)).toHaveCount(0);
    await page.waitForTimeout(PAST_HOLD_MS);
    await page.mouse.up();
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
  });

  test('[GLB-41] a press beside the sphere starts no ring', { tag: '@mobile' }, async ({ page, isMobile }) => {
    const { box } = await readyGlobe(page);
    const finger = await pointer(page, isMobile);
    await finger.down(box.x + 8, box.y + 8);
    await page.waitForTimeout(PAST_HOLD_MS);
    await expect(ring(page)).toHaveCount(0);
    await finger.up();
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
  });

  test('[GLB-41] a press on a reveal pin starts no ring', { tag: '@mobile' }, async ({ page, isMobile }) => {
    const { lastTap } = await readyGlobe(page);
    await tapAt(page, isMobile, await hook.project(page, [2.35, 48.85]));
    await expect(lastTap).not.toHaveText('none');
    await page.getByRole('switch', { name: 'Show reveal' }).check();
    const pin = page.locator('.maplibregl-marker').nth(1);
    await expect(pin).toBeVisible();
    const pinBox = (await pin.boundingBox())!;
    const finger = await pointer(page, isMobile);
    await finger.down(pinBox.x + pinBox.width / 2, pinBox.y + pinBox.height / 2);
    await page.waitForTimeout(PAST_HOLD_MS);
    await expect(ring(page)).toHaveCount(0);
    await finger.up();
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
  });

  test('[GLB-41, GLB-C20] a press on the attribution control starts no ring, though the sphere is behind it', { tag: '@mobile' }, async ({
    page,
    isMobile,
  }) => {
    await readyGlobe(page);
    // Zoomed in, the sphere fills the viewport, the control's corner included.
    await hook.jumpTo(page, [2.35, 48.85], 8);
    const control = (await page.locator('.maplibregl-ctrl-attrib').boundingBox())!;
    const finger = await pointer(page, isMobile);
    await finger.down(control.x + control.width / 2, control.y + control.height / 2);
    await page.waitForTimeout(PAST_HOLD_MS);
    await expect(ring(page)).toHaveCount(0);
    await finger.up();
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
  });

  test('[GLB-41] a mouse button other than the main one starts no ring, and the context menu is prevented', async ({
    page,
    isMobile,
  }) => {
    test.skip(isMobile, 'a mouse button');
    const { box } = await readyGlobe(page);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.evaluate(() => {
      const w = globalThis as unknown as {
        addEventListener(type: string, fn: (e: { defaultPrevented: boolean }) => void): void;
        __menuPrevented?: boolean;
      };
      w.addEventListener('contextmenu', (e) => {
        w.__menuPrevented = e.defaultPrevented;
      });
    });
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: 'right' });
    await page.waitForTimeout(PAST_HOLD_MS);
    await expect(ring(page)).toHaveCount(0);
    await page.mouse.up({ button: 'right' });
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
    expect(
      await page.evaluate(() => (globalThis as unknown as { __menuPrevented?: boolean }).__menuPrevented),
    ).toBe(true);
  });

  test('[GLB-41, GLB-C20] a Ctrl-click starts no ring', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a mouse button');
    const { box } = await readyGlobe(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.keyboard.down('Control');
    await page.mouse.down();
    await page.waitForTimeout(PAST_HOLD_MS);
    await expect(ring(page)).toHaveCount(0);
    await page.mouse.up();
    await page.keyboard.up('Control');
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
  });

  test('[GLB-C20] the context menu is prevented on the globe, not on a map control', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a mouse menu');
    await readyGlobe(page);
    const prevented = (selector: string) =>
      page.evaluate((s) => {
        const g = globalThis as unknown as {
          document: { querySelector(s: string): { dispatchEvent(e: unknown): boolean } | null };
          MouseEvent: new (type: string, init: object) => unknown;
        };
        const e = new g.MouseEvent('contextmenu', { bubbles: true, cancelable: true });
        return !g.document.querySelector(s)!.dispatchEvent(e);
      }, selector);
    expect(await prevented('canvas.maplibregl-canvas')).toBe(true);
    expect(await prevented('.maplibregl-ctrl-attrib')).toBe(false);
  });

  test('[GLB-41, GLB-C20] a pointercancel cancels the hold', async ({ page, isMobile }) => {
    test.skip(isMobile, 'dispatches the cancel for the mouse pointer');
    const { box } = await readyGlobe(page);
    await page.evaluate(() => {
      const w = globalThis as unknown as {
        addEventListener(type: string, fn: (e: { pointerId: number }) => void): void;
        __pid?: number;
      };
      w.addEventListener('pointerdown', (e) => (w.__pid = e.pointerId));
    });
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(ring(page)).toBeAttached();
    await page.evaluate(() => {
      const w = globalThis as unknown as {
        dispatchEvent(e: unknown): boolean;
        PointerEvent: new (type: string, init: object) => unknown;
        __pid?: number;
      };
      w.dispatchEvent(new w.PointerEvent('pointercancel', { pointerId: w.__pid }));
    });
    await expect(ring(page)).toHaveCount(0);
    await page.waitForTimeout(PAST_HOLD_MS);
    await page.mouse.up();
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
  });

  test('[GLB-C20] losing the WebGL context cancels the hold', async ({ page, isMobile }) => {
    test.skip(isMobile, 'a mouse press');
    const { box } = await readyGlobe(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect(ring(page)).toBeAttached();
    await webglContext(page, 'loseContext');
    await expect(ring(page)).toHaveCount(0);
    await page.waitForTimeout(PAST_HOLD_MS);
    await page.mouse.up();
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
  });

  test('[GLB-41] a press stops a camera flight where it is', async ({ page }) => {
    const { box } = await readyGlobe(page);
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    // In one task, so the flight the button starts is still under way when the press lands.
    const moving = await page.evaluate(
      ({ x, y }) => {
        const g = globalThis as unknown as {
          document: {
            querySelectorAll(s: string): { textContent: string; click(): void }[];
            querySelector(s: string): { dispatchEvent(e: unknown): void } | null;
          };
          PointerEvent: new (type: string, init: object) => unknown;
          __globe: { moving(): boolean };
        };
        const button = [...g.document.querySelectorAll('button')].find((b) => b.textContent === 'Fit country')!;
        button.click();
        const during = g.__globe.moving();
        const press = new g.PointerEvent('pointerdown', {
          pointerId: 1,
          pointerType: 'mouse',
          button: 0,
          clientX: x,
          clientY: y,
          bubbles: true,
        });
        g.document.querySelector('.maplibregl-map')!.dispatchEvent(press);
        return [during, g.__globe.moving()];
      },
      { x: cx, y: cy },
    );
    expect(moving).toEqual([true, false]);
  });

  test('[GLB-41] in progress mode no ring shows, and letting go is a tap as always', { tag: '@mobile' }, async ({
    page,
    isMobile,
  }) => {
    const { box } = await readyGlobe(page);
    await pickMode(page, 'Progress');
    await expect(page.locator('[data-mode]')).toHaveAttribute('data-mode', 'progress');
    const finger = await pointer(page, isMobile);
    await finger.down(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForTimeout(PAST_HOLD_MS);
    await expect(ring(page)).toHaveCount(0);
    await finger.up();
    await expect(page.getByTestId('globe-last-hold')).toHaveText('none');
    await expect(page.getByTestId('globe-selected')).not.toHaveText('none');
  });
});
