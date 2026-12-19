import { expect, test } from './test';

test('[SHL-05] home shows the heading and credit links', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'Geography Trainer' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'MapTap.gg' })).toHaveAttribute(
    'href',
    'https://maptap.gg',
  );
  await expect(page.getByRole('link', { name: 'Natural Earth' })).toHaveAttribute(
    'href',
    'https://www.naturalearthdata.com',
  );
});

test('[SHL-04] unknown paths redirect to home', { tag: '@smoke' }, async ({ page }) => {
  await page.goto('/no-such-page');
  await expect(page).toHaveURL('/');
});

