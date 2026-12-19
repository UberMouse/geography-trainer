#!/usr/bin/env bash
# lint.sh [FILES...] -- eslint, then `prettier --check`, over the whole repo or over FILES.
# Prettier skips what .prettierignore lists and, with --ignore-unknown, a file type it cannot
# parse. Both run even if the first fails, so one run shows every problem; the exit code is
# non-zero if either failed. eslint-config-prettier switches off the eslint rules that would
# disagree with Prettier.
set -uo pipefail

targets=("$@")
if [ "${#targets[@]}" -eq 0 ]; then
  targets=(.)
fi

status=0
eslint "$@" || status=1
prettier --check --ignore-unknown "${targets[@]}" || status=1
exit "$status"
