#!/usr/bin/env bash
set -euo pipefail
unset FINDER_RELEASE_NOTES
cd "$(dirname "$0")"
export PATH="$ANDROID_HOME/build-tools/36.0.0:$PATH"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
root="$work/android"
PASS=$(openssl rand -hex 16)
export PASS
for key in previous other; do
  keytool -genkeypair -alias fixture -keyalg RSA -dname CN=fixture -keystore "$work/$key" -storepass:env PASS 2>/dev/null
done
fixture() {
  cat > "$work/AndroidManifest.xml" <<XML
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="cloud.temestudo.finder" android:versionCode="$1" android:versionName="v$1"><uses-sdk android:minSdkVersion="24"/><application/></manifest>
XML
  aapt package -f -M "$work/AndroidManifest.xml" -I "$ANDROID_HOME/platforms/android-36/android.jar" -F "$work/raw.apk" "$work/files"
  apksigner sign --ks "$work/$2" --ks-pass env:PASS --out "$work/$1.apk" "$work/raw.apk"
}
mkdir -p "$work/files/lib/"{armeabi-v7a,arm64-v8a}
touch "$work/files/lib/"{armeabi-v7a,arm64-v8a}/libfixture.so
# The app's public certificate goes along at its own path (#2867).
finder="$work/tree/packages/finder"
mkdir -p "$finder/certs"
cp ../LICENSE ../NOTICE "$finder"
cp ../certs/updates.pem "$finder/certs"
tar czf "$work/source.tar.gz" -C "$work/tree" packages
echo nine > "$work/Finder-28.dm"
echo twelve > "$work/Finder-31.dm"
fixture 1085 previous
fixture 1086 previous
stage() {
  node channels.ts test "$root" "$work/1085.apk" "$work/$1.apk" "$work/source.tar.gz"
}
# Replace both operator inputs just after tar has inspected the archive.
mkdir "$work/bin"
cat > "$work/bin/tar" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
"$real_tar" "$@"
printf 'replacement' > "$inputs/1086.apk"
printf 'replacement' > "$inputs/source.tar.gz"
SH
chmod +x "$work/bin/tar"
cp "$work/1086.apk" "$work/original.apk"
cp "$work/source.tar.gz" "$work/original.tar.gz"
real_tar=$(command -v tar) inputs="$work" PATH="$work/bin:$PATH" stage 1086
grep -qx replacement "$work/1086.apk"
grep -qx replacement "$work/source.tar.gz"
mv "$work/original.apk" "$work/1086.apk"
mv "$work/original.tar.gz" "$work/source.tar.gz"
cmp "$work/source.tar.gz" "$root/teste/source.tar.gz"
cmp "$work/1086.apk" "$root/teste/Finder.apk"
test ! -e "$root/estavel"
cmp "$work/Finder-28.dm" "$root/teste/Finder-28.dm"
cmp "$work/Finder-31.dm" "$root/teste/Finder-31.dm"
echo corrupt >> "$root/teste/Finder-28.dm"
if node channels.ts promote "$root" "$work/1085.apk" 1086 2>/dev/null; then exit 1; fi
test ! -e "$root/estavel"
cp "$work/Finder-28.dm" "$root/teste/Finder-28.dm"
node channels.ts promote "$root" "$work/1085.apk" 1086
export FINDER_RELEASE_NOTES="Busca mais rápida"
fixture 1087 previous
stage 1087
grep -q "Busca mais rápida" "$root/teste/versions.json"
cmp "$work/1086.apk" "$root/estavel/Finder.apk"
cmp "$work/1087.apk" "$root/teste/Finder.apk"
grep -q '1087/Finder.apk' "$root/teste/index.html"
grep -q '1087/source.tar.gz' "$root/teste/index.html"
# An earlier version stays in the history with no download: the server may have deleted it.
grep -q 'v1086 · 1086' "$root/teste/index.html"
if grep -q 'android/1086/' "$root/teste/index.html"; then exit 1; fi
fixture 1088 other
if stage 1088 2>/dev/null; then exit 1; fi
# Any other *.pem, and any other content under the certificate's name, stops.
fixture 1088 previous
refuses() {
  tar czf "$work/private.tar.gz" -C "$work/tree" packages
  if node channels.ts test "$root" "$work/1085.apk" "$work/1088.apk" "$work/private.tar.gz" 2> "$work/refusal"; then exit 1; fi
  grep -q 'Review private files' "$work/refusal"
  test ! -e "$root/1088"
}
cp ../certs/updates.pem "$finder/certs/other.pem"
refuses
rm "$finder/certs/other.pem"
cp ../certs/updates.pem "$finder/updates.pem"
refuses
rm "$finder/updates.pem"
openssl genpkey -algorithm RSA -out "$finder/certs/updates.pem" 2>/dev/null
refuses
fixture 1088 other
fixture 1089 other
if node channels.ts test "$root" "$work/1088.apk" "$work/1089.apk" "$work/source.tar.gz" 2>/dev/null; then exit 1; fi
cmp "$work/1087.apk" "$root/teste/Finder.apk"
if stage 1086 2>/dev/null; then exit 1; fi
fixture 1089 previous
if node channels.ts test "$root" "$work/1085.apk" "$work/1089.apk" "$work/previous" 2>/dev/null; then exit 1; fi
test ! -e "$root/1089"
rm "$work/files/lib/armeabi-v7a/libfixture.so"
fixture 1090 previous
if stage 1090 2>/dev/null; then exit 1; fi
printf 'corrupt' >> "$root/teste/Finder.apk"
if node channels.ts promote "$root" "$work/1085.apk" 1087 2>/dev/null; then exit 1; fi
cmp "$work/1086.apk" "$root/estavel/Finder.apk"
cp "$work/1087.apk" "$root/teste/Finder.apk"
node channels.ts promote "$root" "$work/1085.apk" 1087
