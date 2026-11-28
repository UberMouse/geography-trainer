import { defineConfig, devices } from '@playwright/test';

// A dedicated port, never the dev server's 5173, and never reused: another
// worktree's server on the same port would otherwise run the specs against the wrong app.
const port = Number(process.env.E2E_PORT ?? 5199);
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
  // A run holds one build slot (scripts/slot.sh), so it stays a bounded load on the machine;
  // its browsers inherit that slot instead of each taking their own. Every test goes to the next
  // free worker, whichever file it is in (TLG-10).
  fullyParallel: true,
  workers: 4,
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
