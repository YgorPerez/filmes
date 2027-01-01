#!/usr/bin/env bash
# Expo prebuild replaces android/. Give each revision its own disposable tree.
set -euo pipefail
root=$(cd "$(dirname "$0")/../.." && pwd)
tree=$(mktemp -d)
trap 'rm -rf "$tree"' EXIT
git -C "$root" archive "$1" | tar -x -C "$tree"
(
  cd "$tree"
  pnpm install --frozen-lockfile
  pnpm --filter @filmes/finder run apk:lab
) > "$tree/build.log" 2>&1
cp "$tree/packages/finder/android/app/build/outputs/apk/release/Finder-release.apk" "$2"
