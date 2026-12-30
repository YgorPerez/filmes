#!/usr/bin/env bash
# Run with Gradle 9.4.1, Android SDK 37, JDK 17+, FFmpeg, espeak-ng and unzip.
set -eu
cd "$(dirname "$0")"
bash test.sh
bash fixture.sh
"${GRADLE:-gradle}" assembleExoDebug assembleMpvDebug
for flavor in exo mpv; do
  apk="build/outputs/apk/$flavor/debug/pilot-$flavor-debug.apk"
  "${GRADLE:-gradle}" -q dependencies --configuration "${flavor}DebugRuntimeClasspath" > "build/$flavor.txt"
  sha256sum "$apk"
  wc -c < "$apk"
  unzip -Z1 "$apk" | grep -E '^lib/|^classes.*dex$'
  for asset in build/assets/*.mkv; do
    unzip -p "$apk" "assets/$(basename "$asset")" | cmp "$asset" -
  done
done
