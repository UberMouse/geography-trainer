#!/usr/bin/env bash
# verify.sh [--fast] [--force] -- the repo's whole gate: spec:check, typecheck, lint, unit tests,
# e2e, stopping at the first failure. `npm run verify` is this; `npm run verify:fast` is --fast.
#
# --fast   the e2e step is `test:e2e:fast` (desktop project only, no `@slow` journeys) instead of
#          the whole suite on desktop and mobile. For iterating; the merge gate is the full run.
# --force  run even when the tree already passed (VERIFY_FORCE=1 does the same).
# --no-spec-check  leave spec:check out: the green baseline while a spec edit, not yet tested,
#          is in the tree (sdd-loop's preflight). Such a run is never remembered.
#
# A PASS IS REMEMBERED BY TREE. When the working tree is clean (no modified, staged or untracked
# files), a passing run leaves a stamp named after HEAD's tree hash and the node version in the
# repo's common git dir, shared by every worktree. A later run on a clean tree with the same
# hash skips: the same files on the same node already passed. A full pass covers --fast too. So
# the preflight on a branch fresh off a verified main, or a re-verify of a fast-forwarded main,
# costs nothing. A dirty tree is never stamped or skipped.
#
# ONE SLOT FOR THE RUN. The heavy steps each wait for a build slot (scripts/slot.sh); run one by
# one, a verify re-queues five times. So the whole run takes one slot up front and the steps
# inside pass straight through on it (KX_BUILD_SLOT_HELD), at the same bounded load: one step at
# a time. Log lines match `^\[verify\]`.
set -euo pipefail

mode=full
force="${VERIFY_FORCE:-}"
no_spec_check=""
for arg in "$@"; do
  case "$arg" in
    --fast) mode=fast ;;
    --force) force=1 ;;
    --no-spec-check) no_spec_check=1 ;;
    *)
      echo "usage: scripts/verify.sh [--fast] [--force] [--no-spec-check]" >&2
      exit 2
      ;;
  esac
done

log() { printf '[verify] %s\n' "$*" >&2; }

root="$(git rev-parse --show-toplevel)"
cd "$root"
stamps="$(git rev-parse --path-format=absolute --git-common-dir)/verify-pass"

# The tree's key, or nothing when the tree is dirty (and so can't be remembered).
tree_key() {
  [[ -z "$(git status --porcelain)" ]] || return 0
  printf '%s-node%s' "$(git rev-parse 'HEAD^{tree}')" "$(node --version)"
}

key="$(tree_key)"
[[ -z "$no_spec_check" ]] || key=""

if [[ -z "${VERIFY_IN_SLOT:-}" ]]; then
  if [[ -n "$key" && -z "$force" ]]; then
    for m in full $([[ "$mode" == fast ]] && echo fast); do
      if [[ -f "$stamps/$key.$m" ]]; then
        log "tree ${key%%-*} already passed a $m verify ($(cat "$stamps/$key.$m")); skipping (--force to rerun)"
        exit 0
      fi
    done
  fi
  if [[ -n "$no_spec_check" ]]; then
    log "without spec:check, so this run won't be remembered"
  elif [[ -z "$key" ]]; then
    log "the tree has uncommitted changes, so this run won't be remembered"
  fi
  VERIFY_IN_SLOT=1 exec "$root/scripts/slot.sh" "verify-$mode" "$root/scripts/verify.sh" "$@"
fi

e2e=test:e2e
[[ "$mode" == fast ]] && e2e=test:e2e:fast

steps=(spec:check typecheck lint test "$e2e")
[[ -z "$no_spec_check" ]] || steps=("${steps[@]:1}")

total_start=$SECONDS
for step in "${steps[@]}"; do
  start=$SECONDS
  log "$step ..."
  if ! npm run -s "$step"; then
    log "$step FAILED after $((SECONDS - start))s; stopping ($mode verify)"
    exit 1
  fi
  log "$step ok ($((SECONDS - start))s)"
done
log "$mode verify passed in $((SECONDS - total_start))s"

# Stamp only when the tree is still the one the run started on.
if [[ -n "$key" && "$(tree_key)" == "$key" ]]; then
  mkdir -p "$stamps"
  date '+%Y-%m-%d %H:%M' > "$stamps/$key.$mode"
fi
