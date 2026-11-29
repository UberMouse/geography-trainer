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
