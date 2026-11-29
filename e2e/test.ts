import { fileURLToPath } from 'node:url';
import { test as base, type Page } from '@playwright/test';

export { expect, type ConsoleMessage, type Locator, type Page } from '@playwright/test';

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

/**
 * Moves the page's `performance.now()` forward by `ms`, as if that long had passed. Every reader
 * moves with it: a MapLibre flight or fade in progress jumps to its end, and React's scheduler
 * sees the time pass.
 */
export const advanceClock = (page: Page, ms: number) =>
  page.evaluate(async (n) => {
    // A question's start time is stamped in a passive effect: let it run before advancing, or
    // the start time would already include the advance.
    const g = globalThis as unknown as {
      requestAnimationFrame(cb: () => void): void;
      __e2eClock: { advance(ms: number): void };
    };
    await new Promise<void>((done) => g.requestAnimationFrame(() => g.requestAnimationFrame(done)));
    await new Promise((done) => setTimeout(done, 0));
    g.__e2eClock.advance(n);
  }, ms);
