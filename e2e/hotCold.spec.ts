import { expectWorldView, globeHooked, hook, type LngLat } from './globeHook';
import { startWithProgress, stored, tap } from './sessionHelpers';
import { progressRow, writeMasteredUnitedStates, writeProgressFile } from './progressFiles';
import { DAY, WAIT } from './common';
import { appBar, expect, test, type Page } from './test';

// Hot & Cold (GAM-01, GAM-10 to GAM-18). `?seed=24` fixes the first game in dev builds: it hides
// Germany. Every assertion on the globe goes through the dev test hook, never pixels.

// Each test loads the world's data and draws on the globe: slow on a loaded machine.
test.describe.configure({ timeout: 120_000 });

const GAME = '/play/hot-and-cold?seed=24';

const field = (page: Page) => page.getByLabel('Country or territory');
const rows = (page: Page) => page.getByTestId('hot-cold-guess');
const endRows = (page: Page) => page.getByTestId('hot-cold-end-row');
const line = (page: Page) => page.getByTestId('hot-cold-line');
const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, exact: typeof name === 'string' });
const FLAG = "I didn't know it";

/** Starts a game fixed to Germany and waits for its globe. */
async function openGame(page: Page, url = GAME) {
  await page.goto(url);
  await expect(page.getByTestId('hot-cold-game')).toHaveAttribute(
    'data-target',
    'country:germany',
    WAIT,
  );
  await globeHooked(page);
  await expect.poll(() => hook.progress(page)).not.toBeNull();
}

/** Types `text` into the field and submits it. */
async function guess(page: Page, text: string) {
  await field(page).fill(text);
  await field(page).press('Enter');
}

/** Types and submits each, waiting for each to be counted. */
async function guessAll(page: Page, names: string[]) {
  for (const [i, name] of names.entries()) {
    await guess(page, name);
    await expect(page.getByText(`Guesses: ${i + 1}`)).toBeVisible();
  }
}

const markerTexts = async (page: Page) => (await hook.markers(page)).map((m) => m.text);
const emphasis = async (page: Page) => (await hook.progress(page))?.emphasis;
const fills = async (page: Page) => (await hook.progress(page))?.fills;

/** Waits for the camera to stop, which is also when the globe reports hovering again. */
const still = (page: Page) => expect.poll(() => hook.moving(page)).toBe(false);

/** The camera's centre is within `degrees` of `at`. */
async function expectCentredOn(page: Page, at: LngLat, degrees = 1) {
  await expect
    .poll(async () => {
      const [lng, lat] = await hook.center(page);
      return Math.hypot(lng - at[0], lat - at[1]);
    })
    .toBeLessThan(degrees);
}

const FRANCE: LngLat = [2.2, 46.6];
const SEA: LngLat = [-8, 46];
const PORTUGAL: LngLat = [-8, 39.8];

/** Moves the mouse onto `at` on the globe. */
async function pointAt(page: Page, at: LngLat) {
  const { x, y } = await hook.project(page, at);
  await page.mouse.move(x, y);
}

test('[GAM-01] starting Hot & Cold from Play shows a game with no guesses and the camera at the whole world', async ({
  page,
}) => {
  await page.goto('/play');
  await page.getByRole('link', { name: 'Start Hot & Cold' }).click();
  await expect(page).toHaveURL(/\/play\/hot-and-cold$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Hot & Cold' })).toBeVisible();
  await expect(page.getByText('Guesses: 0')).toBeVisible(WAIT);
  await expect(rows(page)).toHaveCount(0);
  await globeHooked(page);
  await expectWorldView(page);
  // Every country's border is drawn, none filled, and the fills are the spec's opacity.
  await expect.poll(async () => (await hook.progress(page))?.features.length).toBe(242);
  expect(await fills(page)).toEqual({});
  expect((await hook.progress(page))?.fillOpacity).toBe(0.8);
  expect(await hook.layerIds(page)).toContain('gt-progress-borders');
  expect(await markerTexts(page)).toEqual([]);
  await expect(page).toHaveTitle('Hot & Cold · Geography Trainer');
});

test('[GAM-11] typed names: a near miss is offered back, nothing found says so, a repeat is not counted, a shared name offers both, and typing clears the message', async ({
  page,
}) => {
  await openGame(page);
  await guess(page, 'Frnace');
  await expect(page.getByText('Did you mean:')).toBeVisible();
  await expect(page.getByText('Guesses: 0')).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await button(page, 'France').click();
  await expect(page.getByText('Guesses: 1')).toBeVisible();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page).first()).toContainText('France');
  await expect(page.getByText('Did you mean:')).toHaveCount(0);
  // The field is emptied and still focused.
  await expect(field(page)).toHaveValue('');
  await expect(field(page)).toBeFocused();

  await guess(page, 'Atlantis');
  await expect(line(page)).toHaveText('No country or territory is called that.');
  await expect(page.getByText('Guesses: 1')).toBeVisible();
  await field(page).pressSequentially('x');
  await expect(line(page)).not.toContainText('No country or territory');

  await guess(page, 'France');
  await expect(line(page)).toHaveText('You already guessed France.');
  await expect(page.getByText('Guesses: 1')).toBeVisible();
  await field(page).fill('');
  await field(page).pressSequentially('F');
  await expect(line(page)).not.toContainText('You already guessed');

  await guess(page, 'Congo');
  await expect(page.getByRole('group', { name: 'Did you mean' }).getByRole('button')).toHaveText([
    'Democratic Republic of the Congo',
    'Republic of the Congo',
  ]);
  await expect(page.getByText('Guesses: 1')).toBeVisible();
  // Typing again clears the offer.
  await field(page).pressSequentially('!');
  await expect(page.getByText('Did you mean:')).toHaveCount(0);

  // An offered country that was already guessed says so instead.
  await guess(page, 'Frnace');
  await button(page, 'France').click();
  await expect(line(page)).toHaveText('You already guessed France.');
  await expect(page.getByText('Did you mean:')).toHaveCount(0);
  await expect(field(page)).toBeFocused();

  await guess(page, 'UK');
  await expect(page.getByText('Guesses: 2')).toBeVisible();
  await expect(
    rows(page).filter({ hasText: 'United Kingdom (Gibraltar and the Cyprus bases)' }),
  ).toHaveCount(1);
});

test('[GAM-12, GAM-13] each guess is filled by its border distance, small ones also get a dot, only guesses are filled, and the camera goes to the guess', async ({
  page,
}) => {
  await openGame(page);
  expect((await hook.progress(page))?.features).toHaveLength(242);
  await guessAll(page, ['Poland']);
  // Touching: Poland shares a border with Germany.
  await expect.poll(async () => (await fills(page))?.poland).toBe('#b10026');
  await expect(rows(page).first()).toContainText('touching');

  await guess(page, 'Spain');
  await expect(page.getByText('Guesses: 2')).toBeVisible();
  await expect.poll(async () => (await fills(page))?.spain).toBe('#fc4e2a');
  await guess(page, 'New Zealand');
  await expect(page.getByText('Guesses: 3')).toBeVisible();
  await expect.poll(async () => (await fills(page))?.['new-zealand']).toBe('#ffffb2');
  await guess(page, 'Luxembourg');
  await expect(page.getByText('Guesses: 4')).toBeVisible();
  await expect.poll(async () => (await fills(page))?.luxembourg).toBe('#b10026');

  // Only the guesses are filled: the hidden country is not, and all 242 borders are still drawn.
  const shown = (await hook.progress(page))!;
  expect(Object.keys(shown.fills).sort()).toEqual(['luxembourg', 'new-zealand', 'poland', 'spain']);
  expect(shown.features).toHaveLength(242);
  expect(shown.fillOpacity).toBe(0.8);
  expect(await markerTexts(page)).not.toContain('Germany · the hidden country');
  // Luxembourg is under 100 km across: it is also a dot in its colour.
  expect(shown.dots.map((d) => [d.id, d.colour])).toEqual([['luxembourg', '#b10026']]);

  // The camera flew to the latest guess.
  const [marker] = await hook.markers(page);
  await still(page);
  await expectCentredOn(page, marker!.lngLat);
  await guess(page, 'Chile');
  await expect(page.getByText('Guesses: 5')).toBeVisible();
  await expect.poll(async () => (await markerTexts(page))[0]).toMatch(/^Chile · /);
  await still(page);
  await expectCentredOn(page, (await hook.markers(page))[0]!.lngLat);
});

test('[GAM-13] a guess that counts nothing leaves the camera where it is', async ({ page }) => {
  await openGame(page);
  await guess(page, 'Spain');
  await expect(page.getByText('Guesses: 1')).toBeVisible();
  await still(page);
  const centre = await hook.center(page);
  await guess(page, 'Atlantis');
  await guess(page, 'Spain');
  await expect(line(page)).toHaveText('You already guessed Spain.');
  await still(page);
  expect(await hook.center(page)).toEqual(centre);
});

test('[GAM-14] the list is closest first with the latest marked, and the line after a guess says how it compares', async ({
  page,
}) => {
  await openGame(page);
  await guess(page, 'Japan');
  await expect(page.getByText('Guesses: 1')).toBeVisible();
  await expect(line(page)).toHaveText(/^Japan: [\d,]+ km\.$/);
  await guess(page, 'Poland');
  await expect(page.getByText('Guesses: 2')).toBeVisible();
  await expect(line(page)).toHaveText('Poland: touching. Closer than any guess before.');
  await guess(page, 'Spain');
  await expect(page.getByText('Guesses: 3')).toBeVisible();
  await expect(line(page)).toHaveText(/^Spain: [\d,]+ km\. Not as close as Poland \(touching\)\.$/);

  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(0)).toContainText('Poland');
  await expect(rows(page).nth(0)).toContainText('touching');
  await expect(rows(page).nth(1)).toContainText('Spain');
  await expect(rows(page).nth(2)).toContainText('Japan');
  await expect(rows(page).nth(2)).toContainText(/[\d,]+ km/);
  // Spain, the last made, is the latest.
  await expect(page.locator('[data-latest]')).toHaveCount(1);
  await expect(rows(page).nth(1)).toHaveAttribute('data-latest', /.*/);
});

test('[GAM-15] a counted guess is selected, pointing shows another guess in its place, unguessed land shows nothing, and a click selects or clears', async ({
  page,
}) => {
  await openGame(page);
  await guessAll(page, ['France']);
  await expect.poll(() => markerTexts(page)).toEqual(['France · touching']);
  await expect.poll(() => emphasis(page)).toBe('france');
  await guess(page, 'Spain');
  await expect(page.getByText('Guesses: 2')).toBeVisible();
  await expect.poll(async () => (await markerTexts(page))[0]).toMatch(/^Spain · [\d,]+ km$/);
  await expect.poll(() => emphasis(page)).toBe('spain');
  const spain = (await markerTexts(page))[0]!;

  // Both countries in view, then the mouse.
  await hook.jumpTo(page, [0, 44], 4);
  await still(page);
  await pointAt(page, FRANCE);
  await expect.poll(() => markerTexts(page)).toEqual(['France · touching']);
  await expect.poll(() => emphasis(page)).toBe('france');
  // Leaving it shows the selected country's again.
  await pointAt(page, SEA);
  await expect.poll(() => markerTexts(page)).toEqual([spain]);
  await expect.poll(() => emphasis(page)).toBe('spain');
  // Unguessed land shows nothing for itself and keeps the selected country's.
  await pointAt(page, PORTUGAL);
  await page.waitForTimeout(300);
  expect(await markerTexts(page)).toEqual([spain]);
  expect(await emphasis(page)).toBe('spain');

  // A click on a guessed country selects it, on the sea clears the selection.
  let at = await hook.project(page, FRANCE);
  await page.mouse.click(at.x, at.y);
  await pointAt(page, SEA);
  await expect.poll(() => markerTexts(page)).toEqual(['France · touching']);
  await expect.poll(() => emphasis(page)).toBe('france');
  at = await hook.project(page, SEA);
  await page.mouse.click(at.x, at.y);
  await expect.poll(() => markerTexts(page)).toEqual([]);
  await expect.poll(() => emphasis(page)).toBeUndefined();
  // A click on unguessed land selects nothing either.
  at = await hook.project(page, PORTUGAL);
  await page.mouse.click(at.x, at.y);
  await page.waitForTimeout(300);
  expect(await markerTexts(page)).toEqual([]);

  // A list row: its pointer rests or focus show its country, in place of the selected one.
  await rows(page).filter({ hasText: 'France' }).hover();
  await expect.poll(() => markerTexts(page)).toEqual(['France · touching']);
  await expect.poll(() => emphasis(page)).toBe('france');
  await page.getByRole('heading', { level: 1 }).hover();
  await expect.poll(() => markerTexts(page)).toEqual([]);
  await rows(page).filter({ hasText: 'Spain' }).focus();
  await expect.poll(() => markerTexts(page)).toEqual([spain]);
  await expect.poll(() => emphasis(page)).toBe('spain');
  await rows(page).filter({ hasText: 'Spain' }).blur();
  await expect.poll(() => markerTexts(page)).toEqual([]);

  // Pressing a row selects it and flies the camera to it.
  await hook.jumpTo(page, [100, 20], 3);
  await still(page);
  await rows(page).filter({ hasText: 'France' }).click();
  await page.getByRole('heading', { level: 1 }).hover();
  await expect.poll(() => markerTexts(page)).toEqual(['France · touching']);
  const [france] = await hook.markers(page);
  await expectCentredOn(page, france!.lngLat);

  // After the end the hidden country is selected, and the rows still work, it among them.
  await button(page, 'Give up').click();
  await expect.poll(() => markerTexts(page)).toEqual(['Germany · the hidden country']);
  await expect.poll(() => emphasis(page)).toBe('germany');
  await endRows(page)
    .filter({ hasText: 'France' })
    .getByRole('button', { name: /France/ })
    .hover();
  await expect.poll(() => markerTexts(page)).toEqual(['France · touching']);
  await page.getByRole('heading', { level: 1 }).hover();
  await expect.poll(() => markerTexts(page)).toEqual(['Germany · the hidden country']);
});

test('[GAM-15] a guessed country under the mouse on the globe still shows after a win from the keyboard', async ({
  page,
}) => {
  const POLAND: LngLat = [19.4, 52];
  await openGame(page);
  await guessAll(page, ['Poland']);
  await hook.jumpTo(page, [12, 51], 4);
  await still(page);
  await pointAt(page, POLAND);
  await expect.poll(() => markerTexts(page)).toEqual(['Poland · touching']);
  // The win from the keyboard removes the rows and shows the hidden country; the mouse has not left Poland.
  await guess(page, 'Germany');
  await expect(page.getByRole('heading', { level: 2, name: 'Found in 2 guesses' })).toBeVisible();
  await still(page);
  await pointAt(page, [19.8, 52.2]);
  await expect.poll(() => markerTexts(page)).toEqual(['Poland · touching']);
});

test(
  '[GAM-15] tapping a guessed country shows its name and distance, tapping the sea clears it',
  { tag: '@mobile' },
  async ({ page, isMobile }) => {
    await openGame(page);
    await guessAll(page, ['France', 'Spain']);
    await expect.poll(async () => (await markerTexts(page))[0]).toMatch(/^Spain · /);
    await hook.jumpTo(page, [0, 44], 4);
    await still(page);
    let at = await hook.project(page, FRANCE);
    await tap(page, isMobile, at.x, at.y);
    await expect.poll(() => markerTexts(page)).toEqual(['France · touching']);
    await expect.poll(() => emphasis(page)).toBe('france');
    at = await hook.project(page, SEA);
    await tap(page, isMobile, at.x, at.y);
    await expect.poll(() => markerTexts(page)).toEqual([]);
    await expect.poll(() => emphasis(page)).toBeUndefined();
  },
);

test('[GAM-16] guessing the hidden country wins: the heading says in how many, the controls are disabled, and it is filled and named', async ({
  page,
}) => {
  await openGame(page);
  await guessAll(page, ['Poland']);
  await guess(page, 'Germany');
  const heading = page.getByRole('heading', { level: 2, name: 'Found in 2 guesses' });
  await expect(heading).toBeFocused();
  await expect(field(page)).toBeDisabled();
  await expect(button(page, 'Guess')).toBeDisabled();
  await expect(button(page, 'Give up')).toBeDisabled();
  await expect.poll(async () => (await fills(page))?.germany).toBe('#22b8cf');
  expect((await fills(page))?.poland).toBe('#b10026');
  await expect.poll(() => markerTexts(page)).toEqual(['Germany · the hidden country']);
  const [marker] = await hook.markers(page);
  await expectCentredOn(page, marker!.lngLat);
  // The hidden country is listed once, first, and the other guess after it.
  await expect(endRows(page)).toHaveCount(2);
  await expect(endRows(page).nth(0)).toContainText('Germany');
  await expect(endRows(page).nth(0)).toContainText('the hidden country');
  await expect(endRows(page).nth(1)).toContainText('Poland');
  await expect(rows(page)).toHaveCount(0);
});

test('[GAM-16, GAM-10] giving up names the hidden country, keeps the guesses, and Play again starts afresh; the game leaves progress and the answer log as they were', async ({
  page,
}, testInfo) => {
  const file = testInfo.outputPath('mastered-us.json');
  await writeMasteredUnitedStates(file);
  await startWithProgress(page, file);
  const before = await stored(page);
  expect(JSON.parse(before).progress.length).toBeGreaterThan(0);
  const numbers = await page.getByTestId('today-new').innerText();

  await openGame(page);
  await guessAll(page, ['Poland', 'Spain']);
  await button(page, 'Give up').click();
  await expect(page.getByRole('heading', { level: 2, name: 'It was Germany' })).toBeFocused();
  await expect(field(page)).toBeDisabled();
  await expect(button(page, 'Guess')).toBeDisabled();
  await expect(button(page, 'Give up')).toBeDisabled();
  await expect.poll(async () => (await fills(page))?.germany).toBe('#22b8cf');
  const shown = (await fills(page))!;
  expect(Object.keys(shown).sort()).toEqual(['germany', 'poland', 'spain']);
  await expect(endRows(page)).toHaveCount(3);
  await expect(endRows(page).nth(0)).toContainText('Germany');
  await expect(endRows(page).nth(1)).toContainText('Poland');
  await expect(endRows(page).nth(2)).toContainText('Spain');
  await expect.poll(() => markerTexts(page)).toEqual(['Germany · the hidden country']);
  await expect(page.getByText('Guesses: 2')).toBeVisible();
  expect(await stored(page)).toBe(before);

  await button(page, 'Play again').click();
  await expect(page.getByText('Guesses: 0')).toBeVisible();
  await expect(field(page)).toBeFocused();
  await expect(endRows(page)).toHaveCount(0);
  await expect(rows(page)).toHaveCount(0);
  expect(await fills(page)).toEqual({});
  await expect.poll(() => markerTexts(page)).toEqual([]);
  await expect.poll(() => emphasis(page)).toBeUndefined();
  await expectWorldView(page);
  expect(await stored(page)).toBe(before);
  await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
  await expect(page.getByTestId('today-new')).toHaveText(numbers, WAIT);
});

test('[GAM-10] a reload starts a new game, and the link back to Play leaves nothing on the globe', async ({
  page,
}) => {
  await openGame(page);
  await guessAll(page, ['Poland']);
  await page.reload();
  await expect(page.getByText('Guesses: 0')).toBeVisible(WAIT);
  await expect(rows(page)).toHaveCount(0);
  await globeHooked(page);
  await expect.poll(() => fills(page)).toEqual({});

  await guessAll(page, ['Poland']);
  await page.getByRole('link', { name: 'Back to Play' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Play' })).toBeVisible();
  await expect.poll(() => hook.progress(page)).toBeNull();
  await expect.poll(() => markerTexts(page)).toEqual([]);

  await page.getByRole('link', { name: 'Start Hot & Cold' }).click();
  await expect(page.getByText('Guesses: 0')).toBeVisible(WAIT);
  await guessAll(page, ['Poland']);
  await appBar(page).getByRole('link', { name: 'Progress' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Progress' })).toBeVisible();
  await expect.poll(() => markerTexts(page)).toEqual([]);
  await expect.poll(async () => (await fills(page))?.poland).not.toBe('#b10026');
});

test('[GAM-17, GAM-C03] flag buttons appear only at the end: a started country is a miss at timeMs 0, a never-answered one goes to the front of the new items, and each is once', async ({
  page,
}, testInfo) => {
  const file = testInfo.outputPath('france-started.json');
  await writeProgressFile(file, [
    progressRow('country:france', 1, { dueInDays: 30, introducedAt: Date.now() - 10 * DAY }),
  ]);
  await startWithProgress(page, file, GAME);
  await expect(page.getByTestId('hot-cold-game')).toHaveAttribute(
    'data-target',
    'country:germany',
    WAIT,
  );
  await globeHooked(page);
  await guessAll(page, ['France']);
  // None while the game runs.
  await expect(page.getByTestId('flag-control')).toHaveCount(0);
  await expect(button(page, FLAG)).toHaveCount(0);

  await button(page, 'Give up').click();
  await expect(endRows(page)).toHaveCount(2);
  await expect(page.getByTestId('flag-control')).toHaveCount(2);
  const germany = endRows(page).nth(0);
  const france = endRows(page).nth(1);
  await expect(germany).toContainText('Germany');
  await expect(france).toContainText('France');
  // A country is never locked.
  await expect(germany.getByRole('button', { name: FLAG })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(france.getByRole('button', { name: FLAG })).not.toHaveAttribute(
    'aria-disabled',
    'true',
  );

  await france.getByRole('button', { name: FLAG }).click();
  await expect(france.getByRole('button', { name: 'Flagged for study' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(france.getByRole('status')).toHaveText('It comes back for review in 2 hours.');
  await germany.getByRole('button', { name: FLAG }).click();
  await expect(germany.getByRole('button', { name: 'Flagged for study' })).toHaveAttribute(
    'aria-disabled',
    'true',
  );
  await expect(germany.getByRole('status')).toHaveText("It's next among your new items.");
  // A second press changes nothing.
  await france.getByRole('button', { name: 'Flagged for study' }).click({ force: true });

  await expect
    .poll(
      async () =>
        JSON.parse(await stored(page)).progress.find(
          (r: { itemId: string }) => r.itemId === 'country:germany',
        )?.flaggedAt,
    )
    .toBeGreaterThan(0);
  const rowsStored = JSON.parse(await stored(page));
  expect(
    rowsStored.progress.find((r: { itemId: string }) => r.itemId === 'country:germany')
      .introducedAt,
  ).toBeNull();
  expect(rowsStored.answers).toMatchObject([
    { itemId: 'country:france', rung: 1, rating: 1, correct: false, flag: true, timeMs: 0 },
  ]);
  expect(rowsStored.answers[0].km).toBeUndefined();
  expect(rowsStored.answers[0].maptapScore).toBeUndefined();
});

test.describe('[GAM-18] Hot & Cold fits a phone', { tag: '@mobile' }, () => {
  test.use({ viewport: { width: 360, height: 780 } });

  test(
    'did you mean with three countries, the legend and ten guesses, and the end with every flag button, stay within the column',
    { tag: '@mobile' },
    async ({ page, isMobile }) => {
      test.skip(!isMobile, 'phone width only');
      await openGame(page);
      const within = async (label: string) => {
        const column = (await page.getByTestId('column').boundingBox())!;
        const controls = page
          .getByRole('main')
          .locator('button, input, [data-testid="hot-cold-legend"], [role="status"]');
        let measured = 0;
        for (const control of await controls.all()) {
          const box = await control.boundingBox();
          if (!box) continue;
          measured++;
          expect(box.x, label).toBeGreaterThanOrEqual(column.x - 0.5);
          expect(box.x + box.width, label).toBeLessThanOrEqual(column.x + column.width - 16 + 0.5);
        }
        expect(measured, label).toBeGreaterThan(3);
        expect(
          await page.locator('html').evaluate((el) => el.scrollWidth <= el.clientWidth),
          label,
        ).toBe(true);
      };
      await guessAll(page, [
        'France',
        'Spain',
        'Poland',
        'Japan',
        'Brazil',
        'Chile',
        'Egypt',
        'India',
        'Canada',
        'Italy',
      ]);
      await guess(page, 'Nambia');
      await expect(
        page.getByRole('group', { name: 'Did you mean' }).getByRole('button'),
      ).toHaveText(['Gambia', 'Namibia', 'Zambia']);
      await expect(page.getByTestId('hot-cold-legend')).toBeVisible();
      await expect(rows(page)).toHaveCount(10);
      for (const suggestion of await page
        .getByRole('group', { name: 'Did you mean' })
        .getByRole('button')
        .all()) {
        expect((await suggestion.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      }
      await within('guesses');

      await button(page, 'Give up').click();
      await expect(endRows(page)).toHaveCount(11);
      await expect(page.getByTestId('flag-control')).toHaveCount(11);
      await within('end');
    },
  );
});
