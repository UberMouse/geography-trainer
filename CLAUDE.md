# Geography Trainer

A public web app that trains the skill maptap.gg tests: given a place name, tap it on a bare
globe. It teaches countries, then a country's regions, then the cities and landmarks in them,
with spaced repetition (FSRS) and a placement test.

**`spec/` says what the app does, and it is the source of truth** (`spec/README.md` has the
format). It has three tiers: `00-product.md` (L0, what the product promises),
`features/<area>.md` (L1, Given/When/Then scenarios) and `contracts/<area>.md` (L2, module
contracts, data formats and every constant's value). Behaviour changes start as a spec edit.
`docs/history/plan.md` is the original plan, kept as the record of past decisions. Where it and
the spec disagree, the spec wins.

## Stack

Vite + React + TypeScript, one npm package, static site, no backend. Progress lives in the
browser (IndexedDB via Dexie) with JSON export/import. The map is one MapLibre globe (globe
projection, EOX Sentinel-2 cloudless imagery) shared by every screen; boundaries are topojson, and
d3-geo does the spherical maths. The UI is Mantine components. Unit tests are Vitest; e2e tests
are Playwright.

## Commands

These scripts are the contract every skill and agent relies on: keep their names.

| Script | Does |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run build` | production build into `dist/` |
| `npm run build:pages` | the GitHub Pages build: `build` under the `/geography-trainer/` base, plus a `404.html` copy (the deploy workflow runs it) |
| `npm run typecheck` | `tsc --noEmit` over the app, the scripts and the specs (incremental, cached in `.cache/tsc/`) |
| `npm run lint` | eslint over the repo, with type information for the TypeScript files, then `prettier --check` over the same files (`scripts/lint.sh`; Markdown, `docs/` and the generated data are not formatted; never `--fix` in a check; no cache: with type-aware rules, an edit to one file can fail another) |
| `npm run format` | `prettier --write .`: fixes what `lint`'s Prettier check reports |
| `npm test` | `vitest run`, every unit spec |
| `npm run test:e2e` | `playwright test`, the whole suite: every test on desktop, the `@mobile` ones on a Pixel 7 (it builds a dev-mode bundle into `.cache/e2e-dist/` and serves it; `E2E_SERVER=dev` uses the dev server) |
| `npm run test:e2e:smoke` | the `@smoke` e2e tests only |
| `npm run test:e2e:changed` | the e2e tests the change needs: `@smoke`, plus the tests citing the spec entries and e2e specs the diff from `main` touches; the whole suite when it touches shared code (`scripts/e2e-changed/select.ts` lists it) |
| `npm run spec:check` | every spec entry is linked and tested (or `Verified:`), and every test cites a spec ID that exists |
| `npm run verify` | the merge gate: spec:check, typecheck, lint, test, then test:e2e:changed, stopping at the first failure, in one build slot. Skipped when this exact clean tree already passed (`--force` reruns) |
| `npm run verify:fast` | verify with test:e2e:smoke as its e2e step: between tasks, never the merge gate |
| `npm run verify:full` | verify with the whole e2e suite (test:e2e) |
| `npm run shots -- </route> [--seed <progress.json>\|example] [--out <dir>] [--url <server>] [--stub-tiles]` | desktop and phone PNGs of one route (default `.cache/shots/`), once the globe is ready, with real EOX imagery (`--stub-tiles`: the flat e2e tile, offline). Starts the dev server on the e2e port unless `--url`; `--seed` imports a progress file first, `example` writes one (United States mastered) |
| `npm run build:data` | regenerate `public/data/` from maptap's list (network; rarely run) |
| `npm run build:facts` | regenerate `public/facts/` (flags, capitals, currencies, languages, Factbook economy) from Wikidata, Commons and the Factbook archive (network; rarely run) |

Filtered runs: `npm test -- <paths>`, `npm run test:e2e -- <spec> --grep '<name>'`,
`npm run lint -- <files>`.

Most of a verify is the e2e suite: every page load starts MapLibre's globe on software WebGL
(the machine has no GPU), a few seconds each. So the gates run only what they need. Tag an
e2e test `{ tag: '@mobile' }` when it is about touch or the phone layout (a test that skips
unless `isMobile` must be; a unit spec checks it), and `'@smoke'` only for the few that show
the app starts and works end to end. `scripts/verify.sh` remembers a passing clean tree by its hash in
`<git common dir>/verify-pass/`, shared by every worktree, so verifying the same tree again costs
nothing (a `verify` pass counts only for the merge-base with `main` it was compared with). Its log lines match
`^\[verify\]`.

The heavy scripts (build, typecheck, lint, test, test:e2e, build:data, build:facts, verify) wait
for a slot from the machine-wide build semaphore (`kx-build-slot`, from the user's dotfiles) via `scripts/slot.sh`,
which just runs the command where `kx-build-slot` isn't installed (CI). Vitest and Playwright
are capped at 4 workers each. So run checks through these npm scripts, never bare
`npx vitest`/`npx playwright`/`npx eslint`/`npx tsc`, which would skip the queue. A wait
before output starts is a queued job, not a hang. `verify` takes one slot for its whole run,
and the steps inside it pass straight through instead of queueing again.

## Running commands

Past sessions lost the most time here, so these are rules, not tips:

- **One plain command per Bash call in a worktree session.** The harness's worktree guard refuses
  a call it can't read: a `for`/`while` loop around git, `$(…)` feeding git, a heredoc
  (`python3 - <<EOF`), or `cmd && git …`. Edit files with the Edit/Write tools; put a multi-line
  script in `$CLAUDE_JOB_DIR/tmp/<name>.py` and run `python3 -I <file>`. Never `git -C <main
  checkout>` from a worktree session: `ExitWorktree` first.
- **Long checks (verify, the e2e suite) can outrun the Bash tool's 10-minute cap.** Give them
  `timeout: 600000`. A run that goes past it, or that you start with `run_in_background`, ends
  with a notification: wait for it, or watch the output with Monitor and an until-loop (load
  it with `ToolSearch select:Monitor`). Never poll with `sleep N; cat` or `tail` loops.
- **Dev and preview servers** start with `run_in_background` and stop with TaskStop. Never
  `pkill -f <pattern>`: the pattern matches the calling shell and kills it.
- **e2e ports and load.** Each checkout serves its e2e run on its own port, derived from its path
  (TLG-12); `E2E_PORT` overrides it. `verify` waits for the machine's load to drop before its e2e
  step (TLG-13): a `[verify] waiting for load` line is a wait, not a hang. An e2e run that stops
  at once naming a Chromium build means `@playwright/test` and the Nix browsers disagree
  (TLG-14).

## Layout and rules

- `src/engine/` is pure TypeScript: curriculum, FSRS scheduling, grading, placement, session
  building. **It imports nothing from React, the DOM, `src/storage` or `src/maps`**, and takes
  time (`now`) and randomness as arguments, so every spec is deterministic. All learning logic
  lives here and is unit-tested.
- `src/storage/` is the only code that touches IndexedDB. A schema change bumps the Dexie
  version with a migration, and export/import round-trips every progress field (progress,
  answers, finished placement tests). Device settings such as the daily new-item limit stay
  out of the export file on purpose: an import leaves them as they are.
- `src/maps/` holds the globe, its layers and `geo.ts` (the spherical maths); `src/exercises/`
  the three exercise types (L1 multiple choice, L2 tap with borders, L3 tap on the bare globe);
  `src/pages/` the screens.
- `src/facts/` is the fact card (reveal and Progress pages); `scripts/build-facts/` generates the
  `public/facts/` it reads, from Wikidata, Commons and the Factbook archive, and shares its HTTP,
  publish and Natural Earth code with `scripts/build-data/`.
- `scripts/build-data/` generates `public/data/` from `https://maptap.gg/data/master_locations_v2.js`.
  **Never `eval`, `require` or `import` maptap's file**: slice out the JSON array literal and
  `JSON.parse` it. The generated `public/data/` and `public/facts/` are committed, so the site
  build never fetches. Regenerated data is its own commit (`data(<scope>): …`), never mixed
  with logic.
- The place list is maptap's, used with permission: the Credits page says "Place list courtesy
  of MapTap.gg" and credits Natural Earth for boundaries. Keep both.
- maptap's score for a tap is `round(100 · exp(-3.5 · km / 16250))`, or 100 inside the target's
  polygon. Show it for familiarity; schedule on raw km (see `spec/features/grading.md`).
- **Every test traces to the spec.** Its title, or a `describe` title around it, cites the
  ID(s) it verifies in square brackets (`it('[SES-03] …')`). A constant's value lives in its L2
  contract entry, and a test citing that entry pins the code to it. To change a number, edit
  the spec first.
- The layout works at phone width (a 16px side gutter, no horizontal scroll) and with touch:
  drag to rotate, pinch to zoom.

## Architecture: functional core, imperative shell

Pure logic has no side effects; I/O, state, timers and external APIs live in the shell. The core
never calls the shell: the shell drives the core.

- **Core:** `src/engine/` (lint-enforced), each page's `*View.ts`, the map maths (`geo.ts`,
  `camera.ts`, `hold.ts`, `hover.ts`), the data scripts' build stages (`build-data/build.ts`,
  `build-facts/build.ts`).
- **Shell:** the `.tsx` pages and components, `src/storage/`, `Globe.tsx`, the script entry points.
- **For new work:** logic a test should pin goes in the engine or a `*View.ts` with a unit spec; a
  `.tsx` file only wires state, effects and events to it.

## How work gets done here

Each change is one `/sdd-loop` run (`.claude/skills/sdd-loop/`), and it starts from the spec.
The user either edits `spec/` themselves or describes the change, in which case the conductor
drafts the spec edit at intake. The scenarios and contract entries the edit adds, changes or
retires are the acceptance criteria. The edit lands as the branch's first commit
(`docs(spec): …`), the tests that land cite its IDs, and `spec:check` keeps spec and tests
traced. A refactor changes no file under `spec/`. The run keeps durable state in `.durable-state/state.json`
(`.claude/skills/durable-state/`); the `idle-compact` mod (`.claude/skills/idle-compact/`)
auto-compacts an idle conductor while its subagents work.

Worktrees are made by the `WorktreeCreate` hook (`.claude/hooks/worktree-create.sh`), which
replaces Claude Code's own `git worktree add`, keeping the same path, branch and
`worktree.baseRef` handling. It returns at once and installs `node_modules` in the background
(`worktree-setup.sh`). The install hardlink-copies `node_modules` from a checkout with an
identical `package-lock.json`, or falls back to `npm ci`. So don't edit files inside
`node_modules` in place. Every npm script that needs `node_modules` waits for that install
through `scripts/await-setup.sh`: `slot.sh` calls it, and `dev` and `spec:check` wrap their
command in it. A "waiting for this worktree's node_modules install" line is a queued install,
not a hang. The install's log is `<git dir>/worktree-setup/log`.
With the hook in place, Claude Code no longer cleans up subagent worktrees, so
`worktree-cleanup.sh` does, on `SubagentStop` and at session start. It removes a finished
agent's `agent-*` worktree and branch only when they hold nothing: no modified or untracked
files, and no commit missing from every other branch. `WorktreeRemove`
(`worktree-remove.sh`) removes only a clean worktree, and deletes its branch only once the
branch is merged. Their log lines match `\[worktree-setup\]`.

Selftests for that tooling:

```bash
python3 -I .claude/skills/durable-state/scripts/state_selftest.py
bash .claude/hooks/durable-state-resume.selftest.sh
bash .claude/hooks/worktree-hooks.selftest.sh
claude plugin test .claude/skills/idle-compact
```

## Git

- `main` is the default branch. Work happens on a feature branch in a worktree.
- The agent merges its own finished work: once a branch is reviewed and `npm run verify` passes
  on it, fast-forward local `main` to it (`git merge --ff-only <branch>` from the main checkout)
  and carry on with the next step. Never merge red or unreviewed work, never force-push, and
  never rewrite `main`'s history.
- Commit subjects are `<type>(<scope>): <what>` (`feat`, `fix`, `refactor`, `test`, `chore`,
  `docs`, `data`). A `refactor` commit changes no behaviour and says `No behaviour change.`
