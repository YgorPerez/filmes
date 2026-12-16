#!/usr/bin/env bash
# Throwaway prototype (#1936). Builds rivulet-engine (formerly stremio-server-go)
# as librivulet-engine.so for each Android ABI plus the JNI shim, into the
# Finder app's jniLibs (gitignored). Needs Go >= 1.27.4 on PATH and NDK r27.
# Usage: build-native.sh <rivulet-engine checkout at v0.34.0>
set -euo pipefail
SRC=$1
HERE=$(cd "$(dirname "$0")" && pwd)
JNI=$HERE/../../packages/finder/android/src/main/jniLibs
NDK=${ANDROID_NDK:-$HOME/Android/Sdk/ndk/27.1.12297006}
export PATH=$NDK/toolchains/llvm/prebuilt/linux-x86_64/bin:$PATH
# 16 KB page alignment: Android 15+ devices with 16 KB pages refuse 4 KB-aligned libs.
(cd "$SRC" && make lib-android ANDROID_LIB_LDFLAGS='-linkmode=external -extldflags "-lm -static-libstdc++ -Wl,-z,max-page-size=16384"')
build() { # abi goarch target
  mkdir -p "$JNI/$1"
  cp "$SRC/dist/librivulet-engine_android_$2.so" "$JNI/$1/librivulet-engine.so"
  "$3-clang" -shared -fPIC -O2 -Wl,-z,max-page-size=16384 "$HERE/engine_jni.c" \
    -L"$JNI/$1" -lrivulet-engine -o "$JNI/$1/libengine-jni.so"
}
build arm64-v8a arm64 aarch64-linux-android24
build armeabi-v7a armv7 armv7a-linux-androideabi24
build x86_64 amd64 x86_64-linux-android24
