#!/usr/bin/env bash
# Builds the PC service (#1938) for each target given: filmes-motor and,
# beside it, rivulet-engine from the same pinned and patched source as the
# Finder app (packages/finder/modules/finder-device/android/engine/source.sh), so the browser on a PC and the app
# play through the same engine. Each target goes to <out>/<os>-<arch>/ and to
# <out>/filmes-motor-<os>-<arch>.tar.gz (Linux) or, with WiX 5 (`wix`) on the
# PATH, the per-user installer <out>/filmes-motor-<os>-<arch>.msi (Windows).
#
# Beside them go ffmpeg and ffprobe, the remux of the files a browser cannot
# open (#1940), at the build ffmpeg.env pins and checks; FILMES_MOTOR_FFMPEG=0
# builds without them (the service then tells the site it cannot remux).
#
# Needs Go >= 1.27.4, curl, sha256sum, tar with xz and unzip (or 7z); no C toolchain
# (CGO is off for both programs).
# FILMES_MOTOR_VERSION (x.y.z) versions the service and the MSI.
# Usage: build.sh <out> <os>/<arch>...   (windows/amd64, linux/amd64, linux/arm64)
set -euo pipefail
out=$(mkdir -p "$1" && cd "$1" && pwd)
shift
here=$(cd "$(dirname "$0")" && pwd)
. "$here/../finder/modules/finder-device/android/engine/source.sh"
service_version=${FILMES_MOTOR_VERSION:-0.0.1}

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
engine_source "$work"
patch -s -d "$dir" -p1 < "$here/session-read.patch"
patch -s -d "$dir" -p1 < "$here/demand.patch"
patch -s -d "$dir" -p1 < "$here/priority.patch"
patch -s -d "$dir" -p1 < "$here/opening.patch"
patch -s -d "$dir" -p1 < "$here/ending.patch"
patch -s -d "$dir" -p1 < "$here/listing.patch"
patch -s -d "$dir" -p1 < "$here/head.patch"
patch -s -d "$dir" -p1 < "$here/text.patch"
patch -s -d "$dir" -p1 < "$here/voices.patch"
patch -s -d "$dir" -p1 < "$here/hold.patch"
patch -s -d "$dir" -p1 < "$here/fonts.patch"
patch -s -d "$dir" -p1 < "$here/mp4.patch"
patch -s -d "$dir" -p1 < "$here/asking.patch"
patch -s -d "$dir" -p1 < "$here/closing.patch"
patch -s -d "$dir" -p1 < "$here/naming.patch"
patch -s -d "$dir" -p1 < "$here/disk.patch"
patch -s -d "$dir" -p1 < "$here/sweep.patch"
patch -s -d "$dir" -p1 < "$here/room.patch"
patch -s -d "$dir" -p1 < "$here/unheard.patch"
patch -s -d "$dir" -p1 < "$here/torrents.patch"
patch -s -d "$dir" -p1 < "$here/unheard-list.patch"
patch -s -d "$dir" -p1 < "$here/yielding.patch"
patch -s -d "$dir" -p1 < "$here/seek.patch"
patch -s -d "$dir" -p1 < "$here/subtitle-language.patch"

. "$here/ffmpeg.env"

# fetch_ffmpeg <goos> <goarch> <dest>: the pinned ffmpeg and ffprobe, and the
# license, into dest. Each archive is downloaded once per <out>.
fetch_ffmpeg() {
  local platform
  case $1/$2 in
    linux/amd64) platform=linux64 ;; linux/arm64) platform=linuxarm64 ;;
    windows/amd64) platform=win64 ;; windows/arm64) platform=winarm64 ;;
  esac
  local ext=tar.xz
  [ "$1" = windows ] && ext=zip
  local name="$FFMPEG_BUILD-$platform-gpl-8.1" sum_var="FFMPEG_SHA256_$platform"
  local archive="$out/.ffmpeg/$name.$ext"
  mkdir -p "$out/.ffmpeg"
  [ -f "$archive" ] || curl -fsSL -o "$archive" \
    "https://github.com/BtbN/FFmpeg-Builds/releases/download/$FFMPEG_RELEASE/$name.$ext"
  echo "${!sum_var}  $archive" | sha256sum -c --quiet - \
    || { echo "ffmpeg $name: checksum mismatch" >&2; rm -f "$archive"; exit 1; }
  if [ "$ext" = zip ] && command -v unzip > /dev/null; then
    unzip -q -o -j "$archive" "$name/bin/ffmpeg.exe" "$name/bin/ffprobe.exe" "$name/LICENSE.txt" -d "$3"
  elif [ "$ext" = zip ]; then
    # The Windows runner's Git Bash has no unzip; it has 7-Zip.
    7z e -y -bso0 -o"$(cygpath -w "$3")" "$(cygpath -w "$archive")" \
      "$name/bin/ffmpeg.exe" "$name/bin/ffprobe.exe" "$name/LICENSE.txt"
  else
    tar -xJf "$archive" -C "$3" --strip-components=2 "$name/bin/ffmpeg" "$name/bin/ffprobe"
    tar -xJf "$archive" -C "$3" --strip-components=1 "$name/LICENSE.txt"
  fi
  mv "$3/LICENSE.txt" "$3/LICENSE-ffmpeg.txt"
}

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
  with_ffmpeg=0
  if [ "${FILMES_MOTOR_FFMPEG:-1}" != 0 ]; then
    fetch_ffmpeg "$goos" "$goarch" "$dest"
    with_ffmpeg=1
  fi
  chmod u+w "$dest"/*
  if [ "$goos" = windows ]; then
    if command -v wix > /dev/null; then
      native() { if command -v cygpath > /dev/null; then cygpath -w "$1"; else printf '%s' "$1"; fi; }
      wix build -nologo -arch "${goarch/amd64/x64}" -d Version="$service_version" -d Dist="$(native "$dest")" -d Ffmpeg="$with_ffmpeg" \
        "$(native "$here/windows/filmes-motor.wxs")" -o "$(native "$out/filmes-motor-$goos-$goarch.msi")"
      rm -f "$out/filmes-motor-$goos-$goarch.wixpdb"
    fi
  else
    tar -C "$dest" -czf "$out/filmes-motor-$goos-$goarch.tar.gz" .
  fi
done
