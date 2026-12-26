#!/usr/bin/env bash
# The app's JavaScript at a commit, as Gradle's release build makes it: bundle.sh <commit> <name> [TV_TITLE_LIST or -]
# Writes $OUT/<name>.hbc, $OUT/<name>.runtime and the assets' list.
set -euo pipefail
commit=$1 name=$2 list=${3:-}; [ "$list" != - ] || list=''
root=$(git rev-parse --show-toplevel)
OUT=${OUT:-$HOME/measure-js}; mkdir -p "$OUT"
tree=${TREES:-$HOME/trees}/$name
[ -d "$tree" ] || git -C "$root" worktree add --detach "$tree" "$commit" > /dev/null
cd "$tree"
pnpm install --frozen-lockfile --prefer-offline > "$OUT/$name.install.log" 2>&1
[ -z "$list" ] || sed -i -E "s/^(export const TV_TITLE_LIST: .* = )'[a-z]+'/\1'$list'/" packages/finder/title-list.ts
[ -z "$list" ] || grep -n '^export const TV_TITLE_LIST' packages/finder/title-list.ts
bash "$root/measure/patch-app.sh" packages/finder
cd packages/finder
pnpm exec expo-updates runtimeversion:resolve --platform android | node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0,"utf8")).runtimeVersion)' > "$OUT/$name.runtime"
work=$(mktemp -d)
entry=$(node -e "require('expo/scripts/resolveAppEntry')" "$PWD" android absolute | tail -1)
EXPO_NO_GIT_STATUS=1 NODE_ENV=production pnpm exec expo export:embed --platform android --dev false --minify false --reset-cache \
  --entry-file "$entry" \
  --bundle-output "$work/index.android.bundle" --assets-dest "$work/res" > "$OUT/$name.export.log" 2>&1 || { tail -30 "$OUT/$name.export.log"; exit 1; }
hermesc=$(ls "$tree"/node_modules/.pnpm/hermes-compiler@*/node_modules/hermes-compiler/hermesc/linux64-bin/hermesc | head -1)
"$hermesc" -w -emit-binary -O -max-diagnostic-width=80 -out "$OUT/$name.hbc" "$work/index.android.bundle"
(cd "$work/res" && find . -type f -exec sha256sum {} + | sort -k2) > "$OUT/$name.assets"
rm -rf "$work"
echo "$name $(git -C "$tree" rev-parse --short HEAD) runtime $(cat "$OUT/$name.runtime") bytecode $(stat -c %s "$OUT/$name.hbc") assets $(wc -l < "$OUT/$name.assets") $(sha256sum < "$OUT/$name.assets" | cut -c1-12)"
