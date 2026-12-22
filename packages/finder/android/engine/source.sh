#!/usr/bin/env bash
# Sourced by the app's engine/build.sh and the PC service's build.sh. Sets
# `dir` to a copy of rivulet-engine's source, at the version and checksum
# pin.env names, with every .patch here applied (#2780, #2802), inside <work>.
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
}
