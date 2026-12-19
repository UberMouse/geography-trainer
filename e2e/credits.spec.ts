import { appBar, expect, test } from './test';

test('[SCR-27] the footer opens the Credits page', { tag: '@nogl' }, async ({ page }) => {
  await page.goto('/');
  await page.getByRole('contentinfo').getByRole('link', { name: 'Credits' }).click();
  await expect(page).toHaveURL(/\/credits$/);
  await expect(page.getByRole('heading', { name: 'Credits' })).toBeVisible();
  // The app bar leads back to Home; the page has no link of its own to it.
  await expect(appBar(page).getByRole('link', { name: 'Geography Trainer' })).toHaveAttribute('href', '/');
  await expect(page.getByRole('main').getByRole('link', { name: /Back to Home|Progress|Settings/ })).toHaveCount(0);
  await expect(page.getByRole('main').getByRole('link', { name: 'MapTap.gg' })).toBeVisible();
  await expect(page.getByRole('main').getByRole('link', { name: 'Natural Earth' })).toBeVisible();
  await expect(page.getByRole('main')).toContainText(
    'Sentinel-2 cloudless – https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2025)',
  );
  await expect(page.getByRole('main').getByRole('link', { name: 'https://s2maps.eu' })).toHaveAttribute(
    'href',
    'https://s2maps.eu',
  );
});

test('[SCR-26] Credits does not scroll horizontally at 390 px', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/credits');
  await expect(page.getByRole('heading', { name: 'Credits' })).toBeVisible();
  const fits = await page.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth);
  expect(fits).toBe(true);
});

test('[SCR-27, SCR-C14] Credits credits the facts and lists the flags whose licence asks for credit', { tag: '@nogl' }, async ({
  page,
}) => {
  await page.goto('/credits');
  const main = page.getByRole('main');
  await expect(main.getByRole('link', { name: 'Wikidata' })).toHaveAttribute('href', 'https://www.wikidata.org/');
  await expect(main.getByRole('link', { name: 'CIA World Factbook' })).toHaveAttribute(
    'href',
    'https://github.com/factbook/factbook.json',
  );
  await expect(main.getByRole('link', { name: 'Wikimedia Commons' })).toHaveAttribute(
    'href',
    'https://commons.wikimedia.org/',
  );
  await expect(main).toContainText('Facts from Wikidata (CC0).');
  await expect(main).toContainText('final edition (public domain)');
  const flags = page.getByTestId('flag-credits');
  await expect(flags.getByRole('link', { name: /^Córdoba, Argentina: Cristian Baquero Lazcano, CC BY 4\.0$/ })).toHaveAttribute(
    'href',
    'https://commons.wikimedia.org/wiki/File:Bandera_de_la_Provincia_de_C%C3%B3rdoba_2014.svg',
  );
  // A public-domain flag is not listed.
  await expect(flags.getByRole('link', { name: /^France:/ })).toHaveCount(0);
});

test('[SCR-27, SCR-C14] a failed flag list leaves the rest of Credits, with Retry for the list', { tag: '@nogl' }, async ({
  page,
}) => {
  await page.route('**/facts/flags.json', (route) => route.fulfill({ status: 500, body: 'boom' }));
  await page.goto('/credits');
  const main = page.getByRole('main');
  await expect(main.getByRole('button', { name: 'Retry' })).toBeVisible();
  await expect(main).toContainText('Could not load the flag credits:');
  await expect(main.getByRole('link', { name: 'MapTap.gg' })).toBeVisible();
  await expect(main.getByRole('link', { name: 'Wikidata' })).toBeVisible();
  await page.unroute('**/facts/flags.json');
  await main.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByTestId('flag-credits').getByRole('listitem').first()).toBeVisible();
  await expect(main.getByRole('button', { name: 'Retry' })).toHaveCount(0);
});
