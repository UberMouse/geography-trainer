import { defineConfig, devices } from '@playwright/test';
import { e2eRetries } from './e2e-flaky-reporter';
import { e2ePort } from './e2e-port';
import { REPO_ROOT } from './lib/paths';

type Env = Record<string, string | undefined>;

/**
 * The Playwright config (TLG-C03): playwright.config.ts runs the browser check, then exports this.
 * It lives here so the unit specs import it without the check running.
 */
export function e2eConfig(env: Env) {
  // A port of this checkout's own (TLG-12), never the dev server's 5173: worktrees run side by
  // side, and another checkout's server on the same port would run the specs against the wrong app.
  const port = e2ePort(REPO_ROOT, env);
  const baseURL = `http://localhost:${port}`;

  // The specs run against a development-mode bundle (`import.meta.env.DEV` stays true, so the test
  // hooks and the playground are in it) served by `vite preview`. A fresh browser context per test
  // loads that one bundle instead of the dev server transforming and serving hundreds of modules
  // (about 10% off a run when measured), and the run has no dependency re-optimisation reload.
  // The build takes seconds. `E2E_SERVER=dev` runs the specs against the dev server instead.
  const outDir = '.cache/e2e-dist';
  const server =
    env.E2E_SERVER === 'dev'
      ? `npm run dev -- --port ${port} --strictPort`
      : `NODE_ENV=development vite build --mode development --outDir ${outDir} --emptyOutDir --logLevel warn` +
        ` && vite preview --outDir ${outDir} --port ${port} --strictPort`;

  return defineConfig({
    testDir: 'e2e',
    // Every test goes to the next free worker, whichever file it is in (TLG-10).
    fullyParallel: true,
    // A run holds one build slot (scripts/slot.sh), so it stays a bounded load on the machine;
    // its browsers inherit that slot instead of each taking their own.
    workers: 4,
    // No retry unless E2E_RETRIES says so; verify's e2e step sets 1 (TLG-15).
    retries: e2eRetries(env),
    // The list reporter is Playwright's default outside CI; keep it, and add the flaky-test file when asked for.
    reporter: env.E2E_FLAKY_FILE
      ? [
          ['list'],
          ['./scripts/e2e-flaky-reporter.ts', { file: env.E2E_FLAKY_FILE, root: REPO_ROOT }],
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
}
