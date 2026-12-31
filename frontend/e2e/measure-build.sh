#!/bin/bash
# Builds the measuring APK of #5465 on Linux: bash frontend/e2e/measure-build.sh [folder for the APK]. Run it from the root of a clean checkout of ticket/5465-measure-final.
# Same flags as old.apk (1147) and as the APK of d74a3f617: fixture, no torrent engine, no updates over the air. Package cloud.temestudo.finder.fixture.t5465.
# Needs JAVA_HOME (JDK 21), ANDROID_HOME with NDK 27.1.12297006 and build-tools 36.0.0, node and pnpm. No Go: the engine is left out.
set -euo pipefail
OUT=$(realpath -m "${1:-$HOME/t5465}"); mkdir -p "$OUT"
WANT=$(git rev-parse --verify '95a520ae7^{commit}')
[ -z "$(git status --porcelain)" ] || { echo 'the checkout has changes: use a clean one'; exit 1; }
git merge-base --is-ancestor "$WANT" HEAD || { echo 'this checkout does not have 95a520ae7'; exit 1; }
# Only the probe and the package name may differ from the final commit in what goes into the app.
DIFF=$(git diff --name-only "$WANT" HEAD -- packages package.json pnpm-lock.yaml pnpm-workspace.yaml patches | sed 's#.*/##' | sort | tr '\n' ' ')
[ "$DIFF" = "MeasureProbe.kt SpeechSync.kt TitlePlayback.kt ViewingActivity.kt finder-app.gradle " ] || { echo "the app differs from 95a520ae7 in: $DIFF"; exit 1; }
: "${JAVA_HOME:?}" "${ANDROID_HOME:?}"; export ANDROID_SDK_ROOT="$ANDROID_HOME" ANDROID_NDK_HOME="$ANDROID_HOME/ndk/27.1.12297006"
[ -d "$ANDROID_NDK_HOME" ] || { echo 'NDK 27.1.12297006 is missing'; exit 1; }
unset EXPO_PUBLIC_FINDER_LAB  # the lab app is another one
export FINDER_UPDATES_URL=http://127.0.0.1:9/none  # no update may swap the JavaScript in the middle
export EXPO_NO_GIT_STATUS=1
pnpm install --frozen-lockfile
cd packages/finder
pnpm exec expo prebuild --clean --platform android --no-install
cd android
./gradlew assembleDebug -PfinderFixture -PfinderNoEngine --console=plain --max-workers=4 --no-daemon
APK=$OUT/new-unsigned-here.apk; cp app/build/outputs/apk/debug/Finder-debug.apk "$APK"
T=$ANDROID_HOME/build-tools/36.0.0
B=$("$T/aapt" dump badging "$APK"); grep -E '^(package|native-code)' <<<"$B"
grep -q "^package: name='cloud.temestudo.finder.fixture.t5465'" <<<"$B" || { echo 'WRONG PACKAGE'; exit 1; }
FILES=$(unzip -Z1 "$APK")  # into a variable: grep -q would cut the pipe and fail it
grep -q '^assets/index.android.bundle$' <<<"$FILES" || { echo 'NO JAVASCRIPT INSIDE'; exit 1; }
N=0; for d in $(grep -E '^classes[0-9]*\.dex$' <<<"$FILES"); do N=$((N + $(unzip -p "$APK" "$d" | grep -ac 'FinderMeasure' || true))); done
[ "$N" -gt 0 ] || { echo 'THE PROBE IS NOT INSIDE'; exit 1; }
echo "commit $(git rev-parse HEAD)"; sha256sum "$APK"
"$T/apksigner" verify --print-certs "$APK" | grep 'certificate SHA-256'
echo 'old.apk (1147) has: cccfac9fc283ec036ed0b75836a72adb42cd7d6194eb1417809d24be49718b2d'
echo 'Another digest here is expected. Do not copy a keystore: send this APK to WIN-6M5JNNS9AOU, which signs it again with sign-final.sh.'
