import { globeHooked, globeReady, hook, twoFrames, viewport } from './globeHook';
import { WAIT, mode, options } from './common';
import { appBar, disableWebgl, expect, test, type Locator, type Page } from './test';

// The app shell: one globe for every page, beside (or below) the page's column.

const column = (page: Page) => page.getByTestId('column');
const globeSlot = (page: Page) => page.getByTestId('globe-slot');
const tapPrompt = (page: Page) => page.getByText(/^Tap /);

/** Every page, with something on it that shows it has rendered (`ready`, where the heading shows up before the content). */
const PAGES: { path: string; heading: string; ready?: (page: Page) => Locator }[] = [
  { path: '/', heading: 'Geography Trainer', ready: (page) => page.getByTestId('today-new') },
  { path: '/play', heading: 'Play' },
  {
    path: '/play/five-taps',
    heading: 'Five Taps',
    ready: (page) => page.getByTestId('game-question'),
  },
  {
    path: '/play/hot-and-cold',
    heading: 'Hot & Cold',
    ready: (page) => page.getByTestId('hot-cold-game'),
  },
  { path: '/progress', heading: 'Progress', ready: (page) => page.getByTestId('tier-country') },
  { path: '/progress/france', heading: 'France' },
  { path: '/progress/united-states/united-states.texas', heading: 'Texas' },
  { path: '/placement', heading: 'Placement test' },
  { path: '/session', heading: 'Study', ready: (page) => page.getByTestId('session-question') },
  { path: '/settings', heading: 'Settings', ready: (page) => page.getByLabel('New items per day') },
  { path: '/credits', heading: 'Credits' },
  { path: '/playground?mode=globe', heading: 'Globe playground' },
  // A country, a region and a place, one at each rung (EXR-23).
  {
    path: '/playground?item=country:france&rung=1',
    heading: 'Map playground',
    ready: (page) => options(page).first(),
  },
  {
    path: '/playground?item=region:france.bretagne&rung=2',
    heading: 'Map playground',
    ready: tapPrompt,
  },
  {
    path: '/playground?item=place:honolulu_hawaii&rung=3',
    heading: 'Map playground',
    ready: tapPrompt,
  },
];

/** Pages whose globe is hidden at phone width. */
const NO_PHONE_GLOBE = ['/settings', '/credits'];

test(
  '[GLB-01] client-side links between pages keep the same globe',
  { tag: '@smoke' },
  async ({ page }) => {
    // Five pages, each loading its data and drawing on the globe: slow on a loaded machine.
    test.setTimeout(120_000);
    await page.goto('/');
    await globeHooked(page);
    const instance = await hook.instanceId(page);
    await page.getByRole('link', { name: /^Start/ }).click();
    await page.getByRole('link', { name: 'Back to Home' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Geography Trainer' })).toBeVisible();
    await page.getByRole('link', { name: 'Settings' }).click();
    await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
    await appBar(page).getByRole('link', { name: 'Progress' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: 'Geography Trainer' })).toBeVisible();
    expect(await hook.instanceId(page)).toBe(instance);
    await expect(page.locator('canvas.maplibregl-canvas')).toHaveCount(1);
  },
);

for (const { path, heading, ready } of PAGES) {
  test(
    `[SHL-01, SHL-02, SHL-03, SHL-C01, SCR-26, EXR-23] ${path}: the column sits beside the globe, or below it at phone width, and nothing scrolls sideways`,
    { tag: '@mobile' },
    async ({ page, isMobile }) => {
      // The phone's narrowest width the spec names (EXR-23).
      if (isMobile) await page.setViewportSize({ width: 360, height: 800 });
      await page.goto(path);
      // A world-data page (the placement test, a drill-down) can take over 5 s to show its heading under a full-suite load.
      if (heading)
        await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible(WAIT);
      if (ready) await expect(ready(page).first()).toBeVisible(WAIT);
      const vp = await viewport(page);
      const columnBox = (await column(page).boundingBox())!;
      expect(vp.scrollWidth).toBeLessThanOrEqual(vp.width);
      expect(vp.scrollHeight).toBeLessThanOrEqual(vp.height);
      if (!isMobile) {
        const slotBox = (await globeSlot(page).boundingBox())!;
        expect(columnBox.x).toBe(0);
        expect(Math.abs(columnBox.width - 320)).toBeLessThanOrEqual(2);
        expect(columnBox.height).toBeCloseTo(vp.height, 0);
        expect(slotBox.x).toBeGreaterThanOrEqual(columnBox.x + columnBox.width);
        expect(slotBox.x + slotBox.width).toBeCloseTo(vp.width, 0);
        expect(slotBox.height).toBeCloseTo(vp.height, 0);
      } else if (NO_PHONE_GLOBE.includes(path)) {
        await expect(globeSlot(page)).toBeHidden();
        expect(columnBox.y).toBe(0);
        expect(columnBox.height).toBeCloseTo(vp.height, 0);
      } else {
        const slotBox = (await globeSlot(page).boundingBox())!;
        expect(slotBox.y).toBeCloseTo(0, 0);
        expect(slotBox.height).toBeGreaterThanOrEqual(vp.height / 2 - 1);
        expect(slotBox.y + slotBox.height).toBeLessThanOrEqual(columnBox.y);
        expect(columnBox.y + columnBox.height).toBeCloseTo(vp.height, 0);
      }
      if (isMobile) {
        // The column's 16 px gutter: nothing the page shows touches its sides (SHL-C01).
        const shown = column(page).locator('main').locator('h1, button, a, input, select');
        const elements = await shown.all();
        // Past the heading: a page still loading shows only that, so a row without `ready` cannot pass on it.
        const controls = column(page).locator('main').locator('button, a, input, select');
        expect(
          await controls.count(),
          `${path}: the page shows a control besides its heading`,
        ).toBeGreaterThan(0);
        const offenders: string[] = [];
        for (const el of elements) {
          const box = await el.boundingBox();
          if (box && (box.x < 16 || box.x + box.width > vp.width - 16))
            offenders.push(await el.innerText());
        }
        expect(offenders, `${path}: elements touching the 16 px gutter`).toEqual([]);
      }
    },
  );
}

test(
  '[SHL-03, GLB-04] the globe hidden on Settings at phone width is the same map, resized when it shows again',
  { tag: '@mobile' },
  async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone width only');
    await page.goto('/');
    await globeHooked(page);
    const instance = await hook.instanceId(page);
    const homeLoaded = () => expect(page.getByRole('link', { name: 'Settings' })).toBeVisible();
    await homeLoaded();
    // The camera once Home's column has its full height (the globe's size follows it).
    const camera = async () => ({ zoom: await hook.zoom(page), center: await hook.center(page) });
    let before = await camera();
    await expect
      .poll(async () => {
        const last = before;
        before = await camera();
        return JSON.stringify(before) === JSON.stringify(last);
      })
      .toBe(true);
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(globeSlot(page)).toBeHidden();
    await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
    await homeLoaded();
    expect(await hook.instanceId(page)).toBe(instance);
    const canvas = page.locator('canvas.maplibregl-canvas');
    const sizeOff = async () => {
      const box = (await canvas.boundingBox())!;
      const slot = (await globeSlot(page).boundingBox())!;
      return Math.max(Math.abs(box.width - slot.width), Math.abs(box.height - slot.height));
    };
    await expect.poll(sizeOff).toBeLessThanOrEqual(1);
    // Hidden and shown again, the camera is where it was.
    await expect.poll(camera).toEqual(before);
  },
);

test(
  '[GLB-03, GLB-C08] the attribution is the compact ⓘ button at phone width, in full on wide screens',
  { tag: '@mobile' },
  async ({ page, isMobile }) => {
    await page.goto('/');
    await globeHooked(page);
    const attribution = page.locator('.maplibregl-ctrl-attrib');
    const text = attribution.getByText(/EOX IT Services/);
    if (!isMobile) {
      await expect(attribution).not.toHaveClass(/maplibregl-compact/);
      await expect(text).toBeVisible();
      return;
    }
    await expect(attribution).toHaveClass(/maplibregl-compact/);
    await expect(text).toBeHidden();
    await attribution.locator('.maplibregl-ctrl-attrib-button').tap();
    await expect(text).toBeVisible();
  },
);

test('[GLB-05] without WebGL the globe says so in its area and the column still works', async ({
  page,
}) => {
  await disableWebgl(page);
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.goto('/');
  const message = globeSlot(page).getByRole('alert');
  await expect(message).toHaveText(
    "This browser can't draw the globe: WebGL is off or unsupported.",
  );
  await expect(page.getByRole('heading', { level: 1, name: 'Geography Trainer' })).toBeVisible();
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  expect(errors).toEqual([]);
});

test(
  '[TLG-11] a test with the nogl tag runs with WebGL off',
  { tag: '@nogl' },
  async ({ page }) => {
    await page.goto('/');
    await expect(globeSlot(page).getByRole('alert')).toHaveText(
      "This browser can't draw the globe: WebGL is off or unsupported.",
    );
    expect(await page.evaluate(() => '__globe' in globalThis)).toBe(false);
  },
);

const REGION_FILE = /\/data\/regions\/([^/]+)\.topo\.json$/;

test('[STO-18] region files load only when a page needs one, and only its country’s', async ({
  page,
}) => {
  const fetched: string[] = [];
  page.on('request', (request) => {
    const match = REGION_FILE.exec(new URL(request.url()).pathname);
    if (match) fetched.push(match[1]!);
  });
  await page.goto('/');
  await globeHooked(page);
  // Home has drawn the countries: everything it needs has loaded.
  await expect.poll(() => hook.progress(page)).not.toBeNull();
  expect(fetched).toEqual([]);
  await page.goto('/progress/france');
  await expect(page.getByRole('heading', { level: 1, name: 'France' })).toBeVisible(WAIT);
  await expect.poll(() => fetched).toContain('france');
  expect(new Set(fetched)).toEqual(new Set(['france']));
});

test(
  '[GLB-13, GLB-C12] leaving a page for one that sets nothing leaves the globe bare, the camera where it was',
  { tag: '@mobile' },
  async ({ page, isMobile }) => {
    await page.goto('/playground?mode=globe');
    await globeReady(page);
    await expect.poll(() => hook.layerIds(page)).toContain('gt-country-borders');
    const at = await hook.project(page, [2.35, 48.85]);
    await (isMobile ? page.touchscreen.tap(at.x, at.y) : page.mouse.click(at.x, at.y));
    await expect(page.getByTestId('globe-last-tap')).not.toHaveText('none');
    await page.getByRole('switch', { name: 'Show reveal' }).check();
    await expect.poll(async () => (await hook.markers(page)).length).toBe(3);
    const camera = async () => ({ zoom: await hook.zoom(page), center: await hook.center(page) });
    const before = await camera();
    await column(page).getByRole('link', { name: 'Credits' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Credits' })).toBeVisible();
    await expect(mode(page)).toHaveAttribute('data-mode', 'bare');
    await expect.poll(() => hook.layerIds(page)).toEqual([]);
    expect(await hook.markers(page)).toEqual([]);
    expect(await camera()).toEqual(before);
  },
);

const FRANCE = { west: -5, east: 9, south: 42, north: 51.5 };

test('[GLB-21, GLB-20] a deep link frames its country once the globe opens, and Progress flies back to the world', async ({
  page,
}) => {
  await page.goto('/progress/france');
  await globeHooked(page);
  await expect
    .poll(async () => {
      const [lng, lat] = await hook.center(page);
      const inFrance =
        lng > FRANCE.west && lng < FRANCE.east && lat > FRANCE.south && lat < FRANCE.north;
      // Well past the whole sphere's zoom.
      return inFrance && (await hook.zoom(page)) > (await hook.minZoom(page)) + 1.5;
    })
    .toBe(true);
  await page.getByRole('link', { name: 'Back to the world' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
  // The world view: the opening centre at the zoom that fits the whole sphere.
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
});

/** Saba: stored as a point, so Home's globe shows it as a dot. */
const SABA: [number, number] = [-63.237, 17.633];

test(
  '[GLB-18, GLB-C11] on Home a tap on a dot, or a fingertip from it at sea, selects it; one well clear does not',
  { tag: '@mobile' },
  async ({ page, isMobile }) => {
    // Three page loads, each starting the globe on software WebGL: near 30 s on a busy machine.
    test.setTimeout(90_000);
    const tapNear = async (dx: number) => {
      await page.goto('/');
      await globeHooked(page);
      await expect
        .poll(async () => (await hook.progress(page))?.dots.some((d) => d.id === 'saba') ?? false)
        .toBe(true);
      // Stops Home's flight to the world, if one is under way.
      await hook.jumpTo(page, SABA, 6);
      await twoFrames(page);
      const { x, y } = await hook.project(page, SABA);
      await (isMobile ? page.touchscreen.tap(x + dx, y) : page.mouse.click(x + dx, y));
    };
    await tapNear(0);
    await expect(page).toHaveURL(/\/progress\/saba$/, WAIT);
    // 11 px west, about 13 km out to sea: outside the dot as drawn, within the fingertip's slack.
    await tapNear(-11);
    await expect(page).toHaveURL(/\/progress\/saba$/, WAIT);
    // 30 px west: clear of the dot.
    await tapNear(-30);
    // A tap on nothing opens nothing: no signal marks that, so elapsed time is what this checks.
    await page.waitForTimeout(300);
    await expect(page).toHaveURL(/\/$/);
  },
);
