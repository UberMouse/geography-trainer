import { DAILY_NEW_CAP } from '../src/engine/config';
import { twoFrames } from './globeHook';
import { checkLimitText } from '../src/pages/settingsView';
import { newTodayText } from '../src/pages/homeView';
import { DAILY_NEW_CAP_MAX, DAILY_NEW_CAP_MIN } from '../src/storage/settings';
import { appBar, expect, test, type Locator, type Page } from './test';
import { writeMasteredUnitedStates } from './progressFiles';
import { WAIT } from './common';

test.describe.configure({ timeout: 120_000 });

/** The alert's text for a limit outside the range (SCR-19), as the page builds it. */
const rangeMessage = (() => {
  const check = checkLimitText('');
  if (check.ok) throw new Error('an empty limit must be refused');
  return check.message;
})();

test('[SCR-19] the daily limit is saved and Home uses it', { tag: '@nogl' }, async ({ page }) => {
  await page.goto('/settings');
  const input = page.getByLabel('New items per day');
  await expect(input).toHaveValue(String(DAILY_NEW_CAP), WAIT);
  await input.fill(String(DAILY_NEW_CAP_MIN));
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved.');
  await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
  await expect(page.getByTestId('today-new')).toHaveText(newTodayText(0, DAILY_NEW_CAP_MIN), WAIT);
  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByLabel('New items per day')).toHaveValue(String(DAILY_NEW_CAP_MIN), WAIT);
});

test(
  '[SCR-19] an out-of-range limit shows an alert and saves nothing',
  { tag: '@nogl' },
  async ({ page }) => {
    await page.goto('/settings');
    const input = page.getByLabel('New items per day');
    await expect(input).toHaveValue(String(DAILY_NEW_CAP), WAIT);
    await input.fill(String(DAILY_NEW_CAP_MAX + 1));
    await input.press('Enter');
    await expect(page.getByRole('main').getByRole('alert')).toHaveText(rangeMessage);
    await expect(page.getByRole('status')).toHaveCount(0);
    await input.fill('');
    await page.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
    await input.fill('20');
    await expect(page.getByRole('main').getByRole('alert')).toHaveCount(0);
    await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
    await expect(page.getByTestId('today-new')).toHaveText(newTodayText(0, DAILY_NEW_CAP), WAIT);
  },
);

test(
  '[SCR-21, SCR-23] import and reset each ask in a dialog; reset needs "reset" typed, then clears the progress',
  { tag: '@nogl' },
  async ({ page }, testInfo) => {
    const file = testInfo.outputPath('progress.json');
    await writeMasteredUnitedStates(file);
    await page.goto('/settings');
    // The import asks first, in a dialog: Cancel keeps the progress as it is.
    const confirm = page.getByRole('dialog', { name: 'Confirm import' });
    await page.getByLabel('Import progress').setInputFiles(file);
    await expect(confirm).toContainText(/nothing started/);
    await confirm.getByRole('button', { name: 'Cancel' }).click();
    await expect(confirm).toBeHidden();
    await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
    await expect(page.getByTestId('today-learned')).toHaveText('0', WAIT);
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByLabel('Import progress').setInputFiles(file);
    await confirm.getByRole('button', { name: 'Replace' }).click();
    await expect(page.getByRole('status')).toHaveText('Progress imported.', WAIT);
    await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
    await expect(page.getByTestId('today-learned')).not.toHaveText('0', WAIT);

    await page.getByRole('link', { name: 'Settings' }).click();
    const open = page.getByRole('button', { name: 'Reset all progress' });
    const dialog = page.getByRole('dialog', { name: 'Reset all progress' });
    // Cancel closes the confirmation and resets nothing.
    await open.click();
    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();

    await open.click();
    const button = dialog.getByRole('button', { name: 'Reset all progress' });
    await expect(button).toBeDisabled();
    await dialog.getByLabel('Type reset to confirm').fill('rese');
    await expect(button).toBeDisabled();
    await dialog.getByLabel('Type reset to confirm').fill(' Reset ');
    await expect(button).toBeEnabled();
    await button.click();
    await expect(page.getByRole('status')).toHaveText('All progress was reset.', WAIT);
    await expect(dialog).toBeHidden();

    await appBar(page).getByRole('link', { name: 'Geography Trainer' }).click();
    await expect(page.getByTestId('today-learned')).toHaveText('0', WAIT);
    await expect(page.getByTestId('today-learning')).toHaveText('0');
    await expect(page.getByRole('link', { name: 'Take the placement test' })).toBeVisible();
  },
);

/** The page's globals this spec touches (the e2e tsconfig has no DOM types). */
interface HoldGlobals {
  /** While set, a read-write transaction's `complete` handler waits for it. */
  __hold?: Promise<void> | null;
  __release?: () => void;
  /** How many writes are being held. */
  __held?: number;
  IDBTransaction: { prototype: object };
}

/**
 * Presses Escape and clicks the overlay, then checks `dialog` is still open. A closing Mantine modal
 * fades out for a moment and stays visible meanwhile, so wait past that transition first; no signal
 * marks that nothing happened, so elapsed time is what this checks.
 */
async function staysOpenAfterDismissing(page: Page, dialog: Locator) {
  await page.keyboard.press('Escape');
  await page.locator('.mantine-Modal-overlay').click({ position: { x: 2, y: 2 } });
  await twoFrames(page);
  await page.waitForTimeout(400);
  await expect(dialog).toBeVisible();
  await expect(dialog).not.toHaveAttribute('aria-hidden', 'true');
}

test(
  '[SCR-24] a running write disables the other write buttons and keeps its dialog (reset or import) open until it finishes',
  { tag: '@nogl' },
  async ({ page }, testInfo) => {
    // A write finishes when its transaction completes: hold that handler until the test releases it.
    await page.addInitScript(() => {
      const g = globalThis as unknown as HoldGlobals;
      const proto = g.IDBTransaction.prototype;
      const own = Object.getOwnPropertyDescriptor(proto, 'oncomplete')!;
      Object.defineProperty(proto, 'oncomplete', {
        configurable: true,
        get(this: unknown) {
          return own.get!.call(this) as unknown;
        },
        set(this: { mode: string }, handler: ((this: unknown, ev: unknown) => void) | null) {
          const wrapped = handler
            ? function (this: unknown, ev: unknown) {
                const hold = g.__hold;
                if (!hold || (ev as { target: { mode: string } }).target.mode !== 'readwrite')
                  return handler.call(this, ev);
                g.__held = (g.__held ?? 0) + 1;
                void hold.then(() => handler.call(this, ev));
              }
            : handler;
          own.set!.call(this, wrapped);
        },
      });
    });
    await page.goto('/settings');
    await expect(page.getByLabel('New items per day')).toHaveValue(String(DAILY_NEW_CAP), WAIT);

    const dialog = page.getByRole('dialog', { name: 'Reset all progress' });
    await page.getByRole('button', { name: 'Reset all progress' }).click();
    await dialog.getByLabel('Type reset to confirm').fill('reset');
    await page.evaluate(() => {
      const g = globalThis as unknown as HoldGlobals;
      g.__hold = new Promise<void>((done) => {
        g.__release = done;
      });
    });
    await dialog.getByRole('button', { name: 'Reset all progress' }).click();
    await expect
      .poll(() => page.evaluate(() => (globalThis as unknown as HoldGlobals).__held ?? 0))
      .toBeGreaterThan(0);

    // The write is running: the page's other write buttons (behind the dialog, so found by text
    // rather than by role) and the dialog's own buttons are disabled.
    const button = (name: string) => page.locator('button', { hasText: name });
    for (const name of ['Save', 'Export progress', 'Import progress'])
      await expect(button(name)).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await expect(dialog.getByRole('button', { name: 'Reset all progress' })).toBeDisabled();
    // It cannot be dismissed by Escape or by a click outside it.
    await staysOpenAfterDismissing(page, dialog);

    // Released, the write finishes: the dialog closes and every button is enabled again.
    await page.evaluate(() => (globalThis as unknown as HoldGlobals).__release!());
    await expect(page.getByRole('status')).toHaveText('All progress was reset.', WAIT);
    await expect(dialog).toBeHidden();
    for (const name of ['Save', 'Export progress', 'Import progress', 'Reset all progress']) {
      await expect(button(name)).toBeEnabled();
    }

    // The import's dialog is held the same way: Escape and a click outside leave it open.
    const file = testInfo.outputPath('progress.json');
    await writeMasteredUnitedStates(file);
    await page.getByLabel('Import progress').setInputFiles(file);
    const confirm = page.getByRole('dialog', { name: 'Confirm import' });
    const held = () => page.evaluate(() => (globalThis as unknown as HoldGlobals).__held ?? 0);
    const heldBefore = await held();
    await page.evaluate(() => {
      const g = globalThis as unknown as HoldGlobals;
      g.__hold = new Promise<void>((done) => {
        g.__release = done;
      });
    });
    await confirm.getByRole('button', { name: 'Replace' }).click();
    await expect.poll(held).toBeGreaterThan(heldBefore);
    for (const name of ['Save', 'Export progress', 'Import progress', 'Reset all progress']) {
      await expect(button(name)).toBeDisabled();
    }
    await expect(confirm.getByRole('button', { name: 'Cancel' })).toBeDisabled();
    await expect(confirm.getByRole('button', { name: 'Replace' })).toBeDisabled();
    await staysOpenAfterDismissing(page, confirm);
    await page.evaluate(() => (globalThis as unknown as HoldGlobals).__release!());
    await expect(page.getByRole('status')).toHaveText('Progress imported.', WAIT);
    await expect(confirm).toBeHidden();
    for (const name of ['Save', 'Export progress', 'Import progress', 'Reset all progress']) {
      await expect(button(name)).toBeEnabled();
    }
  },
);
