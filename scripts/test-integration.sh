#!/usr/bin/env bash
# `npm run test:integration` (docs/CONVENTIONS.md §8, D-088, D-094).
#
# Two passes, and BOTH ALWAYS RUN: the parallel pass (`*.integration.test.ts`), then the
# exclusive pass, one file at a time (`*.exclusive.integration.test.ts`). A failure in the
# first pass no longer hides the result of the second. The command fails if either failed.
#
# Arguments (a file filter, `-t <name>`...) are given to both passes.
set -u

npx vitest run --config vitest.integration.config.ts "$@"
first=$?

npx vitest run --config vitest.integration.exclusive.config.ts "$@"
second=$?

if [ "$first" -ne 0 ] || [ "$second" -ne 0 ]; then
  echo "test:integration: parallel pass exit ${first}, exclusive pass exit ${second}" >&2
  exit 1
fi
