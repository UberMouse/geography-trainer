# Tooling (TLG)

The spec checker, `npm run spec:check`, and the gate around it, `npm run verify`. The checker's
rules are listed in `spec/README.md`.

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

### TLG-04 verify runs the checker first
Up: PRD-15

```gherkin
Scenario: verify stops on broken tracing
  Given spec:check fails
  When npm run verify runs
  Then it stops before the typecheck
```

### TLG-05 verify:fast leaves out the slow e2e runs
Up: PRD-15

*Why:* the full e2e suite runs every spec on a desktop and a phone browser and takes most of a
verify; iterating needs a quicker check, and the merge gate stays the full one.

```gherkin
Scenario: the fast verify runs the e2e specs on the desktop browser, without the slow journeys
  When npm run verify:fast runs
  Then it runs spec:check, the typecheck, lint and the unit tests as npm run verify does
    And then npm run test:e2e:fast instead of npm run test:e2e
    And test:e2e:fast runs only the desktop project, leaving out the tests tagged @slow
```

### TLG-06 A tree that passed is not verified again
Up: PRD-15

```gherkin
Scenario: a clean tree that already passed is skipped
  Given npm run verify passed on a clean working tree
  When npm run verify or npm run verify:fast runs again on the same tree
  Then it runs no check and exits 0, saying the tree already passed

Scenario: a fast pass does not stand in for the full verify
  Given only npm run verify:fast passed on a clean working tree
  When npm run verify runs on the same tree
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
