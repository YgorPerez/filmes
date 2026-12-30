set -e
cd /c/projects/ygor/filmes-lanes/lane-10/frontend
export FILMES_SOURCE_MAPS_KEY=$(node -e "import('./e2e/source-maps-key.ts').then(m=>process.stdout.write(m.SOURCE_MAPS_KEY))") FINDER_EXTENSION=e2e-extension
S="src/ui/gallery.tsx src/ui/title-ahead.ts"
trap 'git checkout HEAD -- $S' EXIT
rm -rf .output-a .output-d
one() { local t=$SECONDS; pnpm build > "$1/build-$2.log" 2>&1; mv .output .output-$2; echo "$2 built in $((SECONDS-t)) s"; }
one "$OUT" d
git checkout 5f2df19f0 -- $S
one "$OUT" a
