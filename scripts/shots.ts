// `npm run shots -- </route> [--seed <progress.json>|example] [--out <dir>] [--url <server>]
// [--stub-tiles]`: desktop and phone screenshots of one route, so nobody rebuilds the dev server,
// the seed and the browser by hand. Without --url it starts the dev server on this checkout's e2e
// port and stops it after.
// The EOX imagery is the real one (network); --stub-tiles answers it with the e2e fixture tile, a
// flat sea, for an offline or deterministic shot.
// A seed is a progress file in the export format, imported before the app first renders. `--seed
// example` writes one (United States mastered, from e2e/progressFiles.ts) into the output folder.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, devices, type Browser } from '@playwright/test';
import { expect, EOX_ROUTE, FIXTURE_TILE, type Page } from '../e2e/test';
import { globeReady, hook, twoFrames } from '../e2e/globeHook';
import { writeMasteredUnitedStates } from '../e2e/progressFiles';
import { startWithProgress } from '../e2e/sessionHelpers';
import { runMain } from './lib/main';
import { CACHE_DIR, REPO_ROOT, ROOT } from './lib/paths';
import { e2ePort } from './e2e-port';

const SERVER_WAIT_MS = 60_000;

/** The screenshots' file stem for a route: `/play/hot-and-cold?seed=3` is `play-hot-and-cold-seed-3`. */
function stemOf(route: string): string {
  return route.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'home';
}

/** Whether `url` answers with this app's page (not some other server on the port). */
async function serverUp(url: string): Promise<boolean> {
  try {
    const res = await fetch(url);
    return res.ok && (await res.text()).includes('id="root"');
  } catch {
    return false;
  }
}

interface Options {
  base: string;
  route: string;
  seed: string | undefined;
  stubTiles: boolean;
}

/** Opens the route and waits until it has drawn what a screenshot should show. */
async function open(page: Page, { base, route, seed, stubTiles }: Options) {
  if (stubTiles)
    await page.route(EOX_ROUTE, (r) =>
      r.fulfill({ path: FIXTURE_TILE, contentType: 'image/jpeg' }),
    );
  const url = `${base}${route}`;
  if (seed) await startWithProgress(page, resolve(seed), url);
  else await page.goto(url);
  // The map is ready once it has gone idle with its tiles in.
  await globeReady(page);
  await expect(page.getByText('Loading…')).toHaveCount(0, { timeout: 30_000 });
  if (route.startsWith('/progress')) {
    // Best effort: a route without progress draws neither fills nor dots.
    await expect
      .poll(
        async () => {
          const shown = await hook.progress(page);
          return !!shown && (Object.keys(shown.fills).length > 0 || shown.dots.length > 0);
        },
        { timeout: 15_000 },
      )
      .toBe(true)
      .catch(() => console.error(`shots: ${route} drew no fills or dots; shooting it anyway`));
  }
  await twoFrames(page);
}

/** A first page load, thrown away: the dev server transforms its modules on the first request. */
async function warm(browser: Browser, base: string) {
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.goto(base);
    await globeReady(page);
  } finally {
    await context.close();
  }
}

async function shoot(browser: Browser, name: 'desktop' | 'phone', options: Options, file: string) {
  const device =
    name === 'desktop'
      ? devices['Desktop Chrome']
      : { ...devices['Pixel 7'], deviceScaleFactor: 1 };
  const context = await browser.newContext(device);
  try {
    const page = await context.newPage();
    await open(page, options);
    await page.screenshot({ path: file });
  } finally {
    await context.close();
  }
  return file;
}

const USAGE =
  'usage: npm run shots -- </route> [--seed <progress.json>|example] [--out <dir>] [--url <server>] [--stub-tiles]';

runMain(async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      seed: { type: 'string' },
      out: { type: 'string', default: join(CACHE_DIR, 'shots') },
      url: { type: 'string' },
      'stub-tiles': { type: 'boolean', default: false },
    },
  });
  const route = positionals[0];
  if (!route?.startsWith('/')) {
    console.error(USAGE);
    return 2;
  }
  const outDir = resolve(values.out);
  await mkdir(outDir, { recursive: true });
  let seed = values.seed;
  if (seed === 'example') {
    seed = join(outDir, 'example-progress.json');
    await writeMasteredUnitedStates(seed);
  }

  const port = e2ePort(REPO_ROOT, process.env);
  const base = values.url ?? `http://localhost:${port}`;
  let serverLog = '';
  let server: ChildProcess | null = null;
  if (!values.url) {
    server = spawn(join(ROOT, 'node_modules/.bin/vite'), ['--port', String(port), '--strictPort'], {
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    for (const out of [server.stdout, server.stderr])
      out?.on('data', (chunk: Buffer) => (serverLog += chunk.toString()));
  }
  try {
    const deadline = Date.now() + SERVER_WAIT_MS;
    while (!(await serverUp(base))) {
      if (Date.now() > deadline)
        throw new Error(
          `no server answered at ${base} within ${SERVER_WAIT_MS / 1000} s` +
            (serverLog ? `; vite said:\n${serverLog}` : ''),
        );
      await new Promise((done) => setTimeout(done, 500));
    }
    const browser = await chromium.launch();
    try {
      await warm(browser, base);
      const options: Options = { base, route, seed, stubTiles: values['stub-tiles'] };
      for (const name of ['desktop', 'phone'] as const) {
        console.log(
          await shoot(browser, name, options, join(outDir, `${stemOf(route)}-${name}.png`)),
        );
      }
    } finally {
      await browser.close();
    }
  } finally {
    server?.kill('SIGTERM');
  }
  return 0;
});
