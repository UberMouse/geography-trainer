import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, devices } from '@playwright/test';
import { e2eRetries } from './scripts/e2e-flaky-reporter';
import { browserCheck } from './scripts/e2e-preflight';
import { e2ePort } from './scripts/e2e-port';

// Stop before anything builds when the Nix browsers lack the build this Playwright expects (TLG-14).
// Vitest imports this config too (e2e-projects.spec.ts) and never launches a browser: no check there.
if (!process.env.VITEST)
  browserCheck(
  process.env,
  // browsers.json is not in playwright-core's exports map, so it is read beside its package.json.
  () =>
    JSON.parse(
      readFileSync(
        join(dirname(createRequire(import.meta.url).resolve('playwright-core/package.json')), 'browsers.json'),
        'utf8',
      ),
    ) as unknown,
  (dir) => readdirSync(dir),
  () => join(dirname(createRequire(import.meta.url).resolve('playwright-core/package.json')), '.local-browsers'),
  );

// A port of this checkout's own (TLG-12), never the dev server's 5173: worktrees run side by
// side, and another checkout's server on the same port would run the specs against the wrong app.
const port = e2ePort(dirname(fileURLToPath(import.meta.url)), process.env);
const baseURL = `http://localhost:${port}`;

// The specs run against a development-mode bundle (`import.meta.env.DEV` stays true, so the test
// hooks and the playground are in it) served by `vite preview`. A fresh browser context per test
// loads that one bundle instead of the dev server transforming and serving hundreds of modules
// (about 10% off a run when measured), and the run has no dependency re-optimisation reload.
// The build takes seconds. `E2E_SERVER=dev` runs the specs against the dev server instead.
const outDir = '.cache/e2e-dist';
const server =
  process.env.E2E_SERVER === 'dev'
    ? `npm run dev -- --port ${port} --strictPort`
    : `NODE_ENV=development vite build --mode development --outDir ${outDir} --emptyOutDir --logLevel warn` +
      ` && vite preview --outDir ${outDir} --port ${port} --strictPort`;

export default defineConfig({
  testDir: 'e2e',
  // Every test goes to the next free worker, whichever file it is in (TLG-10).
  fullyParallel: true,
  // A run holds one build slot (scripts/slot.sh), so it stays a bounded load on the machine;
  // its browsers inherit that slot instead of each taking their own.
  workers: 4,
  // No retry unless E2E_RETRIES says so; verify's e2e step sets 1 (TLG-15).
  retries: e2eRetries(process.env),
  // The list reporter is Playwright's default outside CI; keep it, and add the flaky-test file when asked for.
  reporter: process.env.E2E_FLAKY_FILE
    ? [
        ['list'],
        ['./scripts/e2e-flaky-reporter.ts', { file: process.env.E2E_FLAKY_FILE, root: dirname(fileURLToPath(import.meta.url)) }],
      ]
    : 'list',
  use: { baseURL },
  webServer: {
    command: server,
    url: baseURL,
    // The bundle builds before the server starts: allow for that on a busy machine.
    timeout: 180_000,
    reuseExistingServer: false,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // The phone project runs the tests about touch and the phone layout (TLG-09), at a device
    // scale factor of 1 so the software WebGL globe renders fewer pixels.
    {
      name: 'mobile',
      grep: /@mobile/,
      use: { ...devices['Pixel 7'], defaultBrowserType: 'chromium', deviceScaleFactor: 1 },
    },
  ],
});
