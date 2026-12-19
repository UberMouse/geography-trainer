import { readFileSync } from 'node:fs';
import { MC_FAST_MS } from '../src/engine/config';
import { HOLD_MS } from '../src/maps/globeOptions';
import { globeHooked, hook, type LngLat } from './globeHook';
import { pointer } from './press';
import { advanceClock, expect, type ConsoleMessage, type Page } from './test';
import { WAIT, ring } from './common';
import { ASKED } from './progressFiles';

// Shared by the Session and Home specs: answering questions the way a learner would.

export const question = (page: Page, testId = 'session-question') => page.getByTestId(testId);
export const summary = (page: Page) => page.getByRole('heading', { name: /^Session done:/ });

export async function tap(page: Page, isMobile: boolean, x: number, y: number) {
  if (isMobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

export interface Question {
  itemId: string;
  name: string;
  rung: number;
  /** The target's answer point (a place's point), from the dev build's `data-answer`. */
  answer: LngLat;
}

/** What the current question is, once it has rendered. */
export async function current(page: Page, testId = 'session-question'): Promise<Question> {
  const el = question(page, testId);
  await expect(el).toBeVisible(WAIT);
  const [lng, lat] = (await el.getAttribute('data-answer'))!.split(',').map(Number);
  return {
    itemId: (await el.getAttribute('data-item-id'))!,
    name: (await el.getAttribute('data-item-name'))!,
    rung: Number(await el.getAttribute('data-rung')),
    answer: [lng!, lat!],
  };
}

/** The zoom a tap is aimed at: about a km a pixel, so a tap lands inside a small target. */
export const AIM_ZOOM = 6;

/**
 * Taps `at` on the app's globe, aimed with the test hook: the camera first jumps there (stopping
 * any flight), so the point faces the viewer, then the tap lands where the hook projects it.
 */
export async function tapGlobe(page: Page, isMobile: boolean, at: LngLat) {
  await globeHooked(page);
  await hook.jumpTo(page, at, AIM_ZOOM);
  const { x, y } = await hook.project(page, at);
  await tap(page, isMobile, x, y);
}

/**
 * Presses and holds `at` on the app's globe, aimed as `tapGlobe` is, until the hold has filled and
 * answered (GLB-C20), then lets go. The ring is in the page from the press (hidden for the first HOLD_RING_DELAY_MS) and goes when
 * the hold fires, so the helper waits for both (on a loaded machine a timed wait can let go first). Only a
 * globe that takes holds can be held: a press that starts no ring fails here.
 */
export async function holdGlobe(page: Page, isMobile: boolean, at: LngLat) {
  await globeHooked(page);
  await hook.jumpTo(page, at, AIM_ZOOM);
  const { x, y } = await hook.project(page, at);
  const finger = await pointer(page, isMobile);
  await finger.down(x, y);
  const holdRing = ring(page);
  await expect(holdRing).toBeAttached();
  await expect(holdRing).toHaveCount(0, { timeout: HOLD_MS * 10 });
  await finger.up();
}

/** The point opposite `at` on the Earth: as far off as a tap can be. */
export const antipode = ([lng, lat]: LngLat): LngLat => [lng > 0 ? lng - 180 : lng + 180, -lat];

/**
 * Answers the current question correctly: the named option for the choice question (L1) or a hold
 * on the answer point (L2, L3). With `miss` it answers wrongly: another option (L1) or a hold at
 * the answer point's antipode. Then waits for the reveal. With `slow`, an L1 answer waits out
 * MC_FAST_MS first, so a right one is Good (a faster one is Easy).
 */
export async function answer(
  page: Page,
  isMobile: boolean,
  q: Question,
  { miss = false, slow = false } = {},
) {
  if (q.rung === 1) {
    // A learner thinking it over: the page's clock moves on, no real waiting.
    if (slow) await advanceClock(page, MC_FAST_MS + 250);
    const group = page.getByRole('group', { name: 'Options' });
    const name = miss
      ? (await group.getByRole('button').allInnerTexts())
          .map((n) => n.trim())
          .find((n) => n !== q.name)!
      : q.name;
    await group.getByRole('button', { name, exact: true }).click();
  } else {
    await holdGlobe(page, isMobile, miss ? antipode(q.answer) : q.answer);
  }
  await expect(page.getByRole('status')).toContainText(/Correct|Incorrect/);
}

export const next = (page: Page) => page.getByRole('button', { name: 'Next' }).click();

const IMPORTED_FLAG = 'e2e-progress-imported';

/**
 * Has the app import `parsed` (a progress file's contents) before it first renders (STO-C12), on
 * the test's first page load only: a reload keeps the progress made since.
 */
export async function importAtStart(page: Page, parsed: unknown) {
  await page.addInitScript(
    ([flag, file]) => {
      const g = globalThis as unknown as {
        sessionStorage: { getItem(k: string): string | null; setItem(k: string, v: string): void };
        __importProgress?: unknown;
      };
      if (g.sessionStorage.getItem(flag)) return;
      g.sessionStorage.setItem(flag, '1');
      g.__importProgress = file;
    },
    [IMPORTED_FLAG, parsed] as const,
  );
}

/**
 * Starts the test on `url` with the progress file at `path` stored, in one page load. On Home it
 * waits for the numbers; elsewhere the caller waits for what it came for.
 */
export async function startWithProgress(page: Page, path: string, url = '/') {
  await importAtStart(page, JSON.parse(readFileSync(path, 'utf8')));
  // src/main.tsx logs this and renders anyway when the import fails.
  let failed = false;
  const onConsole = (msg: ConsoleMessage) => {
    if (msg.type() === 'error' && msg.text().includes('Importing the progress at start failed'))
      failed = true;
  };
  page.on('console', onConsole);
  try {
    await page.goto(url);
    // The app renders only once the boot import settles.
    await expect(
      page.locator('#root > *').first(),
      `the app rendered after the boot import of ${path}`,
    ).toBeAttached(WAIT);
  } finally {
    page.off('console', onConsole);
  }
  if (failed) throw new Error(`The boot import of the progress file ${path} failed`);
  if (url === '/') await expect(page.getByTestId('today-new')).toBeVisible(WAIT);
}

/** The name question's text field, and the countries "did you mean" offers back. */
export const nameField = (page: Page) => page.getByRole('textbox', { name: 'Country name' });
export const didYouMean = (page: Page) =>
  page.getByRole('group', { name: 'Did you mean' }).getByRole('button');

/**
 * Saves (SES-C05) the run of a session that just ended at its summary, 4 of 4 right, with
 * nothing left to ask and the United States unlocked by it. The page must already be on the app's
 * origin, and the session not yet open: the Session page reads this once, as it mounts.
 */
export async function seedFinishedSessionRun(page: Page) {
  const run = {
    queue: [],
    answered: 4,
    graded: 4,
    correct: 4,
    asks: Object.fromEntries(
      ['united-states', ...ASKED.map(({ id }) => id)].map((id) => [`country:${id}`, 1]),
    ),
    itemTotal: ASKED.length + 1,
  };
  await saveSessionRun(page, {
    run,
    mastered: ['country:united-states'],
    testable: ['country:united-states'],
  });
}

/**
 * Saves (SES-C05) the run of a session of 21 questions with 20 answered (15 right) and
 * `country:argentina` the last one to ask (due at L1: `writeOneCountryDueAtL1`). The page must
 * already be on the app's origin, and the session not yet open. `asks` is left empty: the
 * app adds a key only when an item is answered, and the queued country is not yet.
 */
export async function seedRunAtLastQuestion(page: Page) {
  const run = {
    queue: [{ itemId: 'country:argentina', rung: 1 }],
    answered: 20,
    graded: 20,
    correct: 15,
    asks: {},
    itemTotal: 21,
  };
  await saveSessionRun(page, { run, mastered: [], testable: [] });
}

/** Stores `saved` as the tab's kept session for today. The local day is worked out in the page, as the app does. */
async function saveSessionRun(page: Page, saved: object) {
  await page.evaluate((value) => {
    const now = new Date();
    const dayKey = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 10);
    sessionStorage.setItem('geography-trainer:session-run', JSON.stringify({ dayKey, ...value }));
  }, saved);
}

/** Every row of the progress and answers stores of the app's database. */
export async function stored(page: Page) {
  return page.evaluate(async () => {
    const g = globalThis as unknown as {
      indexedDB: {
        databases(): Promise<{ name: string }[]>;
        open(name: string): {
          result: {
            transaction(stores: string[]): {
              objectStore(name: string): { getAll(): { result: unknown; onsuccess: () => void } };
            };
            close(): void;
          };
          onsuccess: () => void;
        };
      };
    };
    const name = (await g.indexedDB.databases())[0]!.name;
    const open = g.indexedDB.open(name);
    const db = await new Promise<typeof open.result>((done) => {
      open.onsuccess = () => done(open.result);
    });
    const all = async (store: string) => {
      const request = db.transaction([store]).objectStore(store).getAll();
      await new Promise<void>((done) => {
        request.onsuccess = () => done();
      });
      return request.result;
    };
    const rows = { progress: await all('progress'), answers: await all('answers') };
    db.close();
    return JSON.stringify(rows);
  });
}
