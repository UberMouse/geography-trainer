import { GATE_WAVE1_MASTERED_COUNTRIES } from '../src/engine/config';
import { hook, viewport } from './globeHook';
import { PAST_HOLD_MS, pointer } from './press';
import {
  answer,
  current,
  startWithProgress,
  next,
  question,
  seedSummarySavedRun,
  summary,
  WAIT,
  writeMasteredUnitedStatesWithFewDue,
  writeOneCountryDueAtL1,
  writeOneCountryDueAtL3,
  writeOneDueAtEachRung,
  writeTenDueAtL1,
  writeBayernOnePassFromMastery,
  writeGermanyThenGateOpener,
  writeUnitedStatesOnePassFromMastery,
} from './sessionHelpers';
import { appBar, disableWebgl, expect, test, type Page } from './test';

// A session loads the world's map data and draws on the globe: slow on a loaded machine.
test.describe.configure({ timeout: 240_000 });

const MODE = { 1: 'highlight', 3: 'bare' } as const;
const mode = (page: Page) => page.locator('[data-mode]');
const options = (page: Page) => page.getByRole('group', { name: 'Options' }).getByRole('button');

test('[SES-10] from Home, each question shows its rung on the globe, with the reveal’s km and score', async ({
  page,
  isMobile,
}, testInfo) => {
  const file = testInfo.outputPath('one-due-at-each-rung.json');
  await writeOneDueAtEachRung(file);
  await startWithProgress(page, file);
  await page.getByRole('link', { name: /^Start/ }).click();
  const seen: number[] = [];
  // The three due items lead, most overdue first (L1, L2, L3), and nothing else is new today.
  for (let i = 0; i < 3; i++) {
    const q = await current(page);
    if (q.rung === 1 || q.rung === 3) await expect(mode(page)).toHaveAttribute('data-mode', MODE[q.rung]);
    else await expect(mode(page)).toHaveAttribute('data-mode', /^(countryBorders|regionBorders)$/);
    // The target is not named on the globe before the answer.
    expect((await hook.markers(page)).filter((m) => m.kind === 'name')).toEqual([]);
    await answer(page, isMobile, q, { slow: true });
    await expect(page.getByRole('status')).toHaveText(/^Correct/);
    if (q.rung > 1) {
      // A tap at the answer point is inside the target's polygon (or on the place).
      await expect(page.getByTestId('reveal-km')).toHaveText(/^(inside the border|\d[\d.,]* km (away|outside the border))$/);
      await expect(page.getByTestId('reveal-score')).toHaveText(/^\d+$/);
      if (q.itemId.startsWith('country:')) {
        await expect(page.getByTestId('reveal-km')).toHaveText('inside the border');
        await expect(page.getByTestId('reveal-score')).toHaveText('100');
      }
    }
    await expect
      .poll(() => hook.markers(page))
      .toContainEqual(expect.objectContaining({ kind: 'name', text: q.name }));
    await expect(page.getByRole('button', { name: 'Next' })).toBeFocused();
    seen.push(q.rung);
    await next(page);
    await expect(question(page).or(summary(page))).toBeVisible(WAIT);
    // The next question starts without the last one's name.
    await expect.poll(async () => (await hook.markers(page)).length).toBe(0);
  }
  expect(seen).toEqual([1, 2, 3]);
});

test('[SES-11] a missed L1 review is not asked again: Next ends the round, with everything done for today', async ({
  page,
}, testInfo) => {
  const file = testInfo.outputPath('one-country-due-at-l1.json');
  await writeOneCountryDueAtL1(file);
  await startWithProgress(page, file);
  await page.getByRole('link', { name: /^Start/ }).click();
  const q = await current(page);
  expect(q).toMatchObject({ itemId: 'country:argentina', rung: 1 });
  const names = await options(page).allInnerTexts();
  const wrong = names.find((name) => name.trim() !== q.name)!;
  await page.getByRole('group', { name: 'Options' }).getByRole('button', { name: wrong, exact: true }).click();
  await expect(page.getByRole('status')).toHaveText(/^Incorrect/);
  await next(page);
  await expect(summary(page)).toHaveText('Round done: 0 of 1 right', WAIT);
  await expect(page.getByText('That is everything for today.')).toBeVisible();
  await expect(question(page)).toHaveCount(0);
});

test('[SES-13, SES-22, SES-25] a round ends in a summary, and progress survives a reload', async ({
  page,
  isMobile,
}, testInfo) => {
  // 25 questions: the round ends at 20 with questions left.
  const file = testInfo.outputPath('ten-due-at-l1.json');
  await writeTenDueAtL1(file);
  await startWithProgress(page, file);
  await page.getByRole('link', { name: /^Start/ }).click();
  const asked = new Set<string>();
  for (let i = 0; i < 25 && !(await summary(page).isVisible()); i++) {
    const q = await current(page);
    asked.add(q.itemId);
    // Every third answer is wrong (6 of the 20), so the round has wrong answers too.
    await answer(page, isMobile, q, { miss: i % 3 === 2 });
    await next(page);
    await expect(question(page).or(summary(page))).toBeVisible(WAIT);
  }
  await expect(summary(page)).toHaveText('Round done: 14 of 20 right');
  // Every answer is written to IndexedDB before the reload.
  await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);
  await expect(page.getByRole('button', { name: 'Keep going' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to Home' })).toBeVisible();

  // The tab resumes its run: the same summary, then the rest of the queue, with nothing from
  // round one asked again (SES-11).
  await page.reload();
  await expect(summary(page)).toHaveText('Round done: 14 of 20 right', WAIT);
  await page.getByRole('button', { name: 'Keep going' }).click();
  expect(asked.size).toBe(20);
  expect(asked.has((await current(page)).itemId)).toBe(false);
});

test('[SES-25] a reload mid-round carries on at the next question, with the round counted as before', async ({
  page,
  isMobile,
}) => {
  await page.goto('/session');
  for (let i = 0; i < 3; i++) {
    await answer(page, isMobile, await current(page), { miss: i === 1 });
    await next(page);
  }
  const header = page.getByText(/^Question \d+ · \d+ of \d+ done$/);
  await expect(header).toHaveText(/^Question 4 · /, WAIT);
  const before = await current(page);
  const counted = await header.innerText();
  await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);

  await page.reload();
  await expect(header).toHaveText(counted, WAIT);
  expect(await current(page)).toEqual(before);
});

test('[SES-25, SES-C05] a reload on a summary with questions left keeps its unlock line, and Keep going starts the next round afresh', async ({
  page,
  isMobile,
}, testInfo) => {
  const file = testInfo.outputPath('us-mastered-with-few-due.json');
  await writeMasteredUnitedStatesWithFewDue(file);
  await startWithProgress(page, file);
  // Round one ended at its summary with three questions left: seeded, not played through.
  await seedSummarySavedRun(page);
  await page.goto('/session');

  const unlock = page.getByText("Unlocked: United States's regions");
  const testOut = page.getByRole('link', { name: 'Test out' });
  const keepGoing = page.getByRole('button', { name: 'Keep going' });
  // Answers every question correctly until a summary shows, then waits for the answers to be saved.
  const answerToSummary = async () => {
    for (let i = 0; i < 60 && !(await summary(page).isVisible()); i++) {
      await answer(page, isMobile, await current(page));
      await next(page);
      await expect(question(page).or(summary(page))).toBeVisible(WAIT);
    }
    await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);
  };

  await expect(summary(page)).toHaveText('Round done: 20 of 20 right', WAIT);
  await expect(unlock).toBeVisible();
  await expect(testOut).toBeVisible();
  await expect(keepGoing).toBeVisible();

  await page.reload();
  await expect(summary(page)).toHaveText('Round done: 20 of 20 right', WAIT);
  await expect(unlock).toBeVisible();
  await expect(testOut).toBeVisible();

  // The next round lists only what it mastered: a reload in it resumes it, and its summary has no line.
  await keepGoing.click();
  await current(page);
  await page.reload();
  await answerToSummary();
  await expect(page.getByText('That is everything for today.')).toBeVisible();
  await expect(unlock).toHaveCount(0);
});

test('[SES-10] a missed tap is incorrect, with its km and a low score', async ({ page, isMobile }, testInfo) => {
  const file = testInfo.outputPath('one-country-due-at-l3.json');
  await writeOneCountryDueAtL3(file);
  await startWithProgress(page, file);
  await page.getByRole('link', { name: /^Start/ }).click();
  const q = await current(page);
  expect(q).toMatchObject({ itemId: 'country:argentina', rung: 3 });
  await answer(page, isMobile, q, { miss: true });
  await expect(page.getByRole('status')).toHaveText(/^Incorrect · it is /);
  expect(Number((await page.getByTestId('reveal-km').innerText()).replace(/[^\d.]/g, ''))).toBeGreaterThan(
    10_000,
  );
  await expect(page.getByTestId('reveal-score')).toHaveText(/^\d$/);
});

test('[EXR-17, EXR-C07] Space on the last answer moves into the summary, and the key-up presses nothing there', async ({
  page,
  isMobile,
}, testInfo) => {
  const file = testInfo.outputPath('us-one-pass-from-mastery.json');
  await writeUnitedStatesOnePassFromMastery(file);
  await startWithProgress(page, file);
  await page.getByRole('link', { name: /^Start/ }).click();
  await answer(page, isMobile, await current(page));
  // Focus off Next, as a click elsewhere leaves it (on Next itself Space is the button's own).
  await page.getByText(/^Tap /).click();
  await page.keyboard.down('Space');
  await expect(summary(page)).toBeVisible(WAIT);
  // A regression guard, not a guard of ours: a browser button acts on Space's keyup only after
  // its own keydown, so the Space that moved on cannot press a button that gains focus after it.
  // (This round ends the day, so the summary has no Keep going: a real button of our own stands in.
  // The script is a string: the e2e project has no DOM types.)
  await page.evaluate(`(() => {
    const button = document.createElement('button');
    button.textContent = 'Stand-in';
    button.id = 'stand-in';
    button.dataset.clicks = '0';
    button.addEventListener('click', () => { button.dataset.clicks = String(Number(button.dataset.clicks) + 1); });
    document.body.append(button);
  })()`);
  const standIn = page.locator('#stand-in');
  await standIn.focus();
  await page.keyboard.up('Space');
  await page.waitForTimeout(300);
  await expect(standIn).toHaveAttribute('data-clicks', '0');
  await expect(summary(page)).toBeVisible();
  await expect(page).toHaveURL(/\/session$/);
});

test('[SES-24, SES-18] test-out opens from the link on a round summary', async ({ page, isMobile }, testInfo) => {
  const file = testInfo.outputPath('us-one-pass-from-mastery.json');
  await writeUnitedStatesOnePassFromMastery(file);
  await startWithProgress(page, file);

  await page.getByRole('link', { name: /^Start/ }).click();
  const q = await current(page);
  expect(q).toMatchObject({ itemId: 'country:united-states', rung: 3 });
  await answer(page, isMobile, q);
  await next(page);
  await expect(summary(page)).toHaveText('Round done: 1 of 1 right', WAIT);
  await expect(summary(page)).toBeFocused();
  await page.getByRole('link', { name: 'Test out' }).click();
  await expect(page).toHaveURL(/\/placement\/united-states$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    "Test out of United States's regions",
    WAIT,
  );
  const first = await current(page, 'placement-question');
  expect(first.rung).toBe(3);
  await expect(mode(page)).toHaveAttribute('data-mode', 'regionBorders');
});

test('[SES-23, SES-C05, SES-C07] a country mastered behind a shut gate gets its Test out link once a later answer opens the gate', async ({
  page,
  isMobile,
}, testInfo) => {
  const file = testInfo.outputPath('germany-then-gate-opener.json');
  const { secondId } = await writeGermanyThenGateOpener(file);
  await startWithProgress(page, file);

  await page.getByRole('link', { name: /^Start/ }).click();
  const first = await current(page);
  expect(first).toMatchObject({ itemId: 'country:germany', rung: 3 });
  await answer(page, isMobile, first);
  await next(page);
  const second = await current(page);
  expect(second).toMatchObject({ itemId: secondId, rung: 3 });
  await answer(page, isMobile, second);
  await next(page);

  await expect(summary(page)).toHaveText('Round done: 2 of 2 right', WAIT);
  // Germany was mastered one country short of its gate; the second answer opened it.
  const unlocked = page.getByText(/^Unlocked: Germany's regions/);
  await expect(unlocked).toBeVisible();
  await expect(unlocked.getByRole('link', { name: 'Test out' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Test out' })).toHaveCount(1);
  await expect(
    page.getByText(
      `You've mastered ${GATE_WAVE1_MASTERED_COUNTRIES} countries: regions and places are open for 1 of them`,
    ),
  ).toBeVisible();
});

test('[SES-19] at phone width, all 4 options of an L1 question show without scrolling', { tag: '@mobile' }, async ({
  page,
  isMobile,
}) => {
  test.skip(!isMobile, 'phone width only');
  await page.goto('/session');
  const q = await current(page);
  expect(q.rung).toBe(1);
  await expect(options(page)).toHaveCount(4);
  const vp = await viewport(page);
  expect(vp.scrollWidth).toBeLessThanOrEqual(vp.width);
  const column = page.getByTestId('column');
  expect(await column.evaluate((el) => el.scrollTop)).toBe(0);
  const columnBox = (await column.boundingBox())!;
  const barBox = (await appBar(page).boundingBox())!;
  for (const option of await options(page).all()) {
    const box = (await option.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(barBox.y + barBox.height);
    expect(box.y + box.height).toBeLessThanOrEqual(Math.min(vp.height, columnBox.y + columnBox.height));
    expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
  }
});

test('[SES-20] without WebGL an L1 question can still be answered', async ({ page }) => {
  await disableWebgl(page);
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.goto('/session');
  await expect(page.getByTestId('globe-slot').getByRole('alert')).toBeVisible(WAIT);
  const q = await current(page);
  expect(q.rung).toBe(1);
  await page
    .getByRole('group', { name: 'Options' })
    .getByRole('button', { name: q.name, exact: true })
    .click();
  await expect(page.getByRole('status')).toHaveText(/^Correct/);
  await next(page);
  await expect(question(page)).toBeVisible();
  expect(errors).toEqual([]);
});

const counter = (page: Page) => page.getByText(/^Question \d+ · \d+ of \d+ done$/);

test('[SES-18] Next moves focus to the new question', { tag: '@smoke' }, async ({ page, isMobile }) => {
  await page.goto('/');
  await page.getByRole('link', { name: /^Start/ }).click();
  await answer(page, isMobile, await current(page));
  await next(page);
  await expect(question(page)).toBeFocused();
  await expect(counter(page)).toHaveText(/^Question 2 · /, WAIT);
});

const left = (page: Page) => page.getByRole('link', { name: /^Continue \(\d+ left\)$/ });

for (const how of ['its Back to Home link', 'the app bar']) {
  test(`[SES-27, SES-28, SCR-03, SCR-C06, GLB-36] leaving after 3 answers by ${how} keeps the round, and Home's Continue carries on`, async ({
    page,
    isMobile,
  }) => {
    await page.goto('/session');
    for (let i = 0; i < 3; i++) {
      await answer(page, isMobile, await current(page));
      await next(page);
    }
    await expect(counter(page)).toHaveText(/^Question 4 · /, WAIT);
    const header = (await counter(page).textContent())!;
    const before = await current(page);
    await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);

    if (how === 'the app bar') {
      await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
    } else {
      await page.getByRole('link', { name: 'Back to Home' }).click();
    }
    await expect(left(page)).toBeVisible(WAIT);
    await expect(page.getByRole('link', { name: /^Start/ })).toHaveCount(0);
    // No ring, hint or reveal is left on the globe, whichever link left the session.
    await expect.poll(() => hook.markers(page)).toEqual([]);
    expect((await hook.layerIds(page)).filter((id) => id.startsWith('gt-reveal'))).toEqual([]);
    const total = Number(header.match(/of (\d+) done/)![1]);
    const done = Number(header.match(/· (\d+) of/)![1]);
    await expect(left(page)).toHaveText(`Continue (${total - done} left)`);

    await left(page).click();
    await expect(counter(page)).toHaveText(header, WAIT);
    expect(await current(page)).toEqual(before);
  });
}

test('[SES-28, SES-27, SES-C05] quitting a new session before answering keeps it: Home offers Continue, at question 1', { tag: '@nogl' }, async ({
  page,
}) => {
  await page.goto('/session');
  await expect(counter(page)).toHaveText(/^Question 1 · /, WAIT);
  const header = (await counter(page).textContent())!;
  const before = await current(page);
  await page.getByRole('link', { name: 'Back to Home' }).click();
  await expect(left(page)).toBeVisible(WAIT);
  await expect(page.getByRole('link', { name: /^Start/ })).toHaveCount(0);

  await left(page).click();
  await expect(counter(page)).toHaveText(header, WAIT);
  expect(await current(page)).toEqual(before);
});

test('[STO-14, SES-27] resetting progress drops the kept round, so Home offers Start again', async ({
  page,
  isMobile,
}) => {
  await page.goto('/session');
  await answer(page, isMobile, await current(page));
  await next(page);
  await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);
  await page.getByRole('link', { name: 'Back to Home' }).click();
  await expect(left(page)).toBeVisible(WAIT);

  await appBar(page).getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Reset all progress' }).click();
  const dialog = page.getByRole('dialog', { name: 'Reset all progress' });
  await dialog.getByLabel('Type reset to confirm').fill('reset');
  await dialog.getByRole('button', { name: 'Reset all progress' }).click();
  await expect(page.getByRole('status')).toHaveText('All progress was reset.', WAIT);

  await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
  await expect(page.getByRole('link', { name: /^Start/ })).toBeVisible(WAIT);
  await expect(left(page)).toHaveCount(0);
});

test('[SES-28] leaving on a reveal leaves no ring or reveal on the globe, and a hold on Home answers nothing', async ({
  page,
  isMobile,
}) => {
  await page.goto('/session');
  const q = await current(page);
  await answer(page, isMobile, q);
  await expect.poll(() => hook.markers(page)).not.toEqual([]);
  await page.getByRole('link', { name: 'Back to Home' }).click();
  await expect(left(page)).toBeVisible(WAIT);
  await expect.poll(() => hook.markers(page)).toEqual([]);
  expect((await hook.layerIds(page)).filter((id) => id.startsWith('gt-reveal'))).toEqual([]);
  const { x, y } = await hook.project(page, q.answer);
  const finger = await pointer(page, isMobile);
  await finger.down(x, y);
  // No signal marks that the hold did nothing, so elapsed time is what this checks.
  await page.waitForTimeout(PAST_HOLD_MS);
  await expect(page.getByTestId('hold-ring')).toHaveCount(0);
  await finger.up();
  expect(await hook.markers(page)).toEqual([]);
});

test('[SES-27, SES-28] leaving on a reveal carries on at the next question', async ({ page, isMobile }) => {
  await page.goto('/session');
  const first = await current(page);
  await answer(page, isMobile, first);
  await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);
  await page.getByRole('link', { name: 'Back to Home' }).click();
  await left(page).click();
  await expect(counter(page)).toHaveText(/^Question 2 · /, WAIT);
  expect((await current(page)).itemId).not.toBe(first.itemId);
});

test('[SES-27, SCR-03] leaving on a summary keeps it, with its unlock line and Test out link', { tag: '@nogl' }, async ({
  page,
}, testInfo) => {
  const file = testInfo.outputPath('us-mastered-with-few-due.json');
  await writeMasteredUnitedStatesWithFewDue(file);
  await startWithProgress(page, file);
  await seedSummarySavedRun(page);
  await page.goto('/session');
  await expect(summary(page)).toHaveText('Round done: 20 of 20 right', WAIT);
  await page.getByRole('link', { name: 'Back to Home' }).click();
  await left(page).click();
  await expect(summary(page)).toHaveText('Round done: 20 of 20 right', WAIT);
  await expect(page.getByText("Unlocked: United States's regions")).toBeVisible();
  await expect(page.getByRole('link', { name: 'Test out' })).toBeVisible();
});

test('[SES-27, SCR-03] a kept round from another day is not offered: Home shows Start, and a fresh session starts', async ({
  page,
  isMobile,
}) => {
  await page.goto('/session');
  await answer(page, isMobile, await current(page));
  await next(page);
  await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);
  await page.getByRole('link', { name: 'Back to Home' }).click();
  await expect(left(page)).toBeVisible(WAIT);
  await page.evaluate(() => {
    const key = 'geography-trainer:session-run';
    const saved = JSON.parse(sessionStorage.getItem(key)!);
    sessionStorage.setItem(key, JSON.stringify({ ...saved, dayKey: '2000-01-01' }));
  });
  await page.reload();
  await expect(page.getByRole('link', { name: /^Start/ })).toBeVisible(WAIT);
  await expect(left(page)).toHaveCount(0);
  await page.getByRole('link', { name: /^Start/ }).click();
  await expect(counter(page)).toHaveText(/^Question 1 · 0 of /, WAIT);
});

test('[SES-25] a reload after answering, before Next, carries on at the next question', async ({
  page,
  isMobile,
}) => {
  await page.goto('/session');
  const first = await current(page);
  await answer(page, isMobile, first);
  await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);

  await page.reload();
  await expect(counter(page)).toHaveText(/^Question 2 · /, WAIT);
  expect((await current(page)).itemId).not.toBe(first.itemId);
});

test('[SES-21, SES-22, SES-23] the last round waits for the next session, then nothing is left to study', async ({
  page,
  isMobile,
}, testInfo) => {
  const file = testInfo.outputPath('us-one-pass-from-mastery.json');
  await writeUnitedStatesOnePassFromMastery(file);
  await startWithProgress(page, file);

  await page.getByRole('link', { name: /^Start/ }).click();
  await answer(page, isMobile, await current(page));
  await next(page);
  await expect(summary(page)).toHaveText('Round done: 1 of 1 right', WAIT);
  // The round mastered the United States, which unlocks its regions for a later session.
  await expect(page.getByText(/^Unlocked: United States's regions/)).toBeVisible();
  await expect(page.getByText(/next session/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keep going' })).toHaveCount(0);
  await expect(page.getByText(/everything for today/)).toBeVisible();
  await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);

  // Today's new items are used up by the imported countries, and nothing else is due.
  // The finished round is kept (SES-27) and would show its summary again, so drop it first.
  await page.getByRole('link', { name: 'Back to Home' }).click();
  await page.evaluate(() => sessionStorage.removeItem('geography-trainer:session-run'));
  await page.goto('/session');
  await expect(page.getByText(/nothing to study right now/)).toBeVisible(WAIT);
  await expect(page.getByRole('link', { name: 'Back to Home' })).toBeVisible();
  await expect(question(page)).toHaveCount(0);
});

test("[SCR-03, SCR-C06] Start after the day's last summary builds a fresh session, not the old summary", async ({
  page,
  isMobile,
}, testInfo) => {
  const file = testInfo.outputPath('us-one-pass-from-mastery.json');
  await writeUnitedStatesOnePassFromMastery(file);
  await startWithProgress(page, file);
  await page.getByRole('link', { name: /^Start/ }).click();
  await answer(page, isMobile, await current(page));
  await next(page);
  await expect(page.getByText(/everything for today/)).toBeVisible(WAIT);
  await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);

  // Raise the daily limit: the United States' regions are now studyable, but the kept run (an empty
  // queue, no review due) still looks resumable to the session page.
  await appBar(page).getByRole('link', { name: 'Settings' }).click();
  await page.getByLabel('New items per day').fill('30');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toHaveText(/saved/i, WAIT);
  await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
  await page.getByRole('link', { name: /^Start/ }).click();
  await expect(question(page)).toBeVisible(WAIT);
  await expect(summary(page)).toHaveCount(0);
});

test('[SES-27, SES-C05] a summary reopened after its test-out was finished shows the unlock line without the Test out link', async ({
  page,
  isMobile,
}, testInfo) => {
  const file = testInfo.outputPath('us-mastered-with-few-due.json');
  await writeMasteredUnitedStatesWithFewDue(file);
  await startWithProgress(page, file);
  await seedSummarySavedRun(page);
  await page.goto('/session');
  await expect(summary(page)).toHaveText('Round done: 20 of 20 right', WAIT);
  await page.getByRole('link', { name: 'Test out' }).click();
  await answer(page, isMobile, await current(page, 'placement-question'));
  await page.getByRole('button', { name: 'Finish now' }).click();
  await expect(page.getByRole('heading', { name: 'Placement done' })).toBeVisible(WAIT);

  await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
  await left(page).click();
  await expect(summary(page)).toHaveText('Round done: 20 of 20 right', WAIT);
  await expect(page.getByText("Unlocked: United States's regions")).toBeVisible();
  await expect(page.getByRole('link', { name: 'Test out' })).toHaveCount(0);
});

test('[SES-21] a session whose data fails to load offers Retry, which starts it', { tag: '@nogl' }, async ({ page }) => {
  const route = '**/data/places.json';
  await page.route(route, (r) => r.fulfill({ status: 500, body: '' }));
  await page.goto('/session');
  const alert = page.getByRole('alert').filter({ hasText: /Could not load/ });
  await expect(alert).toBeVisible(WAIT);
  await page.unroute(route);
  await alert.getByRole('button', { name: 'Retry' }).click();
  await expect(question(page)).toBeVisible(WAIT);
});

test('[SES-25, SES-C05] a reload on the last summary of the day keeps its unlock line and Test out link, reload after reload', async ({
  page,
  isMobile,
}, testInfo) => {
  const file = testInfo.outputPath('us-one-pass-from-mastery.json');
  await writeUnitedStatesOnePassFromMastery(file);
  await startWithProgress(page, file);

  await page.getByRole('link', { name: /^Start/ }).click();
  await answer(page, isMobile, await current(page));
  await next(page);
  const unlocked = page.getByText(/^Unlocked: United States's regions/);
  await expect(summary(page)).toHaveText('Round done: 1 of 1 right', WAIT);
  await expect(unlocked).toBeVisible();
  await expect(page.getByRole('link', { name: 'Test out' })).toBeVisible();
  await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);

  await page.reload();
  await expect(summary(page)).toHaveText('Round done: 1 of 1 right', WAIT);
  await expect(unlocked).toBeVisible();
  await expect(page.getByRole('link', { name: 'Test out' })).toBeVisible();
  await expect(page.getByText(/everything for today/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keep going' })).toHaveCount(0);
  await expect(page.getByText(/nothing to study right now/)).toHaveCount(0);

  // The write on mount keeps the run through StrictMode's remount, so it survives a second reload.
  await page.reload();
  await expect(summary(page)).toHaveText('Round done: 1 of 1 right', WAIT);
  await expect(unlocked).toBeVisible();
  await expect(page.getByRole('link', { name: 'Test out' })).toBeVisible();
  await expect(page.getByText(/everything for today/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Keep going' })).toHaveCount(0);
});

test('[SES-25, SES-C05, SES-C07] a reload mid-round keeps what the round has mastered, a region naming its country', async ({
  page,
  isMobile,
}, testInfo) => {
  const file = testInfo.outputPath('bayern-one-pass-from-mastery.json');
  await writeBayernOnePassFromMastery(file);
  await startWithProgress(page, file);

  await page.getByRole('link', { name: /^Start/ }).click();
  const first = await current(page);
  expect(first.itemId).toBe('region:germany.bayern');
  await answer(page, isMobile, first);
  await next(page);
  const second = await current(page);
  expect(second.itemId).toBe('country:argentina');
  await expect(page.locator('[data-unsaved]')).toHaveAttribute('data-unsaved', '0', WAIT);

  await page.reload();
  expect(await current(page)).toEqual(second);
  await answer(page, isMobile, second);
  await next(page);
  await expect(summary(page)).toHaveText('Round done: 2 of 2 right', WAIT);
  await expect(page.getByText("Unlocked: Bayern's places (Germany)")).toBeVisible();
});
