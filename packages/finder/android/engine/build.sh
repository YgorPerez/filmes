#!/usr/bin/env bash
# Builds the torrent engine the Finder app plays torrents with (#1937):
# rivulet-engine (formerly stremio-server-go, MIT) in library mode, plus the
# JNI bridge, for each Android ABI given, into <out>/jniLibs/<abi>/.
#
# The engine's source comes from the Go module proxy at the pinned version and
# must match the pinned checksum. Needs Go >= 1.27.4 and NDK r27
# (ANDROID_NDK_HOME, or the newest r27 under ANDROID_HOME/ndk).
# Usage: build.sh <out> <abi>...
set -euo pipefail
VERSION=v0.34.0
SUM='h1:0IKKdF0p43TZz/9GisGapkgYW81q8jO/k5+a5FU7UO8='
out=$1
shift
here=$(cd "$(dirname "$0")" && pwd)

stamp="$VERSION $SUM $(sha256sum "$here/engine_jni.c" "$0" | sha256sum | cut -c1-16)"
pending=()
for abi in "$@"; do
  [ "$(cat "$out/.stamp-$abi" 2>/dev/null)" = "$stamp" ] || pending+=("$abi")
done
[ ${#pending[@]} -eq 0 ] && exit 0

sdk=${ANDROID_HOME:-${ANDROID_SDK_ROOT:-$HOME/Android/Sdk}}
ndk=${ANDROID_NDK_HOME:-$(ls -d "$sdk"/ndk/27.* 2>/dev/null | sort -V | tail -n 1)}
[ -d "$ndk" ] || { echo "NDK r27 not found: set ANDROID_NDK_HOME" >&2; exit 1; }
clang=$ndk/toolchains/llvm/prebuilt/$(uname -s | tr '[:upper:]' '[:lower:]')-x86_64/bin

module=$(cd "$here" && go mod download -json "github.com/rivulet-kodi/rivulet-engine@$VERSION")
dir=$(printf '%s' "$module" | sed -n 's/^[[:space:]]*"Dir": "\(.*\)",$/\1/p')
sum=$(printf '%s' "$module" | sed -n 's/^[[:space:]]*"Sum": "\(.*\)",$/\1/p')
[ "$sum" = "$SUM" ] || { echo "rivulet-engine $VERSION checksum $sum, expected $SUM" >&2; exit 1; }

for abi in "${pending[@]}"; do
  case $abi in
    arm64-v8a) arch=(GOARCH=arm64) target=aarch64-linux-android24 ;;
    armeabi-v7a) arch=(GOARCH=arm GOARM=7) target=armv7a-linux-androideabi24 ;;
    x86_64) arch=(GOARCH=amd64) target=x86_64-linux-android24 ;;
    *) echo "unsupported ABI $abi" >&2; exit 1 ;;
  esac
  mkdir -p "$out/jniLibs/$abi"
  rm -f "$out/.stamp-$abi"
  # 16 KB pages: Android 15+ devices refuse 4 KB-aligned libraries.
  (cd "$dir" && env CGO_ENABLED=1 GOOS=android "${arch[@]}" CC="$clang/$target-clang" CXX="$clang/$target-clang++" \
    go build -trimpath -buildmode=c-shared \
      -ldflags '-s -w -checklinkname=0 -linkmode=external -extldflags "-lm -static-libstdc++ -Wl,-z,max-page-size=16384"' \
      -o "$out/jniLibs/$abi/librivulet-engine.so" ./cmd/librivulet-engine)
  rm -f "$out/jniLibs/$abi/librivulet-engine.h"
  "$clang/$target-clang" -shared -fPIC -O2 -Wl,-z,max-page-size=16384 "$here/engine_jni.c" \
    -L"$out/jniLibs/$abi" -lrivulet-engine -o "$out/jniLibs/$abi/libengine-jni.so"
  echo "$stamp" > "$out/.stamp-$abi"
done
