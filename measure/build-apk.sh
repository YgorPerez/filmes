#!/usr/bin/env bash
# Builds the native app once. The key is made here and dies with the machine; the cached APK is signed again at each run.
set -euo pipefail
ls -d "$ANDROID_HOME"/ndk/27.1.* || (yes || true) | "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" 'ndk;27.1.12297006' > /dev/null
mkdir -p ~/measure-apk
key=$HOME/measure-apk/throwaway.keystore
keytool -genkeypair -keystore "$key" -storepass measure -keypass measure -alias measure -keyalg RSA -validity 30 -dname CN=measure > /dev/null 2>&1
export FINDER_RELEASE_STORE_FILE=$key FINDER_RELEASE_STORE_PASSWORD=measure FINDER_RELEASE_KEY_ALIAS=measure FINDER_RELEASE_KEY_PASSWORD=measure
cd packages/finder
pnpm run prebuild
cd android
export GRADLE_OPTS='-Dorg.gradle.caching=true -Dorg.gradle.internal.repository.max.retries=5 -Dorg.gradle.internal.repository.initial.backoff=2000'
./gradlew assembleRelease -PfinderEmulator -PfinderFixture -PfinderNoEngine 2>&1 | grep -vE '^(> Task|w: |$)' | tail -60
find app/build/outputs -name '*.apk' -exec ls -l {} \;
cp app/build/outputs/apk/release/Finder-release.apk ~/measure-apk/base.apk
unzip -l ~/measure-apk/base.apk | grep -E 'index.android.bundle|lib/' | awk '{print $1,$4}' | head -40
