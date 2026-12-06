import { HOLD_HINT } from '../src/exercises/holdHint';
import { CONTINENT_VIEW_KM } from '../src/exercises/questionGlobe';
import { spanZoom } from '../src/maps/camera';
import { latAllowance, REVEAL_PADDING } from '../src/maps/globeOptions';
import { globeHooked, hook, viewport, type LngLat } from './globeHook';
import { PAST_HOLD_MS, pointer } from './press';
import { AIM_ZOOM, antipode, holdGlobe, tap, tapGlobe } from './sessionHelpers';
import { advanceClock, expect, test, type Locator, type Page } from './test';

// Each test loads the world's map data and draws on the globe: slow on a loaded machine.
test.describe.configure({ timeout: 90_000 });

/** Open one exercise in the playground and wait until its item is built and the globe is up. */
async function openExercise(page: Page, query: string) {
  await page.goto(`/playground?${query}`);
  await expect(page.getByTestId('item-id')).toBeVisible({ timeout: 30_000 });
  await globeHooked(page);
}

const options = (page: Page) => page.getByRole('group', { name: 'Options' }).getByRole('button');
const option = (page: Page, name: string) =>
  page.getByRole('group', { name: 'Options' }).getByRole('button', { name, exact: true });
const verdict = (page: Page) => page.getByRole('status');
const confirm = (page: Page) => page.getByRole('button', { name: 'Confirm' });
const ring = (page: Page) => page.getByTestId('hold-ring');
const mode = (page: Page) => page.locator('[data-mode]');

/** The item's answer point, as the playground shows it. */
async function itemAnswer(page: Page): Promise<LngLat> {
  const [lng, lat] = (await page.getByTestId('item-answer').innerText()).split(',').map(Number);
  return [lng!, lat!];
}

/**
 * The camera once it has stopped moving: the same centre and zoom twice, 300 ms apart. The first
 * comparison too is 300 ms after the first read, so a flight that starts a frame or two later (the
 * reveal's waits for the globe to be still, EXR-C03) is seen moving.
 */
async function settled(page: Page) {
  const read = async () => ({ center: await hook.center(page), zoom: await hook.zoom(page) });
  let last = await read();
  await page.waitForTimeout(300);
  await expect
    .poll(
      async () => {
        const before = last;
        last = await read();
        return JSON.stringify(last) === JSON.stringify(before);
      },
      { intervals: [300], timeout: 30_000 },
    )
    .toBe(true);
  return last;
}

const near = (a: LngLat, b: LngLat, degrees: number) =>
  Math.abs(a[0] - b[0]) <= degrees && Math.abs(a[1] - b[1]) <= degrees;

/**
 * The zoom at which the globe shows the continent view (EXR-09) across its shorter side, centred at
 * latitude `lat`: where an open-view question's ease ends (EXR-10), unless that is below the globe's
 * floor at that latitude (the minimum zoom plus `latAllowance(lat)`, GLB-C13).
 */
async function continentZoom(page: Page, lat: number) {
  const slot = await page.getByTestId('globe-slot').boundingBox();
  expect(slot).not.toBeNull();
  return Math.max(
    spanZoom(CONTINENT_VIEW_KM, Math.min(slot!.width, slot!.height), lat),
    (await hook.minZoom(page)) + latAllowance(lat),
  );
}

/** The great-circle angle between two points, in degrees. */
function arcDegrees([lng1, lat1]: LngLat, [lng2, lat2]: LngLat): number {
  const rad = Math.PI / 180;
  const cos =
    Math.sin(lat1 * rad) * Math.sin(lat2 * rad) +
    Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.cos((lng2 - lng1) * rad);
  return Math.acos(Math.min(1, Math.max(-1, cos))) / rad;
}

/** The point halfway along the great circle between two points (not antipodes). */
function arcMidpoint(a: LngLat, b: LngLat): LngLat {
  const rad = Math.PI / 180;
  const vector = ([lng, lat]: LngLat) => [
    Math.cos(lat * rad) * Math.cos(lng * rad),
    Math.cos(lat * rad) * Math.sin(lng * rad),
    Math.sin(lat * rad),
  ];
  const [x, y, z] = vector(a).map((v, i) => v + vector(b)[i]!) as [number, number, number];
  return [Math.atan2(y, x) / rad, Math.atan2(z, Math.hypot(x, y)) / rad];
}

test.describe('L1 highlighted → name', () => {
  test('[EXR-01, EXR-06, EXR-08, EXR-15, EXR-16] choosing the item is correct, and the globe then names it without moving', { tag: '@smoke' }, async ({
    page,
  }) => {
    await openExercise(page, 'item=country:france&rung=1');
    await expect(page.getByText('Which country is highlighted?')).toBeVisible();
    await expect(mode(page)).toHaveAttribute('data-mode', 'highlight');
    await expect(options(page)).toHaveCount(4);
    // The one status region is there, empty, before the answer, so the verdict is announced.
    await expect(verdict(page)).toHaveCount(1);
    await expect(verdict(page)).toBeEmpty();
    // The camera centres France among its neighbours.
    const before = await settled(page);
    expect(near(before.center, await itemAnswer(page), 5)).toBe(true);
    expect(await hook.markers(page)).toEqual([]);

    await option(page, 'France').click();
    await expect(verdict(page)).toHaveText(/^Correct/);
    await expect(option(page, 'France')).toHaveAttribute('data-mark', 'correct');
    await expect(page.getByTestId('last-correct')).toHaveText('true');
    await expect
      .poll(() => hook.markers(page))
      .toEqual([expect.objectContaining({ kind: 'name', text: 'France' })]);
    await expect.poll(() => hook.layerIds(page)).toContain('gt-reveal-target-line');
    expect(await hook.layerIds(page)).toContain('gt-highlight-fill');
    expect(await hook.layerIds(page)).not.toContain('gt-reveal-path');
    expect(await settled(page)).toEqual(before);
  });

  test('[EXR-06, EXR-13] choosing another option is incorrect and marks the item', async ({ page }) => {
    await openExercise(page, 'item=country:france&rung=1');
    const wrong: Locator = options(page)
      .filter({ hasNotText: /^France$/ })
      .first();
    await wrong.click();
    await expect(verdict(page)).toHaveText(/^Incorrect · it is France/);
    await expect(wrong).toHaveAttribute('data-mark', 'wrong');
    await expect(option(page, 'France')).toHaveAttribute('data-mark', 'correct');
    await expect(page.getByTestId('last-rating')).toHaveText('Again');
    await expect(page.getByTestId('last-km')).toHaveText('–');
  });

  test('[EXR-24] L1: a wrong answer names the region with its country', async ({ page }) => {
    await openExercise(page, 'item=region:france.bretagne&rung=1');
    await options(page)
      .filter({ hasNotText: /^Bretagne$/ })
      .first()
      .click();
    await expect(page.getByRole('status')).toContainText('it is Bretagne, France');
  });

  test('[EXR-06, EXR-C07] a click after the answer changes nothing', async ({ page }) => {
    await openExercise(page, 'item=country:france&rung=1');
    await option(page, 'France').click();
    await expect(verdict(page)).toHaveText(/^Correct/);
    const wrong = options(page)
      .filter({ hasNotText: /^France$/ })
      .first();
    await expect(wrong).toHaveAttribute('aria-disabled', 'true');
    // Playwright will not click an aria-disabled button; force it, as a user still can.
    await wrong.click({ force: true });
    await expect(verdict(page)).toHaveText(/^Correct/);
    await expect(wrong).not.toHaveAttribute('data-mark');
    await expect(page.getByTestId('last-correct')).toHaveText('true');
  });

  test('[EXR-17, EXR-C07] Next starts a fresh question, without the last one’s name on the globe', async ({
    page,
  }) => {
    await openExercise(page, 'item=country:france&rung=1');
    await option(page, 'France').click();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByTestId('item-id')).not.toHaveText('country:france');
    await expect(verdict(page)).toBeEmpty();
    await expect(page.locator('[data-mark]')).toHaveCount(0);
    await expect(page.locator('[aria-disabled]')).toHaveCount(0);
    await expect(options(page)).toHaveCount(4);
    await expect.poll(() => hook.markers(page)).toEqual([]);
    expect((await hook.layerIds(page)).filter((id) => id.startsWith('gt-reveal'))).toEqual([]);
  });

  test('[EXR-03, EXR-09] a place: the camera flies to its neighbourhood', async ({ page }) => {
    await openExercise(page, 'item=place:honolulu_hawaii&rung=1');
    await expect(page.getByText('Which place is marked?')).toBeVisible();
    await expect.poll(() => hook.layerIds(page)).toContain('gt-highlight-dot');
    const view = await settled(page);
    expect(near(view.center, await itemAnswer(page), 0.5)).toBe(true);
    expect(view.zoom).toBeGreaterThan(4);
  });

  test('[EXR-03] a region: the prompt asks which region of its country is highlighted', async ({
    page,
  }) => {
    await openExercise(page, 'item=region:france.bretagne&rung=1');
    await expect(page.getByText('Which region of France is highlighted?')).toBeVisible();
    await expect(mode(page)).toHaveAttribute('data-mode', 'highlight');
    await expect(options(page)).toHaveCount(4);
  });

  test('[EXR-03] a region of a country that takes "the": the prompt says of the United States', async ({
    page,
  }) => {
    await openExercise(page, 'item=region:united-states.texas&rung=1');
    await expect(page.getByText('Which region of the United States is highlighted?')).toBeVisible();
  });

  test('[EXR-18, EXR-13, EXR-C07] a right answer after the slow limit is correct but slow', async ({
    page,
  }) => {
    await openExercise(page, 'item=country:france&rung=1');
    await expect(options(page)).toHaveCount(4);
    // Past the slow limit (12 s, `MC_SLOW_MS`), timed from when the question first showed.
    await advanceClock(page, 12_500);
    await option(page, 'France').click();
    await expect(verdict(page)).toHaveText(/^Correct · slow/);
    await expect(page.getByTestId('last-rating')).toHaveText('Hard');
    await expect(page.getByTestId('last-correct')).toHaveText('true');
  });

  // Each area's main-part bounds [[west, south], [east, north]], read once from public/data and
  // rounded to 0.01° (0.001° for tiny Monaco).
  const areas: [string, [LngLat, LngLat]][] = [
    [
      'country:luxembourg',
      [
        [5.72, 49.44],
        [6.5, 50.17],
      ],
    ],
    [
      'country:germany',
      [
        [5.85, 47.28],
        [15.03, 54.95],
      ],
    ],
    [
      'region:switzerland.aargau',
      [
        [7.73, 47.14],
        [8.45, 47.63],
      ],
    ],
    [
      // Monaco's hit area (DAT-33): its land and 3 km of sea.
      'country:monaco',
      [
        [7.339, 43.691],
        [7.475, 43.764],
      ],
    ],
  ];
  for (const [item, [[west, south], [east, north]]] of areas) {
    test(`[EXR-09] an area (${item}) is centred and whole among its neighbours`, async ({
      page,
    }) => {
      await openExercise(page, `item=${item}&rung=1`);
      await expect(options(page).first()).toBeVisible();
      await settled(page);
      const area = (await page.locator('[data-ready]').boundingBox())!;
      const corners = await Promise.all(
        (
          [
            [west, south],
            [west, north],
            [east, south],
            [east, north],
          ] as LngLat[]
        ).map((c) => hook.project(page, c)),
      );
      const xs = corners.map((c) => c.x);
      const ys = corners.map((c) => c.y);
      const centreX = (Math.min(...xs) + Math.max(...xs)) / 2;
      const centreY = (Math.min(...ys) + Math.max(...ys)) / 2;
      expect(Math.abs(centreX - (area.x + area.width / 2))).toBeLessThanOrEqual(area.width * 0.1);
      expect(Math.abs(centreY - (area.y + area.height / 2))).toBeLessThanOrEqual(area.height * 0.1);
      const longer = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys));
      // Never a speck: the cap on a tiny area gives about 0.1 of the shorter side.
      expect(longer).toBeGreaterThanOrEqual(0.08 * Math.min(area.width, area.height));
      expect(longer).toBeLessThanOrEqual(0.6 * Math.min(area.width, area.height));
    });
  }

  for (const item of ['country:saba', 'country:vatican-city', 'place:the_bottom_netherlands']) {
    test(`[EXR-09] a point-only item (${item}): the camera flies to its neighbourhood`, async ({ page }) => {
      await openExercise(page, `item=${item}&rung=1`);
      await expect(options(page).first()).toBeVisible();
      const view = await settled(page);
      expect(near(view.center, await itemAnswer(page), 0.5)).toBe(true);
      expect(view.zoom).toBeGreaterThan(4);
    });
  }

  test('[EXR-25] L1: a territory’s option and its name on the globe carry its state, the United Kingdom its note', async ({
    page,
  }) => {
    await openExercise(page, 'item=country:bermuda&rung=1');
    await option(page, 'Bermuda (UK)').click();
    await expect(verdict(page)).toHaveText(/^Correct/);
    await expect
      .poll(async () => (await hook.markers(page)).filter((m) => m.kind === 'name').map((m) => m.text))
      .toEqual(['Bermuda (UK)']);

    await openExercise(page, 'item=country:united-kingdom&rung=1');
    await expect(option(page, 'United Kingdom (Gibraltar and the Cyprus bases)')).toBeVisible();
  });
});

test.describe('L2 and L3 name → tap', () => {
  test('[EXR-01, EXR-07, EXR-14, EXR-15] L3: a hold on the answer point is correct with maptap 100', { tag: ['@smoke', '@mobile'] }, async ({
    page,
    isMobile,
  }) => {
    await openExercise(page, 'item=country:france&rung=3');
    await expect(mode(page)).toHaveAttribute('data-mode', 'bare');
    // No Confirm button and no marker while unanswered: the hold alone answers.
    await expect(confirm(page)).toHaveCount(0);
    expect(await hook.markers(page)).toEqual([]);
    const answer = await itemAnswer(page);
    await holdGlobe(page, isMobile, answer);
    await expect(verdict(page)).toHaveText(/^Correct/);
    await expect(confirm(page)).toHaveCount(0);
    await expect(page.getByTestId('reveal-km')).toHaveText('inside the border');
    await expect(page.getByTestId('reveal-score')).toHaveText('100');
    await expect(page.getByTestId('last-score')).toHaveText('100');
    // The reveal: the tap and answer pins, the target's name, and the outline and path.
    await expect
      .poll(async () => (await hook.markers(page)).map((m) => `${m.kind}:${m.text}`).sort())
      .toEqual(['name:France', 'reveal:', 'reveal:']);
    expect(await hook.layerIds(page)).toEqual(
      expect.arrayContaining(['gt-reveal-target-line', 'gt-reveal-path']),
    );
  });

  test('[EXR-01, EXR-13, EXR-16] L2: a far hold on the bordered globe is incorrect; the reveal shows the whole globe on the answer', async ({
    page,
    isMobile,
  }) => {
    await openExercise(page, 'item=country:france&rung=2');
    await expect(mode(page)).toHaveAttribute('data-mode', 'countryBorders');
    const far: LngLat = [-150, -40];
    await holdGlobe(page, isMobile, far);
    await expect(verdict(page)).toHaveText(/^Incorrect · it is /);
    await expect(page.getByTestId('last-correct')).toHaveText('false');
    const score = Number(await page.getByTestId('reveal-score').textContent());
    expect(score).toBeLessThan(50);
    // Nearly opposite France: both cannot sit on the near side, so the whole globe, on the answer.
    const view = await settled(page);
    expect(near(view.center, await itemAnswer(page), 1)).toBe(true);
    expect(view.zoom).toBeLessThan(2);
  });

  test('[EXR-16] L2: a miss a few thousand km off frames the tap and the whole country together', async ({
    page,
    isMobile,
  }) => {
    await openExercise(page, 'item=country:france&rung=2');
    const moscow: LngLat = [37.6, 55.75];
    await holdGlobe(page, isMobile, moscow);
    await expect(verdict(page)).toHaveText(/^Incorrect · it is /);
    // The camera ends between the tap and France, with both on screen.
    const view = await settled(page);
    expect(near(view.center, moscow, 10)).toBe(false);
    expect(near(view.center, await itemAnswer(page), 10)).toBe(false);
    const slot = (await page.getByTestId('globe-slot').boundingBox())!;
    for (const at of [moscow, await itemAnswer(page)]) {
      const { x, y } = await hook.project(page, at);
      expect(x).toBeGreaterThan(slot.x);
      expect(x).toBeLessThan(slot.x + slot.width);
      expect(y).toBeGreaterThan(slot.y);
      expect(y).toBeLessThan(slot.y + slot.height);
    }
  });

  test('[GLB-C10] a long name at the answer stays inside the globe on a phone', { tag: '@mobile' }, async ({
    page,
    isMobile,
  }) => {
    test.skip(!isMobile, 'phone width only');
    await openExercise(page, 'item=country:united-kingdom&rung=2');
    // West Africa: a miss, so the reveal has the tap and the answer to frame.
    await holdGlobe(page, isMobile, [-15, 15]);
    await expect(verdict(page)).toHaveText(/^Incorrect/);
    // The verdict is in and the name marker with it, whether or not the reveal flies. Let any flight
    // end, then put the answer where the worst framed point sits: REVEAL_PADDING inside the right edge.
    await settled(page);
    const answer = await itemAnswer(page);
    const slot = page.getByTestId('globe-slot');
    const area = (await slot.boundingBox())!;
    const wanted = area.x + area.width - REVEAL_PADDING;
    const centred = (offset: number): LngLat => [answer[0] - offset, answer[1]];
    let [low, high] = [0, 40];
    for (let step = 0; step < 24; step++) {
      const mid = (low + high) / 2;
      await hook.jumpTo(page, centred(mid), 4);
      if ((await hook.project(page, answer)).x < wanted) low = mid;
      else high = mid;
    }
    await hook.jumpTo(page, centred(high), 4);
    const placed = (await hook.project(page, answer)).x;
    expect(Math.abs(placed - wanted), 'the answer is placed REVEAL_PADDING inside the right edge').toBeLessThan(2);
    // The marker follows the camera: once it stops moving, the name is measured.
    await settled(page);
    expect(Math.abs((await hook.project(page, answer)).x - wanted), 'the camera stayed where it was put').toBeLessThan(2);
    const name = slot.getByText('United Kingdom (Gibraltar and the Cyprus bases)');
    const box = await name.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(area.x);
    expect(box!.x + box!.width).toBeLessThanOrEqual(area.x + area.width);
  });

  test('[EXR-C03, EXR-16] L2: a drag made after the hold answered, released, still lets the reveal fly, which then frames the tap and the country', { tag: '@mobile' }, async ({
    page,
    isMobile,
  }) => {
    await openExercise(page, 'item=country:france&rung=2');
    const moscow: LngLat = [37.6, 55.75];
    await hook.jumpTo(page, moscow, AIM_ZOOM);
    const { x, y } = await hook.project(page, moscow);
    const finger = await pointer(page, isMobile);
    await finger.down(x, y);
    await expect(ring(page)).toBeAttached();
    await expect(verdict(page)).toHaveText(/^Incorrect · it is /, { timeout: 10_000 });
    // Still pressing: a drag past the slop whose release arrives before MapLibre has drawn it.
    const away = x > page.viewportSize()!.width / 2 ? -1 : 1;
    const [toX, toY] = [x + away * 100, y + 30];
    if (isMobile) {
      await finger.moveTo(toX, toY);
      await finger.up();
    } else {
      // The move and the release in one task, so no render frame comes between them.
      await page.evaluate(`(() => {
        const target = document.elementFromPoint(${toX}, ${toY});
        const at = { clientX: ${toX}, clientY: ${toY}, bubbles: true, pointerId: 1 };
        target.dispatchEvent(new PointerEvent('pointermove', { ...at, buttons: 1 }));
        target.dispatchEvent(new MouseEvent('mousemove', { ...at, buttons: 1 }));
        target.dispatchEvent(new PointerEvent('pointerup', { ...at, buttons: 0 }));
        target.dispatchEvent(new MouseEvent('mouseup', { ...at, buttons: 0 }));
      })()`);
    }
    // The drag alone moves the centre about a degree; only the reveal's flight takes it far off.
    await expect.poll(async () => near(await hook.center(page), moscow, 10), { timeout: 15_000 }).toBe(false);
    const view = await settled(page);
    expect(near(view.center, moscow, 10)).toBe(false);
    expect(near(view.center, await itemAnswer(page), 10)).toBe(false);
    const slot = (await page.getByTestId('globe-slot').boundingBox())!;
    for (const at of [moscow, await itemAnswer(page)]) {
      const p = await hook.project(page, at);
      expect(p.x).toBeGreaterThan(slot.x);
      expect(p.x).toBeLessThan(slot.x + slot.width);
      expect(p.y).toBeGreaterThan(slot.y);
      expect(p.y).toBeLessThan(slot.y + slot.height);
    }
  });

  test('[EXR-07, EXR-15] holds and taps after the answer are ignored, with no ring or hint left', async ({
    page,
    isMobile,
  }) => {
    await openExercise(page, 'item=country:france&rung=2');
    await tapGlobe(page, isMobile, [-150, -40]);
    await expect(page.getByText(HOLD_HINT)).toBeVisible();
    await holdGlobe(page, isMobile, [-150, -40]);
    await expect(verdict(page)).toHaveText(/^Incorrect/);
    // The answer leaves neither the ring nor the hint.
    await expect(ring(page)).toHaveCount(0);
    await expect(page.getByText(HOLD_HINT)).toHaveCount(0);
    const km = await page.getByTestId('last-km').textContent();
    // The press shows no ring even while held, and the reported result stays.
    const { x, y } = await hook.project(page, await itemAnswer(page));
    const finger = await pointer(page, isMobile);
    await finger.down(x, y);
    await page.waitForTimeout(PAST_HOLD_MS);
    await expect(ring(page)).toHaveCount(0);
    await finger.up();
    await tapGlobe(page, isMobile, await itemAnswer(page));
    await expect(page.getByText(HOLD_HINT)).toHaveCount(0);
    await expect(page.getByTestId('last-km')).toHaveText(km!);
    await expect(verdict(page)).toHaveText(/^Incorrect/);
  });

  test('[EXR-07, EXR-08] a short tap shows the hint and grades nothing; the hint stays until the answer', async ({
    page,
    isMobile,
  }) => {
    await openExercise(page, 'item=country:france&rung=3');
    // Unanswered: no marker and no hint until the first short tap.
    await expect(page.getByText(HOLD_HINT)).toHaveCount(0);
    expect(await hook.markers(page)).toEqual([]);
    await tapGlobe(page, isMobile, [10, 50]);
    await expect(page.getByText(HOLD_HINT)).toBeVisible();
    // Nothing graded or reported, and no marker.
    await expect(verdict(page)).toBeEmpty();
    await expect(page.getByTestId('last-correct')).toHaveText('–');
    expect(await hook.markers(page)).toEqual([]);
    await expect(confirm(page)).toHaveCount(0);
    // A second tap changes nothing.
    await tapGlobe(page, isMobile, [20, 45]);
    await expect(page.getByText(HOLD_HINT)).toHaveCount(1);
    await expect(verdict(page)).toBeEmpty();
    // A press released before it fills is only a tap.
    const { x, y } = await hook.project(page, [20, 45]);
    await tap(page, isMobile, x, y);
    await expect(verdict(page)).toBeEmpty();
  });

  test('[EXR-17, EXR-C07] Next starts a fresh question with no hint', async ({ page, isMobile }) => {
    await openExercise(page, 'item=country:france&rung=3');
    await tapGlobe(page, isMobile, [10, 50]);
    await holdGlobe(page, isMobile, [-150, -40]);
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByTestId('item-id')).not.toHaveText('country:france');
    await expect(verdict(page)).toBeEmpty();
    await expect(page.getByText(HOLD_HINT)).toHaveCount(0);
    await expect.poll(() => hook.markers(page)).toEqual([]);
  });

  /**
   * A click away from Next, on the prompt: it takes the focus off Next. (A click on the globe does
   * not: MapLibre keeps the press, so Next keeps the focus then, and Space presses it natively.)
   */
  const clickAwayFromNext = (page: Page) => page.getByText(/^Tap /).click();

  /** Answers France at L3, then clicks away, which takes the focus off Next. */
  async function answeredWithFocusOffNext(page: Page, isMobile: boolean) {
    await openExercise(page, 'item=country:france&rung=3');
    await holdGlobe(page, isMobile, [-150, -40]);
    await expect(verdict(page)).toHaveText(/^Incorrect/);
    await clickAwayFromNext(page);
    await expect(page.getByRole('button', { name: 'Next' })).not.toBeFocused();
  }

  for (const key of ['Space', 'Enter']) {
    test(`[EXR-17, EXR-C07] ${key} is Next, though a click elsewhere took the focus off Next`, async ({
      page,
      isMobile,
    }) => {
      await answeredWithFocusOffNext(page, isMobile);
      const scrollY = await page.evaluate(() => (globalThis as unknown as { scrollY: number }).scrollY);
      await page.keyboard.press(key);
      await expect(page.getByTestId('item-id')).not.toHaveText('country:france');
      await expect(verdict(page)).toBeEmpty();
      // Space would scroll the page if its default were not prevented.
      expect(await page.evaluate(() => (globalThis as unknown as { scrollY: number }).scrollY)).toBe(scrollY);
    });
  }

  test('[EXR-17, EXR-C07] Space held down past the answer moves on once: the next question ignores the repeats, and Space before the answer does nothing', async ({
    page,
    isMobile,
  }) => {
    await openExercise(page, 'item=country:france&rung=3');
    // Unanswered: both keys are ignored.
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('item-id')).toHaveText('country:france');
    await expect(verdict(page)).toBeEmpty();

    await holdGlobe(page, isMobile, [-150, -40]);
    await expect(verdict(page)).toHaveText(/^Incorrect/);
    await clickAwayFromNext(page);
    // Auto-repeat: the second keydown of a key that is still down has `repeat` set.
    await page.keyboard.down('Space');
    await page.keyboard.down('Space');
    await page.keyboard.down('Space');
    await page.keyboard.up('Space');
    await expect(page.getByTestId('item-id')).not.toHaveText('country:france');
    // The repeats did not answer or move past the next question.
    await expect(verdict(page)).toBeEmpty();
    await page.waitForTimeout(300);
    await expect(verdict(page)).toBeEmpty();
  });

  test('[EXR-17, EXR-C07] a key that is not Next leaves the answered question as it is: another button, a link, a field, a textarea, a select, an svg in a button, a repeat, Ctrl, Alt or Meta', async ({
    page,
    isMobile,
  }) => {
    await answeredWithFocusOffNext(page, isMobile);
    // Real elements in the real document, each sent a keydown that bubbles up to it. `true` is
    // not prevented: a key that is not Next keeps its own job; Next prevents the default. (A
    // script string: the e2e project has no DOM types.)
    const sent = await page.evaluate<Record<string, boolean>>(`(() => {
      const make = (html) => {
        const holder = document.createElement('div');
        holder.innerHTML = html;
        document.body.append(holder);
        return holder.firstElementChild;
      };
      const targets = {
        button: make('<button>other</button>'),
        link: make('<a href="#x">link</a>'),
        input: make('<input />'),
        textarea: make('<textarea></textarea>'),
        select: make('<select><option>a</option></select>'),
        editable: make('<div contenteditable="true">text</div>'),
        svg: make('<button><svg width="10" height="10"><circle r="4" /></svg></button>').querySelector('svg'),
      };
      const key = (name, target, init = {}) =>
        target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }));
      const out = {};
      for (const [name, target] of Object.entries(targets)) {
        out[name + ' Space'] = key(' ', target);
        out[name + ' Enter'] = key('Enter', target);
      }
      out.repeat = key(' ', document.body, { repeat: true });
      out['ctrl Enter'] = key('Enter', document.body, { ctrlKey: true });
      out['alt Enter'] = key('Enter', document.body, { altKey: true });
      out['meta Enter'] = key('Enter', document.body, { metaKey: true });
      return out;
    })()`);
    // Nothing was prevented, and the question is still the answered one.
    expect(Object.values(sent).every((notPrevented) => notPrevented)).toBe(true);
    await page.waitForTimeout(200);
    await expect(page.getByTestId('item-id')).toHaveText('country:france');
    await expect(verdict(page)).toHaveText(/^Incorrect/);

    // The same Space with focus on nothing special is Next, once, with its default prevented.
    const plain = await page.evaluate<boolean>(
      `document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }))`,
    );
    expect(plain).toBe(false);
    await expect(page.getByTestId('item-id')).not.toHaveText('country:france');
    await expect(verdict(page)).toBeEmpty();
  });

  for (const rung of [2, 3]) {
    test(`[EXR-24] L${rung}: a tap prompt names a region with its country, a country and a place as they are`, async ({
      page,
    }) => {
      const prompt = (text: string) => page.getByText(text, { exact: true });
      await openExercise(page, `item=region:france.bretagne&rung=${rung}`);
      await expect(prompt('Tap Bretagne, France')).toBeVisible();
      await openExercise(page, `item=country:france&rung=${rung}`);
      await expect(prompt('Tap France')).toBeVisible();
      await openExercise(page, `item=place:honolulu_hawaii&rung=${rung}`);
      await expect(prompt('Tap Honolulu, Hawaii, USA')).toBeVisible();
    });

    test(`[EXR-24] L${rung}: a wrong answer names the region with its country, the globe by its name alone`, async ({
      page,
      isMobile,
    }) => {
      await openExercise(page, `item=region:france.bretagne&rung=${rung}`);
      await holdGlobe(page, isMobile, [-150, -40]);
      await expect(verdict(page)).toHaveText(/^Incorrect · it is Bretagne, France/);
      await expect
        .poll(async () => (await hook.markers(page)).filter((m) => m.kind === 'name').map((m) => m.text))
        .toEqual(['Bretagne']);
    });
  }

  for (const rung of [2, 3]) {
    test(`[EXR-25] L${rung}: a tap prompt and a verdict name a territory with its state, a place as maptap does`, async ({
      page,
      isMobile,
    }) => {
      await openExercise(page, `item=country:bermuda&rung=${rung}`);
      await expect(page.getByText('Tap Bermuda (UK)', { exact: true })).toBeVisible();
      await holdGlobe(page, isMobile, [-150, -40]);
      await expect(verdict(page)).toHaveText(/^Incorrect · it is Bermuda \(UK\)/);

      await openExercise(page, `item=place:hamilton_bermuda&rung=${rung}`);
      await expect(page.getByText('Tap Hamilton, Bermuda', { exact: true })).toBeVisible();
    });
  }

  test('[EXR-02, EXR-09] L3 region: its country’s outline alone, the camera fitting its main part', async ({
    page,
  }) => {
    await openExercise(page, 'item=region:france.bretagne&rung=3');
    await expect(mode(page)).toHaveAttribute('data-mode', 'regionBorders');
    await expect.poll(() => hook.layerIds(page)).toContain('gt-country-outline');
    expect(await hook.layerIds(page)).not.toContain('gt-region-borders');
    const view = await settled(page);
    expect(near(view.center, [2, 46.5], 3)).toBe(true);
  });

  test('[EXR-02, EXR-09] L2 region: the camera fits its country, whose region borders show', async ({ page }) => {
    await openExercise(page, 'item=region:france.bretagne&rung=2');
    await expect(mode(page)).toHaveAttribute('data-mode', 'regionBorders');
    await expect.poll(() => hook.layerIds(page)).toContain('gt-region-borders');
    const view = await settled(page);
    // France's main part spans about 5°W–8°E, 42–51°N.
    expect(near(view.center, [2, 46.5], 3)).toBe(true);
  });

  // Each with about where its country's main part centres: the contiguous US, mainland France.
  const outlying: [string, LngLat][] = [
    ['region:united-states.hawaii', [-98, 39]],
    ['place:honolulu_hawaii', [-98, 39]],
    ['region:france.reunion', [2.5, 46.5]],
    ['place:saint_denis_reunion', [2.5, 46.5]],
  ];
  for (const [item, mainland] of outlying) {
    // A region at L3 is framed as at L2; a place at L3 is an open-view question (EXR-10), so it is not tested here.
    for (const rung of item.startsWith('region:') ? [2, 3] : [2]) {
      test(`[EXR-09, EXR-12] L${rung} outside its country’s main part (${item}): the whole world, with it in view`, async ({
        page,
      }) => {
        await openExercise(page, `item=${item}&rung=${rung}`);
        await expect(mode(page)).toHaveAttribute('data-mode', 'regionBorders');
        const view = await settled(page);
        const answer = await itemAnswer(page);
        // The whole sphere, as the opening view zooms (`worldView`), centred halfway between the
        // main part and the answer.
        expect(near(view.center, arcMidpoint(mainland, answer), 3)).toBe(true);
        const worldZoom =
          (await hook.minZoom(page)) + Math.log2(Math.cos((view.center[1] * Math.PI) / 180));
        expect(view.zoom).toBeCloseTo(worldZoom, 1);
        // Well on the near side of the globe (`project` does not cull the far side), and in the slot.
        expect(arcDegrees(view.center, answer)).toBeLessThan(80);
        const at = await hook.project(page, answer);
        const slot = await page.getByTestId('globe-slot').boundingBox();
        expect(slot).not.toBeNull();
        expect(at.x).toBeGreaterThanOrEqual(slot!.x);
        expect(at.x).toBeLessThanOrEqual(slot!.x + slot!.width);
        expect(at.y).toBeGreaterThanOrEqual(slot!.y);
        expect(at.y).toBeLessThanOrEqual(slot!.y + slot!.height);
      });
    }
  }

  test('[EXR-09, EXR-10, GLB-20, GLB-C13] L2 country: the camera keeps its centre and eases out to the continent view', async ({
    page,
  }) => {
    await openExercise(page, 'item=region:france.bretagne&rung=1');
    await settled(page);
    await page.getByRole('combobox', { name: 'Tier' }).selectOption('country');
    // The country at L1 first (its own close view), so the move to L2 starts from a view that shows less.
    await expect(page.getByTestId('item-id')).toHaveText(/^country:/);
    const before = await settled(page);
    await page.getByRole('combobox', { name: 'Rung' }).selectOption('2');
    await expect(mode(page)).toHaveAttribute('data-mode', 'countryBorders');
    const view = await settled(page);
    expect(near(view.center, before.center, 0.05)).toBe(true);
    expect(view.zoom).toBeLessThan(before.zoom - 1);
    expect(view.zoom).toBeCloseTo(await continentZoom(page, view.center[1]), 1);
  });

  test('[EXR-11] Next during the reveal’s flight eases the next open-view question out from where the flight stopped', async ({
    page,
    isMobile,
  }) => {
    await openExercise(page, 'item=country:france&rung=2');
    const [lng, lat] = await itemAnswer(page);
    // A hold well under REVEAL_WORLD_KM from the answer: the reveal flies in to frame the pair.
    const held: LngLat = [lng, lat - 3];
    await holdGlobe(page, isMobile, held);
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByTestId('item-id')).not.toHaveText('country:france');
    // The next country question is an open-view one: out to the continent view around the centre
    // the flight had reached (near the pair), not the reveal's closer zoom and not [0, 20].
    const view = await settled(page);
    expect(near(view.center, [lng, lat - 1.5], 6)).toBe(true);
    expect(view.zoom).toBeCloseTo(await continentZoom(page, view.center[1]), 1);
  });

  for (const item of ['place:honolulu_hawaii', 'country:finland']) {
    test(`[EXR-10, GLB-20, GLB-C13] L3 (${item}): the camera keeps its centre and eases out to the continent view`, async ({
      page,
    }) => {
      await openExercise(page, `item=${item}&rung=1`);
      const before = await settled(page);
      await page.getByRole('combobox', { name: 'Rung' }).selectOption('3');
      await expect(mode(page)).toHaveAttribute('data-mode', 'bare');
      const view = await settled(page);
      expect(near(view.center, before.center, 0.05)).toBe(true);
      expect(view.zoom).toBeLessThan(before.zoom - 1);
      expect(view.zoom).toBeCloseTo(await continentZoom(page, view.center[1]), 1);
    });
  }

  test('[EXR-10, EXR-11] Next after a far reveal never zooms the next open-view question in', async ({
    page,
    isMobile,
  }) => {
    await openExercise(page, 'item=country:france&rung=2');
    // A hold at the answer's antipode: the reveal flies a whole-globe move.
    await holdGlobe(page, isMobile, antipode(await itemAnswer(page)));
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByTestId('item-id')).not.toHaveText('country:france');
    const view = await settled(page);
    expect(view.zoom).toBeLessThanOrEqual((await continentZoom(page, view.center[1])) + 0.1);
  });

  test('[EXR-10, GLB-20, GLB-C13] L3: a view as wide as the continent view or wider does not move', async ({ page }) => {
    await openExercise(page, 'item=place:honolulu_hawaii&rung=1');
    await settled(page);
    await hook.jumpTo(page, [10, 20], await hook.minZoom(page));
    const before = await settled(page);
    expect(before.zoom).toBeLessThan(await continentZoom(page, 20));
    await page.getByRole('combobox', { name: 'Rung' }).selectOption('3');
    await expect(mode(page)).toHaveAttribute('data-mode', 'bare');
    expect(await settled(page)).toEqual(before);
  });
});

test.describe('phone width', () => {
  for (const rung of [1, 2, 3]) {
    test(`[EXR-23] L${rung}: no horizontal scroll for a country, a region and a place`, async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 800 });
      for (const item of ['country:france', 'region:france.bretagne', 'place:honolulu_hawaii']) {
        await openExercise(page, `item=${item}&rung=${rung}`);
        await expect(
          rung === 1 ? options(page).first() : page.getByText(/^Tap /),
        ).toBeVisible();
        const vp = await viewport(page);
        expect(vp.scrollWidth, item).toBeLessThanOrEqual(vp.width);
      }
    });
  }
});
