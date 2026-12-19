# Tooling contracts (TLG)

The values behind the e2e runner and `npm run verify`.

### TLG-C01 The e2e port
Up: TLG-12

| Name | Value |
|---|---|
| `E2E_PORT_BASE` | 5200 |
| `E2E_PORT_SPAN` | 800 |

With `E2E_PORT` unset, the port is `E2E_PORT_BASE + h mod E2E_PORT_SPAN`, where `h` is the
32-bit FNV-1a hash of the checkout's absolute root path (UTF-8). So ports run 5200–5999, clear of
the dev server's 5173. `e2ePort(root, env)` lives in `scripts/e2e-port.ts`, which
`playwright.config.ts` calls with the folder it sits in.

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
`chromium_headless_shell-<revision>`. `missingBrowser(browsersJson, entries)` returns the
message, or null when the build is there; it lives in `scripts/e2e-preflight.ts`, which
`playwright.config.ts` runs before it defines the web server, throwing the message.
