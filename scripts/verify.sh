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
#
# A QUIETER MACHINE BEFORE E2E (TLG-13). Before the e2e step (only) it waits until the first field
# of /proc/loadavg is below VERIFY_MAX_LOAD (10), reading every VERIFY_LOAD_POLL_S (15) seconds and
# going ahead anyway after VERIFY_LOAD_MAX_WAIT_S (900). Each can be overridden by the environment
# variable of the same name (TLG-C02); a value that isn't a positive number is logged and
# ignored for its default. VERIFY_LOADAVG_FILE (default /proc/loadavg) names the file
# to read, for the tests; a file that can't be read means no wait.
#
# A RETRY FOR E2E (TLG-15). The e2e step (only) runs with E2E_RETRIES=1, so a test that fails
# once and passes on its retry does not fail the gate, and with E2E_FLAKY_FILE naming a temporary
# file the run's reporter (scripts/e2e-flaky-reporter.ts) writes those tests to, one
# `<file>:<line> <title>` line each. After the step, passed or failed, verify logs them as
# `[verify] flaky (passed on retry): <line>; <line>`. The e2e scripts run alone never retry.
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

# The first field of the load file, or nothing when it can't be read.
read_load() {
  local f="${VERIFY_LOADAVG_FILE:-/proc/loadavg}" load=""
  [[ -r "$f" ]] && read -r load _ < "$f" || true
  [[ "$load" =~ ^[0-9]+([.][0-9]+)?$ ]] && printf '%s' "$load"
  return 0
}

load_is_high() { awk -v l="$1" -v m="$max_load" 'BEGIN { exit !(l >= m) }'; }

wait_for_quiet_machine() {
  local load waited_from=$SECONDS
  load="$(read_load)"
  while [[ -n "$load" ]] && load_is_high "$load"; do
    if ((SECONDS - waited_from >= max_wait)); then
      log "load $load still at or above $max_load after ${max_wait}s; going ahead anyway"
      return 0
    fi
    log "waiting for load (now $load, want below $max_load)"
    sleep "$poll_s"
    load="$(read_load)"
  done
  return 0
}

# A setting's value from the environment, or its default (logged) when it isn't a positive
# number: integer for the two seconds, integer or decimal for the load.
setting() {
  local name="$1" default="$2" re="$3" value="${!1:-}"
  if [[ -z "$value" ]]; then
    printf '%s' "$default"
  elif [[ "$value" =~ $re ]] && awk -v v="$value" 'BEGIN { exit !(v > 0) }'; then
    printf '%s' "$value"
  else
    log "ignoring $name=$value: not a positive number; using $default"
    printf '%s' "$default"
  fi
}

max_load="$(setting VERIFY_MAX_LOAD 10 '^[0-9]+([.][0-9]+)?$')"
poll_s="$(setting VERIFY_LOAD_POLL_S 15 '^[0-9]+$')"
max_wait="$(setting VERIFY_LOAD_MAX_WAIT_S 900 '^[0-9]+$')"

flaky_file=""
trap '[[ -z "$flaky_file" ]] || rm -f "$flaky_file"' EXIT

# Logs the tests the e2e step named as flaky (one `<file>:<line> <title>` line each), if any.
log_flaky() {
  local line lines=()
  while IFS= read -r line; do
    [[ -z "$line" ]] || lines+=("$line")
  done < "$flaky_file" || true
  ((${#lines[@]} == 0)) || log "flaky (passed on retry): $(printf '%s; ' "${lines[@]}" | sed 's/; $//')"
}

total_start=$SECONDS
for step in "${steps[@]}"; do
  [[ "$step" != "$e2e" ]] || wait_for_quiet_machine
  start=$SECONDS
  log "$step ..."
  ok=1
  if [[ "$step" == "$e2e" ]]; then
    # One retry per failed test, so a load-induced timeout doesn't fail the gate; the flaky ones are named (TLG-15).
    flaky_file="$(mktemp)"
    E2E_RETRIES=1 E2E_FLAKY_FILE="$flaky_file" npm run -s "$step" || ok=""
    log_flaky
  else
    npm run -s "$step" || ok=""
  fi
  if [[ -z "$ok" ]]; then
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
