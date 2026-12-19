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
3. `state.json.phase` is only `implement` or `done`; the steps of the table are found from git
   (§Resuming). Continue from the first task that is not `done`. Once task code is on the branch,
   do not rebase unprompted: report the behind-count.
4. Find the step from the table, then do it. Stay a conductor: you never edit `src/`,
   `scripts/` or `public/data/` for a task or a finding, only `spec/`; every `Agent` call passes
   `model`; every dispatch uses `references/dispatch-templates.md`.

## Phases, in order

| Phase | Needs from state.json | Gate before the next | Full rules |
|---|---|---|---|
| 0 Intake | `standingInstructions`; writes `criteria` after the cold read | spec edit written (in the tree or already committed), `criteria` saved | §0 |
| 1 Setup | writes `base` (once), `phase implement`, `branch`, `implModel`, `reviewModel`, `invariants`, `tasks[]` | preflight (clean tree, rebase only while no task code is on the branch) before the `docs(spec): …` commit, which is the branch's first and has no code; then a green baseline: `npm run verify` exits 0, or, with a spec edit in, `npm run spec:check` showing only "not cited by any test" / "unknown ID" errors for the IDs the edit touches, and `scripts/verify.sh --no-spec-check` exits 0 | §1 |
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
- Update `state.json` on every task transition. Every background agent goes into the `inFlight`
  list (`state inflight add agent <id> <what>`) and comes out when its notification arrives:
  `idle-compact` only compacts an idle conductor while something is listed there.
