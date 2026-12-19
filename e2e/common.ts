import { hook } from './globeHook';
import { expect, type Page } from './test';

// Pieces the e2e specs and helpers share.

/** A day in milliseconds. */
export const DAY = 24 * 60 * 60 * 1000;

/** The timeout for a wait on a page that loads the world's data on a loaded machine. */
export const WAIT = { timeout: 30_000 };

/** The question's option buttons. */
export const options = (page: Page) =>
  page.getByRole('group', { name: 'Options' }).getByRole('button');
/** The press-and-hold ring. */
export const ring = (page: Page) => page.getByTestId('hold-ring');
/** The element carrying the globe's `data-mode`. */
export const mode = (page: Page) => page.locator('[data-mode]');

/** The globe's progress mode once it fills or dots `id`: the page showing it has mounted. */
export async function progressShowing(page: Page, id: string) {
  const shows = async () => {
    const shown = await hook.progress(page);
    return !!shown && (id in shown.fills || shown.dots.some((d) => d.id === id));
  };
  await expect.poll(shows, WAIT).toBe(true);
  return (await hook.progress(page))!;
}
