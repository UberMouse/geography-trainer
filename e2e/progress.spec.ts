import { siblingRegionsText } from '../src/pages/drillView';
import { hook, type LngLat } from './globeHook';
import { startWithProgress, tapGlobe } from './sessionHelpers';
import { progressRow, writeMasteredChina, writeProgressFile } from './progressFiles';
import { WAIT, progressShowing } from './common';
import { expect, test } from './test';

// The Progress pages load the world's map data and draw on the globe: slow on a loaded machine.
test.describe.configure({ timeout: 120_000 });

/** The locked colour (`PROGRESS_COLOURS.locked` in `src/pages/progressView.ts`). */
const LOCKED = '#404040';

const GERMANY: LngLat = [10.4, 51.1];
const BAYERN: LngLat = [11.4, 48.9];
/** Inside Tunceli, a province of Türkiye that holds no place (near its centroid). */
const TUNCELI: LngLat = [39.5, 39.2];

test(
  '[SCR-07, SCR-09, SCR-11, SCR-12] a fresh Progress page: counts, legend, the country picker, nothing started',
  { tag: '@nogl' },
  async ({ page }) => {
    await page.goto('/progress');
    for (const tier of ['country', 'region', 'place']) {
      await expect(page.getByTestId(`tier-${tier}`)).toContainText('0 learned', WAIT);
    }

    // Progress's legend has the locked state too.
    const legend = page.getByRole('list', { name: 'Legend' }).getByRole('listitem');
    await expect(legend).toHaveCount(5);
    await expect(legend.first()).toHaveText('Locked');

    // Nothing started: the page says so and links to a session.
    await expect(page.getByTestId('started-countries')).toHaveCount(0);
    await expect(
      page.getByRole('main').getByRole('link', { name: 'Start', exact: true }),
    ).toHaveAttribute('href', '/session');

    const go = page.getByRole('button', { name: 'Go' });
    await expect(go).toBeDisabled();
    await page.getByLabel('Go to a country').selectOption({ label: 'Germany' });
    await expect(go).toBeEnabled();
    await go.click();
    await expect(page).toHaveURL(/\/progress\/germany$/);
  },
);

test('[SCR-06, SCR-14, SCR-15, SCR-17] a tap on Home opens a country, a tap there its region, and the drill-down links lead back to the world; a region page takes no tap', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  await progressShowing(page, 'germany');
  await tapGlobe(page, isMobile, GERMANY);
  await expect(page).toHaveURL(/\/progress\/germany$/);

  // Germany's regions, each filled: locked, as Germany is not mastered.
  const { fills } = await progressShowing(page, 'germany.bayern');
  expect(fills['germany.bayern']).toBe(LOCKED);
  await tapGlobe(page, isMobile, BAYERN);
  await expect(page).toHaveURL(/\/progress\/germany\/germany\.bayern$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Bayern', WAIT);

  // Bayern alone, with its places as dots, listed beside the map.
  const places = page.getByTestId('drill-list').locator('li');
  await expect(places.first()).toContainText('Master Bayern to unlock', WAIT);
  const placeCount = await places.count();
  await expect
    .poll(async () => {
      const shown = await hook.progress(page);
      return shown && { fills: Object.keys(shown.fills), dots: shown.dots.length };
    }, WAIT)
    .toEqual({ fills: ['germany.bayern'], dots: placeCount });
  await expect.poll(() => hook.layerIds(page)).toContain('gt-progress-dots');
  // A tap on it opens nothing.
  await tapGlobe(page, isMobile, BAYERN);
  // Give a wrong selection time to navigate before checking it did not: no signal marks that
  // nothing happened, so elapsed time is what this checks.
  await page.waitForTimeout(1_000);
  await expect(page).toHaveURL(/\/progress\/germany\/germany\.bayern$/);

  // The links lead back: to the country, to the region from the country's list, and to the world.
  await page.getByRole('link', { name: 'Back to Germany' }).click();
  await expect(page).toHaveURL(/\/progress\/germany$/);
  await page.getByTestId('drill-list').getByRole('link', { name: 'Bayern' }).click();
  await expect(page).toHaveURL(/\/progress\/germany\/germany\.bayern$/);
  await page.getByRole('link', { name: 'Back to Germany' }).click();
  await page.getByRole('link', { name: 'Back to the world' }).click();
  await expect(page).toHaveURL(/\/progress$/);
  await expect(page.getByRole('heading', { name: 'Progress', level: 1 })).toBeVisible(WAIT);
});

test('[GLB-C12, GLB-42] a tap on the sea opens nothing on Home or on a country page', async ({
  page,
  isMobile,
}) => {
  const sea: LngLat = [-30, 30];
  await page.goto('/');
  await progressShowing(page, 'germany');
  await tapGlobe(page, isMobile, sea);
  // No signal marks that nothing happened, so elapsed time is what this checks (as below).
  await page.waitForTimeout(1_000);
  await expect(page).toHaveURL(/\/$/);

  await tapGlobe(page, isMobile, GERMANY);
  await expect(page).toHaveURL(/\/progress\/germany$/);
  await progressShowing(page, 'germany.bayern');
  await tapGlobe(page, isMobile, sea);
  await page.waitForTimeout(1_000);
  await expect(page).toHaveURL(/\/progress\/germany$/);
});

test(
  '[SCR-32] the started list and the country picker name a territory with its state, and its page names it so',
  { tag: '@nogl' },
  async ({ page }, testInfo) => {
    const file = testInfo.outputPath('started-bermuda.json');
    await writeProgressFile(file, [
      progressRow('country:bermuda', 1, { dueInDays: 1, introducedAt: Date.now() }),
    ]);
    await startWithProgress(page, file, '/progress');
    await expect(
      page
        .getByTestId('started-countries')
        .getByRole('link', { name: 'Bermuda (UK)', exact: true }),
    ).toHaveAttribute('href', /\/progress\/bermuda$/);
    await page.getByLabel('Go to a country').selectOption({ label: 'Bermuda (UK)' });
    await page.getByRole('button', { name: 'Go' }).click();
    await expect(page).toHaveURL(/\/progress\/bermuda$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Bermuda (UK)', WAIT);
  },
);

test('[SCR-15] a country page fills its regions with no places too, and a tap on one opens its page', async ({
  page,
  isMobile,
}) => {
  await page.goto('/progress/turkiye');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Türkiye', WAIT);
  // Tunceli holds no place; it is filled like the others: locked, as Türkiye is not mastered.
  const { fills } = await progressShowing(page, 'turkiye.tunceli');
  expect(fills['turkiye.tunceli']).toBe(LOCKED);
  await tapGlobe(page, isMobile, TUNCELI);
  await expect(page).toHaveURL(/\/progress\/turkiye\/turkiye\.tunceli$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Tunceli', WAIT);
});

test(
  '[SCR-13, SCR-14] a region with no places has its own page, and its row waits for the regions with places',
  { tag: '@nogl' },
  async ({ page }, testInfo) => {
    const file = testInfo.outputPath('mastered-china.json');
    await writeMasteredChina(file);
    await startWithProgress(page, file, '/progress/china');
    await expect(page.getByTestId('drill-state')).toHaveText('(Mastered)', WAIT);
    // China is early (CUR-21), so its gate is open; none of its 35 regions with places is mastered.
    const list = page.getByTestId('drill-list');
    const wanChai = list.locator('li[data-item-id="region:china.wan-chai"]');
    await expect(wanChai).toHaveAttribute('data-state', 'locked');
    await expect(wanChai).toContainText(siblingRegionsText('China', 35, 0));
    await expect(list.locator('li[data-item-id="region:china.guangdong"]')).toHaveAttribute(
      'data-state',
      'new',
    );

    await wanChai.getByRole('link', { name: 'Wan Chai' }).click();
    await expect(page).toHaveURL(/\/progress\/china\/china\.wan-chai$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Wan Chai', WAIT);
    await expect(page.getByTestId('drill-state')).toHaveText('(Locked)');
    await expect(page.getByText('No places to learn here.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Back to China' })).toBeVisible();
  },
);

test('[SCR-06] detached regions use their own progress and open directly from Home', async ({
  page,
  isMobile,
}) => {
  await page.goto('/');
  const { fills } = await progressShowing(page, 'france.guadeloupe');
  for (const id of ['france.guadeloupe', 'spain.canary-is', 'portugal.azores']) {
    expect(fills[id]).toBe(LOCKED);
    expect(fills[id.split('.')[0]!]).not.toBe(LOCKED);
  }
  await tapGlobe(page, isMobile, [-61.7, 16.1]);
  await expect(page).toHaveURL(/\/progress\/france\/france\.guadeloupe$/);
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Guadeloupe', WAIT);
});
