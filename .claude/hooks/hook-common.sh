# shellcheck shell=bash
# Sourced, never run: what the worktree hooks (worktree-create.sh, -setup.sh, -remove.sh and
# -cleanup.sh) share. One copy of the log tag and of the main checkout's lookup.

# Progress lines carry the greppable tag [worktree-setup]. LOG_PREFIX (e.g. `cleanup:`) goes after
# it, and LOG_TIME=1 stamps each line with the time.
log() {
  local stamp=""
  [[ -n "${LOG_TIME:-}" ]] && stamp="$(date +%T) "
  printf '[worktree-setup] %s%s%s\n' "$stamp" "${LOG_PREFIX:+$LOG_PREFIX }" "$*" >&2
}
die() { log "error: $*"; exit 1; }

# Sets `common_dir` (git's common dir) and `root` (the main checkout's root) from any checkout of
# the repository `dir` is in; fails when it is in none.
repo_root() {
  common_dir=$(git -C "$1" rev-parse --path-format=absolute --git-common-dir 2>/dev/null) || return 1
  root=$(cd "$common_dir/.." && pwd -P)
}
