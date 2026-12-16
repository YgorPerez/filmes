#!/usr/bin/env bash
# Builds the PC service (#1938) for each target given: filmes-motor and,
# beside it, rivulet-engine at the version and checksum the Finder app pins
# (packages/finder/android/engine/pin.env), so the browser on a PC and the app
# play through the same engine. Each target goes to <out>/<os>-<arch>/ and to
# <out>/filmes-motor-<os>-<arch>.tar.gz (Linux) or, with WiX 5 (`wix`) on the
# PATH, the per-user installer <out>/filmes-motor-<os>-<arch>.msi (Windows).
#
# Needs Go >= 1.27.4; no C toolchain (CGO is off for both programs).
# FILMES_MOTOR_VERSION (x.y.z) versions the service and the MSI.
# Usage: build.sh <out> <os>/<arch>...   (windows/amd64, linux/amd64, linux/arm64)
set -euo pipefail
out=$(mkdir -p "$1" && cd "$1" && pwd)
shift
here=$(cd "$(dirname "$0")" && pwd)
. "$here/../finder/android/engine/pin.env"
service_version=${FILMES_MOTOR_VERSION:-0.0.1}

module=$(cd "$(mktemp -d)" && go mod download -json "github.com/rivulet-kodi/rivulet-engine@$VERSION")
dir=$(printf '%s' "$module" | sed -n 's/^[[:space:]]*"Dir": "\(.*\)",$/\1/p' | sed 's/\\\\/\//g')
sum=$(printf '%s' "$module" | sed -n 's/^[[:space:]]*"Sum": "\(.*\)",$/\1/p')
[ "$sum" = "$SUM" ] || { echo "rivulet-engine $VERSION checksum $sum, expected $SUM" >&2; exit 1; }

for target in "$@"; do
  goos=${target%/*} goarch=${target#*/}
  case $target in
    windows/amd64 | windows/arm64) exe=.exe gui='-H windowsgui' ;;
    linux/amd64 | linux/arm64) exe='' gui='' ;;
    *) echo "unsupported target $target: Windows and Linux only" >&2; exit 1 ;;
  esac
  dest="$out/$goos-$goarch"
  rm -rf "$dest"
  mkdir -p "$dest"
  # The engine as its own release builds it (its Makefile's flags), in its own
  # module: its dependencies are the ones its go.sum pins, as in the app.
  (cd "$dir" && env CGO_ENABLED=0 GOOS="$goos" GOARCH="$goarch" GOFLAGS=-mod=readonly \
    go build -trimpath -ldflags "-s -w -checklinkname=0 -X main.buildVersion=$VERSION" \
      -o "$dest/rivulet-engine$exe" ./cmd/rivulet-engine)
  (cd "$here" && env CGO_ENABLED=0 GOOS="$goos" GOARCH="$goarch" GOFLAGS=-mod=readonly \
    go build -trimpath -ldflags "-s -w $gui -X main.Version=$service_version -X main.EngineVersion=$VERSION" \
      -o "$dest/filmes-motor$exe" .)
  cp "$dir/LICENSE" "$dest/LICENSE-rivulet-engine.txt"
  cp "$here/NOTICE" "$dest/NOTICE.txt"
  chmod u+w "$dest"/*
  if [ "$goos" = windows ]; then
    if command -v wix > /dev/null; then
      native() { if command -v cygpath > /dev/null; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
      wix build -nologo -arch "${goarch/amd64/x64}" -d Version="$service_version" -d Dist="$(native "$dest")" \
        "$(native "$here/windows/filmes-motor.wxs")" -o "$(native "$out/filmes-motor-$goos-$goarch.msi")"
      rm -f "$out/filmes-motor-$goos-$goarch.wixpdb"
    fi
  else
    tar -C "$dest" -czf "$out/filmes-motor-$goos-$goarch.tar.gz" .
  fi
done
