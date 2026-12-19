# sdd-loop card: carrying on after a compaction, a resume or a handoff

One screen. It says where you are and what to do next; the rules live in `SKILL.md` (section
numbers below). Read this first, then open `SKILL.md` only at the section of the step you are on,
never the whole file. It changes no rule.

## First, every time

1. `Read` `.durable-state/state.json`: `inFlight`, `standingInstructions` (the user's words, they
   still bind), `criteria` (the spec the reviews check), `tasks[]`, `base`, `branch`, `implModel`,
   `reviewModel`, `screenshots`.
2. `git status --short` (must be empty) and `git log --oneline "$BASE"..HEAD`: git on disk is the
   state. Run the §1 preflight.
3. Find the phase from the table, then do its step. Stay a conductor: you never edit `src/`,
   `scripts/` or `public/data/` for a task or a finding, only `spec/`; every `Agent` call passes
   `model`; every dispatch uses `references/dispatch-templates.md`.

## Phases, in order

| Phase | Needs from state.json | Gate before the next | Full rules |
|---|---|---|---|
| 0 Intake | `standingInstructions`; writes `criteria` after the cold read | the `docs(spec): …` commit is the branch's first; `criteria` saved | §0 |
| 1 Setup | writes `base`, `branch`, `implModel`, `reviewModel` | clean tree, `npm run verify` exits 0 before any dispatch | §1 |
| 2 Split | `tasks[]` (title, `kind`, criteria slice, files) | each task independently reviewable | §2 |
| 3 Loop, per task, strictly in order | the task's `status`, `commit`, `spec`/`code` verdicts, `fixRounds`, `agentInFlight`, `deferredMinors` | implementer committed, both reviewers (same commit, one message) have no open Critical/Important, task `done`, next implementer dispatched in the same turn | §3 |
| 4 Verify | all tasks `done` | `npm run verify:fast` exits 0 | §4 |
| 5 Branch review | `deferredMinors`, writes `screenshots` | `code-review high <branch>` adjudicated, `fix(review): …` groups committed one agent at a time, `npm run verify` exits 0, screenshots looked at | §5 |
| 6 Ship | `screenshots`, `notes`, verdicts for the report | local `main` fast-forwarded to the branch, report given, `phase: "done"` | §6 |

## Where the tail stopped (all tasks `done`)

- `git merge-base --is-ancestor "$BRANCH" main` succeeds: §6 ran. Give the report if no `notes`
  entry says it was given, then write `phase: "done"`.
- A staged, uncommitted diff: a §5 fix group stopped mid-review. Review it and commit it first
  (§5 step 3).
- Otherwise re-run §4, then §5 from the start; both are safe to repeat.

## Mid-task

- An agent in `inFlight`/`agentInFlight` that died on an API error: `git status --short` and
  `git log -1`. Edits left: `SendMessage` the same agent. None: re-dispatch from the template.
- Only one agent edits the tree at a time. Reviewers never modify it.
- Update `state.json` on every task transition, and keep `inFlight` true: `idle-compact` only
  compacts while something is listed there.
