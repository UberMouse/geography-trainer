import { writeFile } from 'node:fs/promises';
import {
  DAILY_NEW_CAP,
  PLACEMENT_MAX_QUESTIONS,
  PLACEMENT_MIN_QUESTIONS,
} from '../src/engine/config';
import { newTodayText } from '../src/pages/homeView';
import { appBar, expect, test, type Page } from './test';
import {
  answer,
  current,
  importAtStart,
  next,
  question,
  startWithProgress,
  summary,
} from './sessionHelpers';
import { writeMasteredUnitedStates, writeUnitedStatesOnePassFromMastery } from './progressFiles';
import { DAY, WAIT } from './common';

// Sessions load the world's map data and draw globes: slow on a loaded machine.
test.describe.configure({ timeout: 240_000 });

const newToday = (page: Page) => page.getByTestId('today-new');
const learning = (page: Page) => page.getByTestId('today-learning');

async function numbers(page: Page) {
  await expect(newToday(page)).toBeVisible(WAIT);
  return {
    due: await page.getByTestId('today-due').innerText(),
    newToday: await newToday(page).innerText(),
    learning: await learning(page).innerText(),
    learned: await page.getByTestId('today-learned').innerText(),
  };
}

/** Answers `count` questions of a session, or up to the session summary, then waits for the saves. */
async function answerQuestions(page: Page, isMobile: boolean, count: number) {
  const ids = new Set<string>();
  await page.goto('/session');
  for (let i = 0; i < count && !(await summary(page).isVisible()); i++) {
    const q = await current(page);
    ids.add(q.itemId);
    await answer(page, isMobile, q);
    await next(page);
    await expect(question(page).or(summary(page))).toBeVisible(WAIT);
  }
  await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);
  return ids;
}

test(
  '[SCR-01, SCR-03] a fresh Home shows empty numbers and Start',
  { tag: '@smoke' },
  async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1, name: 'Geography Trainer' })).toBeVisible();
    await expect(newToday(page)).toHaveText(newTodayText(0, DAILY_NEW_CAP), WAIT);
    await expect(learning(page)).toHaveText('0');
    await expect(page.getByRole('link', { name: /^Start/ })).toHaveAttribute('href', '/session');
  },
);

test('[SCR-01, SCR-20, SCR-21] a session shows up in Home after a reload, and its progress exports and imports into a fresh browser', async ({
  page,
  browser,
  isMobile,
}) => {
  const ids = await answerQuestions(page, isMobile, 3);
  await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
  await expect(page).toHaveURL(/\/$/);
  await page.reload();
  const before = await numbers(page);
  expect(before.newToday).toBe(newTodayText(ids.size, DAILY_NEW_CAP));
  expect(Number(before.learning)).toBeGreaterThan(0);

  await page.getByRole('link', { name: 'Settings' }).click();
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export progress' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(
    /^geography-trainer-progress-\d{4}-\d{2}-\d{2}\.json$/,
  );
  const path = await download.path();

  // Playwright types a project's `use` with optional keys that may hold `undefined`; leave those out.
  const use = Object.fromEntries(
    Object.entries(test.info().project.use).filter(([, v]) => v !== undefined),
  );
  const context = await browser.newContext(use);
  try {
    const fresh = await context.newPage();
    await fresh.goto('/');
    expect((await numbers(fresh)).newToday).toBe(newTodayText(0, DAILY_NEW_CAP));
    await fresh.getByRole('link', { name: 'Settings' }).click();
    await fresh.getByLabel('Import progress').setInputFiles(path);
    await expect(fresh.getByText(/nothing started.*\d+ countries started/)).toBeVisible();
    await fresh.getByRole('button', { name: 'Replace' }).click();
    await expect(fresh.getByRole('status')).toHaveText('Progress imported.', WAIT);
    await expect(fresh.getByRole('status')).toBeFocused();
    await appBar(fresh).getByRole('link', { name: 'Geography Trainer' }).click();
    await expect(newToday(fresh)).toHaveText(before.newToday, WAIT);
    expect(await numbers(fresh)).toEqual(before);
  } finally {
    await context.close();
  }
});

test(
  '[SCR-21] a file that is not JSON shows an alert and changes nothing',
  { tag: '@nogl' },
  async ({ page }, testInfo) => {
    await page.goto('/');
    const before = await numbers(page);
    await page.getByRole('link', { name: 'Settings' }).click();
    const bad = testInfo.outputPath('bad.json');
    await writeFile(bad, 'this is not json');
    await page.getByLabel('Import progress').setInputFiles(bad);
    await expect(page.getByTestId('column').getByRole('alert')).toContainText('not valid JSON');
    await expect(page.getByRole('button', { name: 'Replace' })).toHaveCount(0);
    await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
    expect(await numbers(page)).toEqual(before);
  },
);

test(
  '[SCR-05, SCR-07, SCR-08, SCR-C03] a fresh Home offers the placement test, shows its legend and links on',
  { tag: '@nogl' },
  async ({ page }) => {
    await page.goto('/');
    const offer = page.getByRole('link', { name: 'Take the placement test' });
    await expect(offer).toHaveAttribute('href', '/placement', WAIT);
    await expect(
      page.getByText(`${PLACEMENT_MIN_QUESTIONS}–${PLACEMENT_MAX_QUESTIONS} questions`, {
        exact: false,
      }),
    ).toBeVisible();

    // Home's world has no locked countries: new, learning, mastered, and the complete colour.
    const legend = page.getByRole('list', { name: 'Legend' }).getByRole('listitem');
    await expect(legend).toHaveCount(4);
    await expect(legend.first()).toHaveText('New');
    await expect(legend.filter({ hasText: 'Locked' })).toHaveCount(0);

    // Home's own column has no second link to any of them.
    await expect(
      page.getByRole('main').getByRole('link', { name: /Play|Progress|Settings/ }),
    ).toHaveCount(0);
  },
);

test('[SCR-03, SCR-05, STO-C12] a test starts from a progress file in one page load; once its only question is answered, Home has nothing to study, also after a reload', async ({
  page,
  isMobile,
}, testInfo) => {
  const file = testInfo.outputPath('one-question.json');
  await writeUnitedStatesOnePassFromMastery(file);
  await startWithProgress(page, file);
  await expect(page.getByRole('link', { name: 'Start (1 to study)' })).toBeVisible(WAIT);
  // Items studied in a session: the placement offer is gone.
  await expect(page.getByRole('link', { name: 'Take the placement test' })).toHaveCount(0);

  await page.getByRole('link', { name: /^Start/ }).click();
  await answer(page, isMobile, await current(page));
  await next(page);
  await expect(summary(page)).toBeVisible(WAIT);
  await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);

  await page.goto('/');
  await expect(page.getByText('There is nothing to study right now.')).toBeVisible(WAIT);
  await expect(page.getByRole('link', { name: /^Start/ })).toHaveCount(0);

  // The reload does not import the file again: the answered question stays answered.
  await page.reload();
  await expect(page.getByText('There is nothing to study right now.')).toBeVisible(WAIT);
  await expect(page.getByRole('link', { name: /^Start/ })).toHaveCount(0);
});

test(
  '[STO-C12] a file that fails validation logs an error and the app starts with its progress',
  { tag: '@nogl' },
  async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await importAtStart(page, { format: 'not-a-progress-file' });
    await page.goto('/');
    await expect(page.getByTestId('today-new')).toBeVisible(WAIT);
    await expect(page.getByRole('link', { name: 'Take the placement test' })).toBeVisible();
    expect(errors.some((text) => text.includes('Importing the progress at start failed'))).toBe(
      true,
    );
  },
);

test(
  "[SCR-04] Home's numbers follow the clock when the tab gains focus",
  { tag: '@nogl' },
  async ({ page }, testInfo) => {
    // The United States mastered, its review due in 30 days.
    const file = testInfo.outputPath('mastered-us.json');
    await writeMasteredUnitedStates(file);
    await startWithProgress(page, file);
    const due = page.getByTestId('today-due');
    await expect(due).toHaveText('0');

    await page.clock.setFixedTime(Date.now() + 31 * DAY);
    // The e2e specs have no DOM types, so no `window`.
    await page.evaluate(() =>
      (globalThis as unknown as { dispatchEvent(e: Event): boolean }).dispatchEvent(
        new Event('focus'),
      ),
    );
    await expect(due).toHaveText('1', WAIT);
  },
);

test(
  "[SCR-04, SCR-C03] Home's numbers refresh within a minute",
  { tag: '@nogl' },
  async ({ page }, testInfo) => {
    const file = testInfo.outputPath('mastered-us.json');
    await writeMasteredUnitedStates(file);
    await page.clock.install();
    await startWithProgress(page, file);
    const due = page.getByTestId('today-due');
    await expect(due).toHaveText('0');

    // Paused, then a month on: the page's clock moves, but no timer has fired yet.
    const now = await page.evaluate(() => Date.now());
    await page.clock.pauseAt(now + 1_000);
    await page.clock.setSystemTime(now + 31 * DAY);
    await expect(due).toHaveText('0');
    await page.clock.runFor(60_000);
    await expect(due).toHaveText('1', WAIT);
  },
);

test(
  '[SCR-25, SCR-C11] a Home that fails to load offers Retry',
  { tag: '@nogl' },
  async ({ page }) => {
    let fail = true;
    await page.route('**/data/countries.topo.json', (route) =>
      fail ? route.fulfill({ status: 500, body: '' }) : route.continue(),
    );
    await page.goto('/');
    await expect(page.getByTestId('column').getByRole('alert')).toContainText('HTTP 500', WAIT);
    fail = false;
    await page.getByRole('button', { name: 'Retry' }).click();
    await expect(newToday(page)).toHaveText(newTodayText(0, DAILY_NEW_CAP), WAIT);
  },
);
