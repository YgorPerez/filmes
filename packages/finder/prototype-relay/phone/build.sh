#!/usr/bin/env bash
# PROTOTYPE #4925: the SDK's tools alone. $1 = a folder with lib/arm64-v8a/*.so taken from a built Finder APK; the APK lands there.
set -euo pipefail
cd "$(dirname "$0")"
S=${ANDROID_HOME:-$HOME/Android/Sdk}; B=$S/build-tools/36.0.0; J=$S/platforms/android-36/android.jar; O=$1
rm -rf "$O/c"; mkdir -p "$O/c"
"$B/aapt2" link -o "$O/u.apk" -I "$J" --manifest AndroidManifest.xml
javac -nowarn -source 17 -target 17 -cp "$J" -d "$O/c" src/cloud/temestudo/finder/*.java
"$B/d8" --min-api 26 --lib "$J" --output "$O" $(find "$O/c" -name '*.class')
(cd "$O" && zip -q u.apk classes.dex lib/arm64-v8a/*.so)
"$B/zipalign" -f 4 "$O/u.apk" "$O/proto.apk"
"$B/apksigner" sign --ks ~/.android/debug.keystore --ks-pass pass:android "$O/proto.apk"
ls -la "$O/proto.apk"
