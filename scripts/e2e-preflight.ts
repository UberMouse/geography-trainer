import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

// The e2e run's early browser check (TLG-14, TLG-C03). The browsers come from Nix
// (PLAYWRIGHT_BROWSERS_PATH); a Playwright that expects another build would fail every test, but
// only after the bundle had built. So playwright.config.ts checks first.

type Browser = { name?: unknown; revision?: unknown };

/** The message naming what is missing, or null when the folder holds the expected build. */
export function missingBrowser(browsersJson: unknown, entries: string[]): string | null {
  const list = (browsersJson as { browsers?: Browser[] } | null)?.browsers ?? [];
  const revision = list.find((b) => b.name === 'chromium-headless-shell')?.revision;
  if (typeof revision !== 'string') return null;
  const expected = `chromium_headless_shell-${revision}`;
  if (entries.includes(expected)) return null;
  const has = entries.filter((e) => e.startsWith('chromium_headless_shell-'));
  return (
    `PLAYWRIGHT_BROWSERS_PATH has no ${expected}, the Chromium headless shell build the installed ` +
    `Playwright expects. The folder has: ${has.length ? has.join(', ') : 'no Chromium headless shell'}. ` +
    `The Playwright version and the Nix browsers must match: update one to the other.`
  );
}

/** What playwright.config.ts runs: nothing without PLAYWRIGHT_BROWSERS_PATH, else throws the message. */
export function browserCheck(
  env: Record<string, string | undefined>,
  readBrowsersJson: () => unknown,
  listDir: (dir: string) => string[],
  localBrowsersDir?: () => string,
  cwd: string = env.INIT_CWD || process.cwd(),
): void {
  const path = env.PLAYWRIGHT_BROWSERS_PATH;
  if (!path) return;
  // Playwright reads 0 as its own .local-browsers folder, and any other value relative to the
  // directory npm was started in (INIT_CWD), else the cwd.
  let dir: string;
  if (path === '0') {
    if (!localBrowsersDir) return;
    dir = localBrowsersDir();
  } else dir = resolve(cwd, path);
  let entries: string[] = [];
  try {
    entries = listDir(dir);
  } catch {
    // A folder that doesn't exist or can't be read holds no browser: the message says so.
  }
  const message = missingBrowser(readBrowsersJson(), entries);
  if (message) throw new Error(message);
}

/** playwright-core's folder: browsers.json is not in its exports map, so it is read beside its package.json. */
const playwrightCoreDir = () =>
  dirname(createRequire(import.meta.url).resolve('playwright-core/package.json'));

/** The check as playwright.config.ts runs it: against the installed Playwright and the real folders. */
export function checkInstalledBrowser(env: Record<string, string | undefined>): void {
  browserCheck(
    env,
    () => JSON.parse(readFileSync(join(playwrightCoreDir(), 'browsers.json'), 'utf8')) as unknown,
    (dir) => readdirSync(dir),
    localBrowsersDir,
  );
}

/** The folder Playwright reads when PLAYWRIGHT_BROWSERS_PATH is 0. */
export const localBrowsersDir = () => join(playwrightCoreDir(), '.local-browsers');
