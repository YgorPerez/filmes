#!/usr/bin/env bash
# What this push builds: an INTERIM fixture APK and its server, for device tests before the
# delivery. SPEC is the commit of the spec, INTERIM the one that is built: the same tree, with
# the version of master. Nothing here can become the delivery (that is apk-4669/).
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); repo=$1
read_sha() { local sha; sha=$(tr -d '[:space:]' < "$here/$1"); [[ $sha =~ ^[0-9a-f]{40}$ ]] || { echo "::error::$1 is no full SHA" >&2; exit 1; }; echo "$sha"; }
spec=$(read_sha SPEC); built=$(read_sha INTERIM); cd "$repo"
git fetch -q origin "$spec" "$built" master spec/4669-source-recovery
git merge-base --is-ancestor "$spec" origin/spec/4669-source-recovery || { echo '::error::SPEC is not in the spec'; exit 1; }
[[ $(git rev-parse "$built^@") == "$spec" ]] || { echo '::error::the commit built does not come from SPEC alone'; exit 1; }
echo "the spec:        $(git log -1 --format='%H %cI %s' "$spec")"
echo "what is built:   $built"
echo 'files that differ between the two:'; git diff --no-renames --name-status "$spec" "$built" | sed 's/^/  /'
[[ $(git diff --no-renames --name-only "$spec" "$built") == packages/finder/app-version.json ]] || { echo '::error::more than the version differs'; exit 1; }
git diff "$spec" "$built" | grep '^[-+][^-+]'
cmp <(git show "$built:packages/finder/app-version.json") <(git show origin/master:packages/finder/app-version.json) && echo 'the version is the one of master'
code=$(git show "$built:packages/finder/app-version.json" | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).code')
(( code >= 1146 )) || { echo "::error::versionCode $code is below 1146"; exit 1; }
[[ -z ${GITHUB_OUTPUT:-} ]] || printf 'sha=%s\nspec=%s\nprefix=interim-%s-\n' "$built" "$spec" "${spec:0:9}" >> "$GITHUB_OUTPUT"
