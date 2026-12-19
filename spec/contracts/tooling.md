# Tooling contracts (TLG)

The values behind the spec checker, the e2e runner and `npm run verify`.

### TLG-C05 The file prefix and the retired IDs
Up: TLG-16

A spec file's prefix is the first word inside the brackets of its first `# ` heading: `SES` in
`# Session (SES)`, `PRD` in `00-product.md`'s `# Geography Trainer: product (PRD)`. The retired IDs are
the list items under the `## Retired IDs` heading of `spec/README.md`, each starting with the ID
in backticks: ``- `GLB-12` — merged into GLB-11``. An ID in that list that is also an entry is
an error, as is a test citing one.

### TLG-C01 The e2e port
Up: TLG-12

| Name | Value |
|---|---|
| `E2E_PORT_BASE` | 5200 |
| `E2E_PORT_SPAN` | 800 |

With `E2E_PORT` unset, the port is `E2E_PORT_BASE + h mod E2E_PORT_SPAN`, where `h` is the
32-bit FNV-1a hash of the checkout's absolute root path (UTF-8). So ports run 5200–5999, clear of
the dev server's 5173. `e2ePort(root, env)` lives in `scripts/e2e-port.ts`, which
`scripts/e2e-config.ts` calls with the repo root.

### TLG-C02 The load wait
Up: TLG-13

| Name | Value |
|---|---|
| `VERIFY_MAX_LOAD` | 10 (the one-minute load average must be below it) |
| `VERIFY_LOAD_POLL_S` | 15 (seconds between readings) |
| `VERIFY_LOAD_MAX_WAIT_S` | 900 (seconds before it goes ahead anyway) |

The load is the first field of `/proc/loadavg`. Each value can be overridden by the environment
variable of the same name. Lives in `scripts/verify.sh`.

### TLG-C03 The browser check
Up: TLG-14

The expected build is the `revision` of the `chromium-headless-shell` entry in
`playwright-core/browsers.json`, as installed. The folder has it when it holds
`chromium_headless_shell-<revision>`. The folder is `PLAYWRIGHT_BROWSERS_PATH`, as Playwright
resolves it: a relative value against `INIT_CWD` (the directory npm was run from) when npm set it,
else the working directory; and `0` means the `.local-browsers` folder beside playwright-core's
`package.json`. `missingBrowser(browsersJson, entries)` returns the message, or null when the
build is there; it lives in `scripts/e2e-preflight.ts`, with `checkInstalledBrowser(env)`, which
wires the check to the installed playwright-core and throws the message. `playwright.config.ts`
runs it, then exports the config that `e2eConfig(env)` in `scripts/e2e-config.ts` builds. The unit
specs read the config from `e2eConfig`, so the check never runs under Vitest and no environment
variable can skip it.

### TLG-C04 The e2e retry
Up: TLG-15

| Name | Value |
|---|---|
| `E2E_RETRIES` | 0 (Playwright's `retries`); verify's e2e step sets it to 1 |

`playwright.config.ts` reads `E2E_RETRIES` (a non-negative integer; anything else is 0). When
`E2E_FLAKY_FILE` is set, a reporter in `scripts/e2e-flaky-reporter.ts` writes there one line
per test whose outcome was flaky, `<file>:<line> <title>`, the file relative to the repo root.
verify sets both for its e2e step and, when the file has lines, logs
`[verify] flaky (passed on retry): <line>; <line>` after the step.
