# Tooling (TLG)

The spec checker, `npm run spec:check`, the gate around it, `npm run verify`, and the e2e runner.
The checker's rules are listed in `spec/README.md`.

### TLG-01 The checker reads the spec's tiers
Up: PRD-15

```gherkin
Scenario: entries are read from the three tiers
  Given spec/00-product.md, spec/features/*.md and spec/contracts/*.md
  When spec:check runs
  Then every heading that starts with an ID is an entry of its file's tier
    And each entry's Up: and Verified: lines and its gherkin block are read
    And spec/README.md and other files under spec/ are not read as entries
```

### TLG-02 The checker reads every test's title
Up: PRD-15

```gherkin
Scenario: tests are found with the describe titles around them
  Given the spec files under src/, scripts/ and e2e/
  When spec:check runs
  Then every Vitest and Playwright test is found with its describe titles
    And an ID in square brackets in any of those titles is cited by the test
    And hooks, test steps and in-body skips are not counted as tests
```

### TLG-03 The checker fails on broken tracing
Up: PRD-15

```gherkin
Scenario: a spec and tests that trace to each other pass
  Given every entry is linked up a tier and tested or marked Verified:
    And every test cites an ID that exists
  When spec:check runs
  Then it exits 0 and prints the counts

Scenario: broken tracing fails
  Given an untested entry, a test citing an unknown ID, an untagged test,
    a broken Up: link, a duplicate ID or an L1 entry without a scenario
  When spec:check runs
  Then it lists each problem with its file and line
    And it exits 1
```

### TLG-16 The checker keeps IDs and entries in their shape
Up: PRD-15

*Why:* an ID filed under another area's prefix, a retired ID used again for something new, or a
note left after a scenario all read as the spec's meaning and mislead; none of them broke tracing,
so nothing caught them.

```gherkin
Scenario: an ID's prefix is its file's
  Given a spec file whose title names its prefix in brackets, such as "# Session (SES)"
  When an entry in it has an ID with another prefix, or the title names none
  Then spec:check reports it with its file and line, and exits 1

Scenario: a retired ID is never used again
  Given spec/README.md lists an ID as retired
  When an entry has that ID, or a test cites it
  Then spec:check reports it with its file and line, and exits 1

Scenario: an L1 entry's prose comes before its scenarios
  Given an L1 entry with text other than blank lines after its first gherkin block, outside
    another gherkin block
  When spec:check runs
  Then it reports the entry with its file and line, and exits 1
```

### TLG-04 verify runs the checker first
Up: PRD-15

```gherkin
Scenario: verify stops on broken tracing
  Given spec:check fails
  When npm run verify runs
  Then it stops before the typecheck
```

### TLG-05 verify:fast runs the smoke e2e tests
Up: PRD-15

*Why:* the whole e2e suite takes most of a verify. Between tasks a quick check is enough: every
other check, and a few e2e tests that show the app still starts and works end to end.

```gherkin
Scenario: the fast verify runs only the smoke e2e tests
  When npm run verify:fast runs
  Then it runs spec:check, the typecheck, lint and the unit tests as npm run verify does
    And then npm run test:e2e:smoke, which runs only the tests tagged @smoke
```

### TLG-06 A tree that passed is not verified again
Up: PRD-15

A wider verify covers a narrower one: `verify:full` covers `verify` and `verify:fast`, and
`verify` covers `verify:fast`. A `verify` pass counts only against the same merge-base with
`main`, as the e2e tests it ran were picked by the diff from there (TLG-08).

```gherkin
Scenario: a clean tree that already passed is skipped
  Given npm run verify:full passed on a clean working tree
  When npm run verify:full, npm run verify or npm run verify:fast runs again on the same tree
  Then it runs no check and exits 0, saying the tree already passed

Scenario: a narrower pass does not stand in for a wider verify
  Given only npm run verify:fast passed on a clean working tree
  When npm run verify runs on the same tree
  Then it runs every check

Scenario: a verify pass is for the merge-base it was compared with
  Given npm run verify passed on a clean working tree
  When npm run verify runs again on the same tree, with a different merge-base with main
  Then it runs every check

Scenario: an uncommitted or forced run is never skipped
  Given the working tree has modified, staged or untracked files, or --force is given
  When npm run verify runs
  Then it runs every check, and a pass on a dirty tree is not remembered
```

### TLG-07 verify waits for one build slot
Up: PRD-15

```gherkin
Scenario: the whole run takes one slot of the machine's build semaphore
  When npm run verify runs
  Then it waits for one build slot before its first check
    And its checks run one at a time inside that slot, none waiting for another
```

### TLG-08 verify runs the e2e tests for the change
Up: PRD-15

The change is the diff from the branch's merge-base with `main` to the working tree, untracked
files included. Shared code is what every page runs on: `src/maps/`, `src/storage/`,
`src/components/`, `src/data/`, `src/App.tsx`, `src/main.tsx`, `src/index.css`, `public/` (the
data files among it), `index.html`, `vite.config.ts`, `playwright.config.ts`,
`scripts/e2e-config.ts`, `package.json`, `package-lock.json`, the `tsconfig*.json` files, and any
file under `e2e/` that is not a spec (helpers, fixtures).

*Why* a change to `src/` with no spec edit runs everything: it is a refactor, or a fix whose tests
cite IDs it does not touch, so no ID names the e2e tests it could break.

```gherkin
Scenario: a change outside the shared code runs the e2e tests it names
  Given the change touches no shared code
  When npm run verify runs
  Then its e2e step runs the tests tagged @smoke
    And every test citing the ID of a spec entry the change adds or edits
    And every test citing an ID that a test in an e2e spec file the change adds or edits cites

Scenario: a change to shared code runs the whole suite
  Given the change touches shared code
  When npm run verify runs
  Then its e2e step runs the whole suite

Scenario: a change to the app that edits no spec runs the whole suite
  Given the change touches a file under src/ that is not a unit spec (*.spec.ts or *.spec.tsx)
    And it touches no spec file with entries (spec/README.md has none)
  When npm run verify runs
  Then its e2e step runs the whole suite

Scenario: verify:full always runs the whole suite
  When npm run verify:full runs
  Then its e2e step is npm run test:e2e, the whole suite
```

### TLG-09 The phone project runs the @mobile tests
Up: PRD-15

*Why:* most specs behave the same on a phone; the ones about touch and the phone layout are the
ones the phone project is for. Its scale factor is 1 because the globe renders on software WebGL:
the Pixel 7's own 2.625 (capped at 2 by the globe) draws about four times the pixels per frame, and
no test reads the device pixel ratio (the cap is unit-tested, GLB-C08).

```gherkin
Scenario: the e2e projects
  When the e2e suite runs
  Then the desktop project runs every test
    And the mobile project (a Pixel 7, at a device scale factor of 1) runs only the tests tagged @mobile
    And every test that checks something only on a phone is tagged @mobile:
      one that skips unless isMobile, or branches on isMobile with if, && or ?
```

### TLG-10 The e2e tests are spread across workers one by one
Up: PRD-15

*Why:* spread file by file, the file with the most slow tests runs alone at the end while the
other workers sit idle.

```gherkin
Scenario: tests of one file run on several workers at once
  When the e2e suite runs on its 4 workers
  Then each test is handed to the next free worker, whichever file it is in
    And no test relies on another test of its file having run before it
```

### TLG-11 Tests that never look at the globe run without WebGL
Up: PRD-15

*Why:* every page load starts the globe on software WebGL, a few seconds each, and a test of a
form, a link or a number pays that for nothing. The app without WebGL is GLB-05.

```gherkin
Scenario: a test tagged @nogl runs with WebGL off
  Given an e2e test tagged @nogl
  When it runs
  Then its browser has no WebGL, as in GLB-05
    And its pages show the globe's no-WebGL message instead of starting the globe

Scenario: only tests that never look at the globe are tagged @nogl
  When the e2e suite is checked
  Then no test tagged @nogl reads the globe's test hook, waits for the globe or taps it
    And none answers a question with the helper that can tap the globe
    And none checks the layout: sideways scrolling, a size or a position
    And none is tagged @smoke
```

### TLG-12 Each checkout's e2e run serves on its own port
Up: PRD-15

*Why:* worktrees verify side by side, and a fixed port let the second run die at once on "port
already used".

```gherkin
Scenario: the port follows the checkout
  Given E2E_PORT is not set
  When the e2e suite runs in a checkout
  Then its server listens on a port worked out from the checkout's root folder
    And the same checkout always gets the same port
    And two checkouts at different folders get different ports, except by a rare collision

Scenario: E2E_PORT wins
  Given E2E_PORT is set
  When the e2e suite runs
  Then its server listens on that port
```

### TLG-13 verify waits for a quieter machine before its e2e step
Up: PRD-15

*Why:* other builds on the machine slow the software-WebGL globe until e2e waits time out, so a
loaded machine fails tests that pass on a quiet one.

```gherkin
Scenario: a busy machine holds the e2e step back
  Given the machine's one-minute load average is at or above the limit
  When npm run verify reaches its e2e step
  Then it logs a [verify] line saying it is waiting for the load, and the load it read
    And it starts the e2e step once the load is below the limit

Scenario: the wait is bounded
  Given the load stays at or above the limit
  When verify has waited the longest wait
  Then it logs that it is going ahead anyway and runs the e2e step

Scenario: no load reading, no wait
  Given the load average cannot be read (no /proc/loadavg)
  When npm run verify reaches its e2e step
  Then it runs the e2e step at once
```

### TLG-14 The e2e run stops early when its browser is missing
Up: PRD-15

*Why:* the browsers come from Nix (PLAYWRIGHT_BROWSERS_PATH), and a Playwright version that
expects another browser build failed every test only after the bundle had built.

```gherkin
Scenario: a missing browser build is named before anything builds
  Given PLAYWRIGHT_BROWSERS_PATH names a folder
    And it holds no Chromium headless shell of the build the installed Playwright expects
  When an e2e script runs
  Then it stops before the bundle builds
    And it says which build it expected, which builds the folder has, and that the Playwright
      version and the Nix browsers must match

Scenario: no browsers path, no check
  Given PLAYWRIGHT_BROWSERS_PATH is not set
  When an e2e script runs
  Then Playwright finds its own browsers, as without the check

Scenario: the path 0 names Playwright's own folder
  Given PLAYWRIGHT_BROWSERS_PATH is 0
  When an e2e script runs
  Then the check looks in the .local-browsers folder of the installed Playwright, as Playwright does

Scenario: the unit tests never run the check
  Given the Playwright config is loaded by the unit tests
  When PLAYWRIGHT_BROWSERS_PATH names a folder without the expected build
  Then loading it does not fail, because only an e2e script launches a browser
```

### TLG-15 verify retries a failed e2e test once and names it
Up: PRD-15

*Why:* under load a single e2e timeout failed a whole verify, and rerunning it cost the full
e2e step again; a retry keeps the gate cheap, and naming the test keeps the flake visible.

```gherkin
Scenario: a test that passes on its retry passes the gate, named as flaky
  Given an e2e test fails during verify's e2e step
    And it passes when run again
  When the e2e step ends
  Then the step passes
    And verify logs a [verify] line naming each such test as flaky, by file, line and title

Scenario: a test that fails twice fails the gate
  Given an e2e test fails during verify's e2e step, and fails again when run again
  When the e2e step ends
  Then the step fails, as without the retry

Scenario: no retry outside verify
  Given an e2e script is run by itself (npm run test:e2e, test:e2e:smoke or test:e2e:changed)
  When a test fails
  Then it is not run again
```
