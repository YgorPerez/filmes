#!/usr/bin/env bash
# Sourced by the app's engine/build.sh and the PC service's build.sh. Sets
# `dir` to a copy of rivulet-engine's source, at the version and checksum
# pin.env names, with every .patch here applied (#2780, #2802, #2818), inside <work>.
# Beside it goes anacrolix/torrent, at the version and checksum the engine's go.sum
# has, with every torrent/*.patch applied (#2818); the engine builds with that copy.
# Usage: . source.sh; engine_source <work>
engine_here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
. "$engine_here/pin.env"

engine_source() {
  local module original sum
  module=$(cd "$1" && go mod download -json "github.com/rivulet-kodi/rivulet-engine@$VERSION")
  original=$(printf '%s' "$module" | sed -n 's/^[[:space:]]*"Dir": "\(.*\)",$/\1/p' | sed 's/\\\\/\//g')
  sum=$(printf '%s' "$module" | sed -n 's/^[[:space:]]*"Sum": "\(.*\)",$/\1/p')
  [ "$sum" = "$SUM" ] || { echo "rivulet-engine $VERSION checksum $sum, expected $SUM" >&2; return 1; }
  dir=$1/rivulet-engine
  cp -R "$original" "$dir"
  chmod -R u+w "$dir"
  local change
  for change in "$engine_here"/*.patch; do
    patch -s -d "$dir" -p1 < "$change"
  done
  # `go mod download` checks the module against the engine's go.sum.
  original=$(cd "$dir" && go mod download -json github.com/anacrolix/torrent | sed -n 's/^[[:space:]]*"Dir": "\(.*\)",$/\1/p' | sed 's/\\\\/\//g')
  [ -d "$original" ] || { echo "anacrolix/torrent was not downloaded" >&2; return 1; }
  cp -R "$original" "$1/torrent"
  chmod -R u+w "$1/torrent"
  for change in "$engine_here"/torrent/*.patch; do
    patch -s -d "$1/torrent" -p1 < "$change"
  done
  (cd "$dir" && go mod edit -replace github.com/anacrolix/torrent=../torrent)
}
