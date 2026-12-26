#!/usr/bin/env bash
# Android TV's own system is for 32 bits: after patch-app.sh, in packages/finder, the app is built for it.
set -euo pipefail
sed -i "s/'x86_64'/'x86'/" plugins/finder-app.gradle plugins/with-finder-android.cjs modules/finder-device/android/build.gradle
grep -n "'x86'" plugins/finder-app.gradle plugins/with-finder-android.cjs modules/finder-device/android/build.gradle
