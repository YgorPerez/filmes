#!/usr/bin/env bash
# One APK release, a step at a time, on the machine that has the signing keys. `frontend/scripts/finder-release.ts`
# runs the steps in order, holds the lock and does what is on the server (README, "Canais Android").
#
#   release.sh check | prepare <sha> | build | test | promote | verify teste|estavel
#
# From the environment: RELEASE_DIR (this release's own folder), PREVIOUS_DIR (the last one's), RELEASE_REPO (a clone
# that has the commit), RELEASE_CODE, RELEASE_NAME, TESTE and ESTAVEL (the codes the channels point to now) and
# RELEASE_SITE. Never enable tracing: the build reads the signing passwords.
set +x
set -Eeuo pipefail
umask 077
D=$RELEASE_DIR P=$PREVIOUS_DIR CODE=$RELEASE_CODE NAME=$RELEASE_NAME
cd "$D"
keys=${FINDER_KEYS:-$HOME/.config/finder-tv}
old=$P/web/$TESTE/Finder.apk
mkdir -p tmp
export TMPDIR=$D/tmp TMP=$D/tmp TEMP=$D/tmp GOTMPDIR=$D/tmp
export JAVA_HOME=${JAVA_HOME:-/usr/lib/jvm/java-21-openjdk-amd64} ANDROID_HOME=${ANDROID_HOME:-$HOME/Android/Sdk}
export JAVA_TOOL_OPTIONS="-XX:-UsePerfData -Djava.io.tmpdir=$TMPDIR" ANDROID_NDK_HOME=$ANDROID_HOME/ndk/27.1.12297006
export PATH="$ANDROID_HOME/build-tools/36.0.0:$HOME/.local/go1.27.5/bin:$JAVA_HOME/bin:$PATH"
unset FINDER_RELEASE_STORE_FILE FINDER_RELEASE_STORE_PASSWORD FINDER_RELEASE_KEY_ALIAS FINDER_RELEASE_KEY_PASSWORD
trap 'echo "release.sh $1: failed at line $LINENO" >&2' ERR

pin=packages/finder/modules/finder-device/android/engine/pin.env

quietly() { # <log> <command…>: its output only when it fails
  local log=tmp/$1.log
  shift
  "$@" > "$log" 2>&1 || { tail -40 "$log" >&2; return 1; }
}

check() {
  for f in java node pnpm go aapt apksigner unzip; do command -v "$f" > /dev/null; done
  for f in release.env finder-release.jks; do
    test -s "$keys/$f"
    test "$(stat -c %a "$keys/$f")" = 600
  done
  (cd "$P/source/dependencies" && sha256sum --quiet -c SHA256SUMS)
  (cd "$P/web/$TESTE" && sha256sum --quiet -c "$P/teste.sha256")
  apksigner verify "$old" > /dev/null
}

verify_apk() { # the signer, the version, the architectures and the updates of Finder.apk
  apksigner verify --print-certs Finder.apk | grep 'certificate SHA-256 digest:' > tmp/new.cert
  apksigner verify --print-certs "$old" | grep 'certificate SHA-256 digest:' | cmp - tmp/new.cert
  aapt dump badging Finder.apk > tmp/badging
  grep -qF "package: name='cloud.temestudo.finder' versionCode='$CODE' versionName='$NAME'" tmp/badging
  if grep -q application-debuggable tmp/badging; then return 1; fi
  grep -qFx "native-code: 'arm64-v8a' 'armeabi-v7a'" tmp/badging
  grep -q leanback-launchable-activity tmp/badging
  unzip -tq Finder.apk > /dev/null
  for f in LICENSE NOTICE; do unzip -p Finder.apk "assets/$f" | cmp - "source/packages/finder/$f"; done
  for abi in arm64-v8a armeabi-v7a; do unzip -p Finder.apk "lib/$abi/librivulet-engine.so" > /dev/null; done
  aapt dump xmltree Finder.apk AndroidManifest.xml > tmp/manifest
  grep -q "$RELEASE_SITE/app/atualizacao" tmp/manifest
  grep -q 'BEGIN CERTIFICATE' tmp/manifest
  # The runtime version CI publishes the updates for.
  unzip -p Finder.apk assets/fingerprint > tmp/fingerprint
  grep -Eqx '[a-f0-9]{40,64}' tmp/fingerprint
  (cd src/packages/finder && pnpm exec expo-updates runtimeversion:resolve --platform android) |
    node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).runtimeVersion)' |
    cmp - tmp/fingerprint
}

case ${1:-} in
check) check ;;
prepare)
  [[ $2 =~ ^[a-f0-9]{40}$ ]]
  mkdir source
  git -C "$RELEASE_REPO" archive "$2" | tar -xf - -C source
  # The one certificate the channels allow: public, and the build needs it.
  test "$(find source \( -type l -o -iname '.env*' -o -iname '*.pem' -o -iname '*.key' -o -iname '*.jks' -o -iname '*.p12' -o -iname '*.keystore' -o -iname '*.sqlite*' -o -name local.properties -o -name local.toml \) -print)" = source/packages/finder/certs/updates.pem
  grep -q 'BEGIN CERTIFICATE' source/packages/finder/certs/updates.pem
  if grep -q 'PRIVATE KEY' source/packages/finder/certs/updates.pem; then exit 1; fi
  # Another engine needs its own sources beside it: that release is by hand.
  cmp "source/$pin" "$P/source/$pin"
  node -e 'const v = JSON.parse(require("fs").readFileSync(process.argv[1])); if (v.code !== +process.argv[2] || v.name !== process.argv[3]) process.exit(1)' \
    source/packages/finder/app-version.json "$CODE" "$NAME"
  cp -a source src
  cp -a "$P/source/dependencies" source/
  sed -E "s/[0-9a-f]{40}/$2/" "$P/source/ANDROID-RELEASE.md" > source/ANDROID-RELEASE.md
  grep -q "$2" source/ANDROID-RELEASE.md
  tar czf source.tar.gz -C source .
  # Expo asks git whether android/ is generated: without it the APK gets another runtime version than the updates.
  (cd src && git init -q && git add -A && git -c user.name=release -c user.email=release@localhost commit -qm source)
  quietly install pnpm --dir src install --frozen-lockfile
  sha256sum source.tar.gz > prepared.sha256
  ;;
build)
  sha256sum --quiet -c prepared.sha256
  quietly prebuild pnpm --dir src/packages/finder run prebuild
  signed() {
    cd src/packages/finder/android
    set -a
    # shellcheck source=/dev/null
    source "$keys/release.env"
    set +a
    export FINDER_RELEASE_STORE_FILE="$keys/finder-release.jks"
    ./gradlew --no-daemon --no-build-cache --max-workers=6 assembleRelease
  }
  (signed) > tmp/build.log 2>&1 || { tail -40 tmp/build.log >&2; exit 1; }
  cp src/packages/finder/android/app/build/outputs/apk/release/Finder-release.apk Finder.apk
  verify_apk
  sha256sum Finder.apk source.tar.gz > SHA256SUMS
  ;;
test)
  sha256sum --quiet -c SHA256SUMS
  grep -q '[^[:space:]]' notes.txt
  rm -rf web
  mkdir web
  cp -a "$P/web/$TESTE" web/
  test -d "web/$ESTAVEL" || cp -a "$P/web/$ESTAVEL" web/
  ln -s "$TESTE" web/teste
  ln -s "$ESTAVEL" web/estavel
  # channels.ts reads the updates certificate beside it, from src.
  FINDER_RELEASE_NOTES=$(cat notes.txt) quietly test \
    node src/packages/finder/distribution/channels.ts test "$D/web" "$old" "$D/Finder.apk" "$D/source.tar.gz"
  (cd "web/$CODE" && sha256sum --quiet -c ../../SHA256SUMS && sha256sum Finder.apk index.html versions.json source.tar.gz) > tmp/staged
  mv tmp/staged teste.sha256
  ;;
promote)
  (cd "web/$CODE" && sha256sum --quiet -c ../../teste.sha256)
  test "$(readlink web/estavel)" = "$CODE" ||
    node src/packages/finder/distribution/channels.ts promote "$D/web" "$P/web/$ESTAVEL/Finder.apk" "$CODE"
  ;;
verify)
  [[ $2 == teste || $2 == estavel ]]
  while read -r hash f; do
    curl --fail --silent --show-error --max-time 600 -H 'Accept-Encoding: identity' -o tmp/download "$RELEASE_SITE/android/$2/$f"
    test "$hash" = "$(sha256sum tmp/download | cut -d' ' -f1)"
    rm tmp/download
  done < teste.sha256
  ;;
*)
  echo "check | prepare <sha> | build | test | promote | verify teste|estavel" >&2
  exit 2
  ;;
esac
