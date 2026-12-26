#!/usr/bin/env bash
# Builds the native app of a commit once: build-apk.sh <tree> <name>. The key is made here and dies with the machine; the cached APK is signed again at each run.
set -euo pipefail
tree=$1 name=$2; here=$(cd "$(dirname "$0")" && pwd)
ls -d "$ANDROID_HOME"/ndk/27.1.* || (yes || true) | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" 'ndk;27.1.12297006' > /dev/null
mkdir -p ~/measure-apk
key=$HOME/measure-apk/throwaway.keystore
[ -f "$key" ] || keytool -genkeypair -keystore "$key" -storepass measure -keypass measure -alias measure -keyalg RSA -validity 30 -dname CN=measure > /dev/null 2>&1
export FINDER_RELEASE_STORE_FILE=$key FINDER_RELEASE_STORE_PASSWORD=measure FINDER_RELEASE_KEY_ALIAS=measure FINDER_RELEASE_KEY_PASSWORD=measure
cd "$tree/packages/finder"
pnpm run prebuild
cd android
export GRADLE_OPTS='-Dorg.gradle.caching=true -Dorg.gradle.internal.repository.max.retries=5 -Dorg.gradle.internal.repository.initial.backoff=2000'
./gradlew assembleRelease -PfinderEmulator -PfinderFixture -PfinderNoEngine 2>&1 | grep -vE '^(> Task|w: |$)' | tail -40
ls -l app/build/outputs/apk/release/*.apk
cp app/build/outputs/apk/release/Finder-release.apk ~/measure-apk/native-$name.apk
