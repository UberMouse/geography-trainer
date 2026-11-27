#!/usr/bin/env bash
# verify.sh [--fast | --full] [--force] [--no-spec-check] -- the repo's gate: spec:check,
# typecheck, lint, unit tests, e2e, stopping at the first failure. The e2e step is the level:
#
#   --fast   `npm run verify:fast`: test:e2e:smoke, the @smoke tests (TLG-05). Between tasks.
#   (none)   `npm run verify`: test:e2e:changed, the tests the change needs, or the whole suite
#            when it touches shared code (TLG-08). The merge gate.
#   --full   `npm run verify:full`: test:e2e, the whole suite.
#
# --force  run even when the tree already passed (VERIFY_FORCE=1 does the same).
# --no-spec-check  leave spec:check out: the green baseline while a spec edit, not yet tested,
#          is in the tree (sdd-loop's preflight). Such a run is never remembered.
#
# A PASS IS REMEMBERED BY TREE (TLG-06). When the working tree is clean (no modified, staged or
# untracked files), a passing run leaves a stamp named after HEAD's tree hash and the node
# version in the repo's common git dir, shared by every worktree. A later run on a clean tree
# with the same hash skips when a stamp covers it: full covers every level, a default run covers
# itself and fast. A default run's stamp also names the merge-base with main it was compared
# with, as that picked its e2e tests, so it covers only a run from the same base. A dirty tree
# is never stamped or skipped.
#
# ONE SLOT FOR THE RUN (TLG-07). The heavy steps each wait for a build slot (scripts/slot.sh);
# run one by one, a verify re-queues five times. So the whole run takes one slot up front and the
# steps inside pass straight through on it (KX_BUILD_SLOT_HELD), at the same bounded load: one
# step at a time. Log lines match `^\[verify\]`.
set -euo pipefail

mode=change
force="${VERIFY_FORCE:-}"
no_spec_check=""
for arg in "$@"; do
  case "$arg" in
    --fast) mode=fast ;;
    --full) mode=full ;;
    --force) force=1 ;;
    --no-spec-check) no_spec_check=1 ;;
    *)
      echo "usage: scripts/verify.sh [--fast | --full] [--force] [--no-spec-check]" >&2
      exit 2
      ;;
  esac
done

log() { printf '[verify] %s\n' "$*" >&2; }

root="$(git rev-parse --show-toplevel)"
cd "$root"
stamps="$(git rev-parse --path-format=absolute --git-common-dir)/verify-pass"
base="$(git merge-base HEAD "${E2E_BASE:-main}" 2>/dev/null || echo none)"

# The tree's key, or nothing when the tree is dirty (and so can't be remembered).
tree_key() {
  [[ -z "$(git status --porcelain)" ]] || return 0
  printf '%s-node%s' "$(git rev-parse 'HEAD^{tree}')" "$(node --version)"
}

# This run's stamp name, and the stamp names that cover it.
case "$mode" in
  fast) stamp=fast; covers=(full "change-*" fast) ;;
  change) stamp="change-$base"; covers=(full "change-$base") ;;
  full) stamp=full; covers=(full) ;;
esac

key="$(tree_key)"
[[ -z "$no_spec_check" ]] || key=""

if [[ -z "${VERIFY_IN_SLOT:-}" ]]; then
  if [[ -n "$key" && -z "$force" ]]; then
    for c in "${covers[@]}"; do
      for f in "$stamps/$key".$c; do
        if [[ -f "$f" ]]; then
          log "tree ${key%%-*} already passed a ${f##*.} verify ($(cat "$f")); skipping (--force to rerun)"
          exit 0
        fi
      done
    done
  fi
  if [[ -n "$no_spec_check" ]]; then
    log "without spec:check, so this run won't be remembered"
  elif [[ -z "$key" ]]; then
    log "the tree has uncommitted changes, so this run won't be remembered"
  fi
  VERIFY_IN_SLOT=1 exec "$root/scripts/slot.sh" "verify-$mode" "$root/scripts/verify.sh" "$@"
fi

case "$mode" in
  fast) e2e=test:e2e:smoke ;;
  change) e2e=test:e2e:changed ;;
  full) e2e=test:e2e ;;
esac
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
  date '+%Y-%m-%d %H:%M' > "$stamps/$key.$stamp"
fi
