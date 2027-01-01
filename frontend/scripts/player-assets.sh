#!/usr/bin/env bash
# Run from the repository root. Keep every dependency in a fresh scratch directory.
set -euo pipefail
repo=$PWD
mkdir "$1"
cd "$1"
lab=$PWD
cat >package.json <<'JSON'
{
  "private": true,
  "dependencies": {
    "@libmedia/avplayer": "1.4.0",
    "esbuild": "0.27.2",
    "playsvideo": "0.4.7",
    "shaka-player": "5.4.0"
  },
  "overrides": {
    "hls.js": "1.7.5",
    "mediabunny": "github:kzahel/mediabunny#cd3cd2beb9c122dfa6fa89edbd7a73f2fa9df7a0"
  }
}
JSON
npm install --ignore-scripts --no-audit --no-fund
build=$lab/node_modules/.bin/esbuild
"$build" node_modules/playsvideo/dist/{engine,worker,transcode-worker}.js --format=esm --bundle --outdir=public/pv
cp -r node_modules/playsvideo/dist/vendor public/
cp -r node_modules/@libmedia/avplayer/dist/umd public/av
cp node_modules/shaka-player/dist/shaka-player.experimental.js public/shaka.js
for f in decode/hevc decode/ac3 resample/resample stretchpitch/stretchpitch; do
  curl --retry 4 --retry-all-errors -fsSL "https://raw.githubusercontent.com/zhaohappy/libmedia/v1.4.0/dist/$f-atomic.wasm" -o "public/${f#*/}.wasm"
done
sha256sum -c <<'HASHES'
cd636dac0bdeae4de6972e28981c670b18e0bae80d65a218ec233e4f9d55c9a8  public/ac3.wasm
9d66829ccfe917892b6c0ae087bb303d77cd240bd2b178d745fcd17fbc32de72  public/hevc.wasm
4931de5cdfaccec3a7b3384b84649b5668d3da76b1dc7c45c359f86358d65a78  public/resample.wasm
62d52214210a2e7f748cab6e18bbc1d854e76a5bc88df30449109dd6b83c9f91  public/stretchpitch.wasm
HASHES
cd "$repo/frontend"
"$build" src/ui/open-file.ts --bundle --splitting --format=esm --outdir="$lab/public"
cd "$repo"
"$build" frontend/scripts/player-captions.mjs --jsx=automatic --bundle --format=esm --splitting --outdir="$lab/public" --define:process.env.NODE_ENV='"production"'
"$build" frontend/scripts/player-pilot.ts --bundle --format=esm --outfile="$lab/public/player-pilot.js"
