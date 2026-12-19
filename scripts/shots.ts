// `npm run shots -- <route> [--seed <progress.json>] [--out <dir>] [--url <server>]`: desktop and
// phone screenshots of one route, so nobody rebuilds the dev server, the seed and the browser by
// hand. Without --url it starts the dev server on this checkout's e2e port and stops it after.
// The EOX imagery is answered by the e2e fixture tile, as in the e2e tests: no network, a flat sea.
// A seed is a progress file in the export format (the e2e builders in e2e/progressFiles.ts write
// them), imported before the app first renders.
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium, devices, type Browser } from '@playwright/test';
import { EOX_ROUTE, FIXTURE_TILE, type Page } from '../e2e/test';
import { globeHooked } from '../e2e/globeHook';
import { startWithProgress } from '../e2e/sessionHelpers';
import { runMain } from './lib/main';
import { CACHE_DIR, REPO_ROOT, ROOT } from './lib/paths';
import { e2ePort } from './e2e-port';

const SERVER_WAIT_MS = 60_000;

/** The screenshots' file stem for a route: `/play/hot-and-cold?seed=3` is `play-hot-and-cold-seed-3`. */
function stemOf(route: string): string {
  return route.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'home';
}

async function serverUp(url: string): Promise<boolean> {
  try {
    return (await fetch(url)).ok;
  } catch {
    return false;
  }
}

async function open(page: Page, base: string, route: string, seed: string | undefined) {
  await page.route(EOX_ROUTE, (r) => r.fulfill({ path: FIXTURE_TILE, contentType: 'image/jpeg' }));
  const url = `${base}${route}`;
  if (seed) await startWithProgress(page, resolve(seed), url);
  else await page.goto(url);
  await globeHooked(page);
}

async function shoot(
  browser: Browser,
  name: 'desktop' | 'phone',
  base: string,
  route: string,
  seed: string | undefined,
  file: string,
) {
  const device =
    name === 'desktop'
      ? devices['Desktop Chrome']
      : { ...devices['Pixel 7'], deviceScaleFactor: 1 };
  const context = await browser.newContext(device);
  try {
    const page = await context.newPage();
    await open(page, base, route, seed);
    await page.screenshot({ path: file });
  } finally {
    await context.close();
  }
  return file;
}

runMain(async () => {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      seed: { type: 'string' },
      out: { type: 'string', default: join(CACHE_DIR, 'shots') },
      url: { type: 'string' },
    },
  });
  const route = positionals[0];
  if (!route?.startsWith('/')) {
    console.error(
      'usage: npm run shots -- </route> [--seed <progress.json>] [--out <dir>] [--url <server>]',
    );
    return 2;
  }
  const outDir = resolve(values.out);
  await mkdir(outDir, { recursive: true });

  const port = e2ePort(REPO_ROOT, process.env);
  const base = values.url ?? `http://localhost:${port}`;
  const server = values.url
    ? null
    : spawn(join(ROOT, 'node_modules/.bin/vite'), ['--port', String(port), '--strictPort'], {
        cwd: ROOT,
        stdio: 'ignore',
      });
  try {
    const deadline = Date.now() + SERVER_WAIT_MS;
    while (!(await serverUp(base))) {
      if (Date.now() > deadline)
        throw new Error(`no server answered at ${base} within ${SERVER_WAIT_MS / 1000} s`);
      await new Promise((done) => setTimeout(done, 500));
    }
    const browser = await chromium.launch();
    try {
      for (const name of ['desktop', 'phone'] as const) {
        console.log(
          await shoot(
            browser,
            name,
            base,
            route,
            values.seed,
            join(outDir, `${stemOf(route)}-${name}.png`),
          ),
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
