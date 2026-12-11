import { globeHooked, hook } from './globeHook';
import { holdGlobe, antipode, current, next, startWithProgress, WAIT, writeMasteredUnitedStates } from './sessionHelpers';
import { appBar, expect, test, type Page } from './test';

// The Play page and Five Taps (GAM-01, GAM-03 to GAM-07). `?seed=` fixes the first game in dev builds.

// Each test loads the world's data and draws on the globe: slow on a loaded machine.
test.describe.configure({ timeout: 120_000 });

const GAME = '/play/five-taps?seed=7';
const question = (page: Page) => page.getByTestId('game-question');
const header = (page: Page, round: number) => page.getByText(new RegExp(`^Round ${round} of 5 · (easy|medium|hard) · ×\\d$`));

/** Starts a game and waits for its first question. */
async function openGame(page: Page, url = GAME) {
  await page.goto(url);
  await expect(question(page)).toBeVisible(WAIT);
  await globeHooked(page);
}

/** Holds on the round's answer point (or its antipode), and returns the round's points from its reveal. */
async function playRound(page: Page, isMobile: boolean, { miss = false } = {}): Promise<number> {
  const q = await current(page, 'game-question');
  await holdGlobe(page, isMobile, miss ? antipode(q.answer) : q.answer);
  const text = await page.getByTestId('game-points').innerText();
  return Number(/= (\d+) points/.exec(text)![1]);
}

/** The camera is at the whole world at the opening view. */
async function expectWorldView(page: Page) {
  await expect
    .poll(async () => {
      const [lng, lat] = await hook.center(page);
      const fit = (await hook.minZoom(page)) + Math.log2(Math.cos((lat * Math.PI) / 180));
      return Math.abs(lng) < 0.01 && Math.abs(lat - 20) < 0.01 && Math.abs((await hook.zoom(page)) - fit) < 0.02;
    })
    .toBe(true);
}

test('[GAM-01] Play lists Five Taps with a line on how it plays, and its button starts the game', async ({ page }) => {
  await page.goto('/play');
  await expect(page.getByRole('heading', { level: 1, name: 'Play' })).toBeVisible();
  await expect(page.getByRole('heading', { level: 2 })).toHaveText(['Five Taps']);
  await expect(page.getByText(/press and hold/)).toBeVisible();
  await page.getByRole('link', { name: 'Start Five Taps' }).click();
  await expect(page).toHaveURL(/\/play\/five-taps$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Five Taps' })).toBeVisible();
  await expect(question(page)).toBeVisible(WAIT);
  await expect(header(page, 1)).toHaveText('Round 1 of 5 · easy · ×1');
});

test('[GAM-03, GAM-04, GAM-C04, EXR-C05, EXR-C07] a round starts from the whole world, a hold answers, and the reveal shows points and no verdict', async ({
  page,
  isMobile,
}) => {
  await openGame(page);
  await expectWorldView(page);
  await expect(page.getByText('Points so far: 0')).toBeVisible();
  const first = await current(page, 'game-question');
  await expect(question(page)).toContainText(first.name);
  // Bare globe: no highlight and no name or hint before the answer.
  await expect.poll(() => hook.markers(page)).toEqual([]);

  const points = await playRound(page, isMobile);
  const status = page.getByRole('status');
  await expect(page.getByTestId('reveal-km')).toBeVisible();
  await expect(page.getByTestId('reveal-score')).toBeVisible();
  await expect(question(page)).not.toContainText(/Correct|Incorrect/);
  await expect(status).toHaveText('');
  await expect(page.getByTestId('game-points')).toHaveText(`${points} × 1 = ${points} points`);
  await expect(page.getByTestId('game-total')).toHaveText(String(points));

  await next(page);
  await expect(header(page, 2)).toBeVisible();
  await expect(page.getByText(`Points so far: ${points}`)).toBeVisible();
  // The camera left the reveal for the whole world, not an ease out from where it was.
  await expectWorldView(page);
  await expect(question(page)).toBeFocused();
  await expect(page.getByTestId('game-points')).toHaveCount(0);
});

test('[GAM-03] a short tap only shows the hint to press and hold', { tag: '@mobile' }, async ({ page, isMobile }) => {
  await openGame(page);
  const q = await current(page, 'game-question');
  await hook.jumpTo(page, q.answer, 6);
  const { x, y } = await hook.project(page, q.answer);
  if (isMobile) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
  await expect(page.getByText(/press and hold/i)).toBeVisible();
  await expect(page.getByTestId('reveal-km')).toHaveCount(0);
});

test('[GAM-05, GAM-04] five rounds end in a breakdown with the total out of 1000, and Play again starts afresh', async ({
  page,
  isMobile,
}) => {
  await openGame(page);
  const multipliers = [1, 1, 2, 3, 3];
  const difficulties = ['easy', 'easy', 'medium', 'hard', 'hard'];
  const earned: number[] = [];
  for (let round = 1; round <= 5; round++) {
    await expect(header(page, round)).toHaveText(
      `Round ${round} of 5 · ${difficulties[round - 1]} · ×${multipliers[round - 1]}`,
    );
    // Round 4 misses by the far side of the Earth, the rest hold on the point.
    earned.push(await playRound(page, isMobile, { miss: round === 4 }));
    await expect(page.getByTestId('game-total')).toHaveText(String(earned.reduce((a, b) => a + b, 0)));
    await next(page);
  }
  const total = earned.reduce((a, b) => a + b, 0);
  expect(earned[3]).toBeLessThan(10);
  await expect(page.getByRole('heading', { level: 2, name: `Total: ${total} of 1000` })).toBeFocused();
  const rows = page.getByTestId('game-round');
  await expect(rows).toHaveCount(5);
  for (let i = 0; i < 5; i++) {
    await expect(rows.nth(i)).toContainText(`×${multipliers[i]}`);
    await expect(rows.nth(i)).toContainText(`${earned[i]} points`);
    await expect(rows.nth(i)).toContainText(/\d+ km away|inside the border/);
  }
  await expect(page.getByTestId('game-question')).toHaveCount(0);

  await page.getByRole('button', { name: 'Play again' }).click();
  await expect(question(page)).toBeVisible(WAIT);
  await expect(header(page, 1)).toBeVisible();
  await expect(page.getByTestId('game-round')).toHaveCount(0);
  await expect(page.getByText('Points so far: 0')).toBeVisible();
  await expect(page.getByTestId('reveal-km')).toHaveCount(0);
  await expect(page.getByTestId('hold-ring')).toHaveCount(0);
  await expect.poll(() => hook.markers(page)).toEqual([]);
  await expectWorldView(page);
});

test('[GAM-06] a reload at round 3 starts a new game at round 1', async ({ page, isMobile }) => {
  await openGame(page);
  for (let round = 1; round <= 2; round++) {
    await playRound(page, isMobile);
    await next(page);
  }
  await expect(header(page, 3)).toBeVisible();
  await page.reload();
  await expect(question(page)).toBeVisible(WAIT);
  await expect(header(page, 1)).toBeVisible();
  await expect(page.getByText('Points so far: 0')).toBeVisible();
});

test('[GAM-06] leaving by the link to Play, or by the bar, drops the game and leaves nothing on the globe', async ({
  page,
  isMobile,
}) => {
  await openGame(page);
  await playRound(page, isMobile);
  await next(page);
  await expect(header(page, 2)).toBeVisible();
  // On a round's reveal the link says it leaves for Play.
  await playRound(page, isMobile);
  await page.getByRole('link', { name: 'Back to Play' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Play' })).toBeVisible();
  await expect.poll(() => hook.markers(page)).toEqual([]);
  await expect(page.getByTestId('hold-ring')).toHaveCount(0);

  await page.getByRole('link', { name: 'Start Five Taps' }).click();
  await expect(question(page)).toBeVisible(WAIT);
  await expect(header(page, 1)).toBeVisible();

  await playRound(page, isMobile);
  await appBar(page).getByRole('link', { name: 'Progress' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
  await expect.poll(() => hook.markers(page)).toEqual([]);
  await appBar(page).getByRole('link', { name: 'Play' }).click();
  await page.getByRole('link', { name: 'Start Five Taps' }).click();
  await expect(question(page)).toBeVisible(WAIT);
  await expect(header(page, 1)).toBeVisible();
});

test('[GAM-07, GAM-06] a game without flags leaves progress and the answer log as they were', async ({ page, isMobile }, testInfo) => {
  const file = testInfo.outputPath('mastered-us.json');
  await writeMasteredUnitedStates(file);
  await startWithProgress(page, file);
  /** Every row of the progress and answers stores of the app's database. */
  const stored = () =>
    page.evaluate(async () => {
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
  const before = await stored();
  expect(JSON.parse(before).progress.length).toBeGreaterThan(0);
  const numbers = await page.getByTestId('today-new').innerText();

  await openGame(page, GAME);
  for (let round = 1; round <= 5; round++) {
    await playRound(page, isMobile, { miss: round % 2 === 0 });
    await next(page);
  }
  await expect(page.getByTestId('game-round')).toHaveCount(5);
  expect(await stored()).toBe(before);

  await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
  await expect(page.getByTestId('today-new')).toHaveText(numbers, WAIT);
});
