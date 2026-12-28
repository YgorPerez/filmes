#!/usr/bin/env bash
# What this push builds, as a matrix for the APK jobs and one for the bundle's.
# COMMIT is a candidate for the final build: it is final only once its checks are
# green and #4669 says so, and these same files are kept. DRY_RUN_APK and DRY_RUN_BUNDLE only try the
# steps. Each holds a full SHA or `none`.
set -euo pipefail
cd "$(dirname "$0")"
read_sha() {
  local sha
  sha=$(tr -d '[:space:]' < "$1")
  [[ $sha == none || $sha =~ ^[0-9a-f]{40}$ ]] || { echo "::error::$1 has neither a full SHA nor none" >&2; exit 1; }
  echo "$sha"
}
one() { # sha final|dry
  if [[ $2 == final ]]; then
    echo "{\"sha\":\"$1\",\"prefix\":\"candidate-${1:0:9}-\",\"days\":14,\"note\":\"CANDIDATE: only for the device tests once a comment on #4669 names these digests as final.\"}"
  else
    echo "{\"sha\":\"$1\",\"prefix\":\"dry-run-${1:0:9}-\",\"days\":3,\"note\":\"DRY RUN: not for device tests.\"}"
  fi
}
list() { local IFS=,; echo "[$*]"; }
final=$(read_sha COMMIT)
for part in APK BUNDLE; do
  dry=$(read_sha "DRY_RUN_$part")
  # The final build is alone in its run, all of it of one commit.
  [[ $final == none || $dry == none ]] || { echo '::error::COMMIT and a dry run at once' >&2; exit 1; }
  builds=()
  [[ $final == none ]] || builds+=("$(one "$final" final)")
  [[ $dry == none ]] || builds+=("$(one "$dry" dry)")
  if [[ $part == BUNDLE && -f CANDIDATE_BUNDLE ]]; then
    # The server alone, when no app changed.
    alone=$(read_sha CANDIDATE_BUNDLE)
    [[ $alone == none || $final == none ]] || { echo '::error::COMMIT and CANDIDATE_BUNDLE at once' >&2; exit 1; }
    [[ $alone == none ]] || builds+=("$(one "$alone" final)")
  fi
  echo "${part,,}=$(list "${builds[@]+"${builds[@]}"}")" | tee -a "$GITHUB_OUTPUT"
done
