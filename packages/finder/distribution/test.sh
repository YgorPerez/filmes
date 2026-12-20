#!/usr/bin/env bash
set -euo pipefail
unset FINDER_OTA_KEY FINDER_RELEASE_NOTES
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
tar czf "$work/source.tar.gz" -C .. LICENSE NOTICE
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
node channels.ts promote "$root" "$work/1085.apk" 1086
mkdir -p "$work/files/assets"
openssl genrsa -out "$work/key" 2048 2>/dev/null
export FINDER_OTA_KEY="$work/key" FINDER_RELEASE_NOTES="Busca mais rápida"
openssl pkey -in "$work/key" -pubout -outform DER | base64 -w0 > "$work/files/assets/ota.pub"
printf "%064d" 1 > "$work/files/assets/runtime.txt"
printf "fixture" > "$work/files/assets/index.android.bundle"
fixture 1087 previous
stage 1087
cmp "$work/files/assets/index.android.bundle" "$root/teste/index.android.bundle"
grep -q "Busca mais rápida" "$root/teste/versions.json"
grep -q "teste" "$root/teste/versions.json"
cmp "$work/1086.apk" "$root/estavel/Finder.apk"
cmp "$work/1087.apk" "$root/teste/Finder.apk"
grep -q '1086/source.tar.gz' "$root/teste/index.html"
grep -q '1087/Finder.apk' "$root/teste/index.html"
fixture 1088 other
if stage 1088 2>/dev/null; then exit 1; fi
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
printf 'corrupt' >> "$root/teste/index.android.bundle"
if node channels.ts promote "$root" "$work/1085.apk" 1087 2>/dev/null; then exit 1; fi
cmp "$work/1086.apk" "$root/estavel/Finder.apk"
cp "$work/files/assets/index.android.bundle" "$root/teste/index.android.bundle"
node channels.ts promote "$root" "$work/1085.apk" 1087
node --input-type=module - "$root/estavel/versions.json" "$work/files/assets/ota.pub" <<'JS'
import { readFileSync } from 'node:fs'
import { verify } from 'node:crypto'
import assert from 'node:assert/strict'
const [release] = JSON.parse(readFileSync(process.argv[2]))
const key = { key: Buffer.from(readFileSync(process.argv[3], 'utf8'), 'base64'), format: 'der', type: 'spki' }
const {runtime, sha256, signature} = release.estavel
const bytes = Buffer.from(signature, 'base64')
for (const channel of ['estavel', 'teste']) {
  const message = Buffer.from(`finder-v1:${channel}:1087:${runtime}:${sha256}`)
  assert.equal(verify('sha256', message, key, bytes), channel === 'estavel')
}
JS
