import type { Page } from './test';

// Pressing on the page by touch or mouse, under the test's control (held presses, drags, pinches).

/** Touch through CDP, so two fingers can move at once (Playwright's touchscreen only taps). */
export async function touchSession(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  return (type: 'touchStart' | 'touchMove' | 'touchEnd', points: [number, number][]) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([x, y], id) => ({ x, y, id })),
    });
}

/** One finger (phone) or the mouse's main button (desktop), pressed and moved under the test's control. */
export async function pointer(page: Page, isMobile: boolean) {
  const touch = isMobile ? await touchSession(page) : null;
  return {
    down: async (x: number, y: number) => {
      if (touch) await touch('touchStart', [[x, y]]);
      else {
        await page.mouse.move(x, y);
        await page.mouse.down();
      }
    },
    moveTo: async (x: number, y: number, steps = 4) => {
      if (touch) await touch('touchMove', [[x, y]]);
      else await page.mouse.move(x, y, { steps });
    },
    up: async () => {
      if (touch) await touch('touchEnd', []);
      else await page.mouse.up();
    },
  };
}

/** Longer than HOLD_MS, so a hold that was going to fire has. */
export const PAST_HOLD_MS = 900;

