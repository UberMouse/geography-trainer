import { answer, current, next, startWithProgress, summary } from './sessionHelpers';
import { writeOneCountryDueAtL1 } from './progressFiles';
import { WAIT } from './common';
import { expect, test, type Page } from './test';

// A session loads the world's map data and draws on the globe: slow on a loaded machine.
test.describe.configure({ timeout: 240_000 });

const card = (page: Page) => page.getByTestId('fact-card');
/** The value of the card's line labelled `label`. */
const line = (page: Page, label: string) => card(page).locator(`dt:text-is("${label}") + dd`);

/** Every request for a file under `facts/`, from now on. */
function factsRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (req) => {
    const { pathname } = new URL(req.url());
    if (pathname.startsWith('/facts/')) urls.push(pathname);
  });
  return urls;
}

test('[FCT-01, FCT-02, FCT-07] a session’s country reveal shows its fact card under Next, and no card before the answer', async ({
  page,
  isMobile,
}, testInfo) => {
  const file = testInfo.outputPath('one-country-due-at-l1.json');
  await writeOneCountryDueAtL1(file);
  const requests = factsRequests(page);
  await startWithProgress(page, file);
  expect(requests, 'Home fetched no facts and no flag').toEqual([]);
  await page.getByRole('link', { name: /^Start/ }).click();
  const q = await current(page);
  expect(q.itemId).toBe('country:argentina');
  await expect(card(page)).toHaveCount(0);

  // A wrong answer shows the same card as a right one.
  await answer(page, isMobile, q, { miss: true });
  await expect(card(page)).toBeVisible(WAIT);
  await expect(card(page).getByRole('img', { name: 'Flag of Argentina' })).toBeVisible();
  await expect(card(page)).toContainText('Argentina');
  await expect(line(page, 'Capital')).toHaveText('Buenos Aires');
  await expect(card(page)).toContainText(
    'Facts from Wikidata and the CIA World Factbook (final edition, 2026)',
  );
  const nextBox = (await page.getByRole('button', { name: 'Next' }).boundingBox())!;
  const cardBox = (await card(page).boundingBox())!;
  expect(cardBox.y).toBeGreaterThanOrEqual(nextBox.y + nextBox.height);
  expect(requests).toEqual(['/facts/countries.json', '/facts/flags/argentina.png']);

  // The card goes with the reveal (the session's one question).
  await next(page);
  await expect(summary(page)).toBeVisible(WAIT);
  await expect(card(page)).toHaveCount(0);
});

test('[FCT-05, FCT-02] a country’s Progress page shows its card under the title, before its list', async ({
  page,
}) => {
  await page.goto('/progress/germany');
  await expect(card(page)).toBeVisible(WAIT);
  await expect(card(page).getByRole('img', { name: 'Flag of Germany' })).toBeVisible();
  await expect(line(page, 'Capital')).toHaveText('Berlin');
  await expect(line(page, 'Currency')).toHaveText('euro');
  await expect(line(page, 'Language')).toHaveText('German');
  await expect(card(page).locator('dt')).toHaveText([
    'Capital',
    'Currency',
    'Language',
    'Industries',
    'Top exports',
    'Natural resources',
  ]);
  const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
  const cardBox = (await card(page).boundingBox())!;
  const list = (await page.getByTestId('drill-list').boundingBox())!;
  expect(cardBox.y).toBeGreaterThanOrEqual(title.y + title.height);
  expect(list.y).toBeGreaterThanOrEqual(cardBox.y + cardBox.height);
});

test(
  '[FCT-04, FCT-05, FCT-07] a region’s Progress page shows its flag and capital, loading only its country’s region facts',
  { tag: '@nogl' },
  async ({ page }) => {
    const requests = factsRequests(page);
    await page.goto('/progress/germany/germany.bayern');
    await expect(card(page)).toBeVisible(WAIT);
    await expect(card(page).getByRole('img', { name: 'Flag of Bayern' })).toBeVisible();
    await expect(card(page).locator('dt')).toHaveText(['Capital']);
    await expect(line(page, 'Capital')).toHaveText('Munich');
    await expect(card(page)).toContainText(/Facts from Wikidata$/);
    expect(requests.filter((u) => u.startsWith('/facts/regions/'))).toEqual([
      '/facts/regions/germany.json',
    ]);
  },
);

test(
  '[FCT-06] a failed facts load leaves the page without a card or an error; a failed flag leaves the card without it',
  { tag: '@nogl' },
  async ({ page }) => {
    await page.route('**/facts/countries.json', (route) =>
      route.fulfill({ status: 500, body: 'boom' }),
    );
    await page.goto('/progress/germany');
    await expect(page.getByTestId('drill-list')).toBeVisible(WAIT);
    await expect(card(page)).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    await expect(page.getByRole('main')).not.toContainText(/Could not load|Retry/);

    // The next card to show, on the same visit, tries the load again.
    await page.unroute('**/facts/countries.json');
    await page.route('**/facts/flags/germany.png', (route) =>
      route.fulfill({ status: 404, body: '' }),
    );
    await page.getByTestId('drill-list').getByRole('link', { name: 'Bayern', exact: true }).click();
    await expect(card(page)).toContainText('Munich', WAIT);
    await page.getByRole('link', { name: 'Back to Germany' }).click();
    await expect(line(page, 'Capital')).toHaveText('Berlin', WAIT);
    await expect(card(page).getByRole('img')).toHaveCount(0);
    await expect(card(page)).toContainText('Germany');
  },
);

test(
  '[FCT-08] at 360 px a card with every line wraps within the card, with no sideways scroll',
  { tag: '@mobile' },
  async ({ page, isMobile }) => {
    test.skip(!isMobile, 'phone width only');
    await page.setViewportSize({ width: 360, height: 780 });
    await page.goto('/progress/afghanistan');
    await expect(card(page).locator('dt')).toHaveCount(6, WAIT);
    const fits = await page.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth);
    expect(fits).toBe(true);
    const box = (await card(page).boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(360);
    for (const dd of await card(page).locator('dd').all()) {
      const ddBox = (await dd.boundingBox())!;
      expect(ddBox.x + ddBox.width).toBeLessThanOrEqual(box.x + box.width);
    }
  },
);
