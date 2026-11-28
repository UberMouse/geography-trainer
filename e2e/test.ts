import { fileURLToPath } from 'node:url';
import { test as base, type Page } from '@playwright/test';

export { expect, type Locator, type Page } from '@playwright/test';

export const EOX_ROUTE = 'https://tiles.maps.eox.at/**';
/** The tile every EOX request gets by default: a flat `#1b3c5b`. */
export const FIXTURE_TILE = fileURLToPath(new URL('./fixtures/eox-tile.jpg', import.meta.url));

/**
 * Playwright's `test`, with every request to EOX answered by the local fixture tile: the app
 * shell shows the globe on every page, and no test touches EOX. `eoxRequests` lists the tile URLs
 * the page asked for.
 */
export const test = base.extend<{ eoxRequests: string[]; e2eClock: void }>({
  // `performance.now()` plus an offset the test advances (`advanceClock`), so a slow answer
  // does not wait in real time. The offset starts at 0 on every page load.
  e2eClock: [
    async ({ page }, use) => {
      await page.addInitScript(() => {
        let offset = 0;
        const real = performance.now.bind(performance);
        performance.now = () => real() + offset;
        (globalThis as unknown as { __e2eClock: unknown }).__e2eClock = {
          advance(ms: number) {
            offset += ms;
          },
        };
      });
      await use();
    },
    { auto: true },
  ],
  eoxRequests: [
    async ({ page }, use) => {
      const requests: string[] = [];
      await page.route(EOX_ROUTE, (route) => {
        requests.push(route.request().url());
        return route.fulfill({ path: FIXTURE_TILE, contentType: 'image/jpeg' });
      });
      await use(requests);
    },
    { auto: true },
  ],
});

/** The app bar at the top of every page's column (GLB-C17). */
export const appBar = (page: Page) => page.getByRole('navigation', { name: 'Main' });

/** Moves the page's `performance.now()` forward by `ms`, as if that long had passed. */
export const advanceClock = (page: Page, ms: number) =>
  page.evaluate(
    (n) =>
      (globalThis as unknown as { __e2eClock: { advance(ms: number): void } }).__e2eClock.advance(
        n,
      ),
    ms,
  );
