#!/usr/bin/env bash
# Proves in the log what an APK is, and that nothing private is in it.
#   check-apk.sh <apk> <package> <origin> <commit> <repository> <debug keystore>
# The log is public: a finding is told by its kind and its file, never quoted.
set -euo pipefail
apk=$1 package=$2 origin=$3 commit=$4 repo=$5 keystore=$6
tools=$(ls -d "$ANDROID_HOME"/build-tools/*/ | sort -V | tail -1)
bad=0
wrong() { echo "::error::$(basename "$apk"): $*"; bad=1; }
expect() { # what got wanted
  echo "$1: $2"
  [[ $2 == "$3" ]] || wrong "$1 is $2, not $3"
}
echo "commit: $commit"
[[ $(git -C "$repo" rev-parse HEAD) == "$commit" ]] || wrong 'the checkout is of another commit'

badging=$("${tools}aapt2" dump badging "$apk")
field() { sed -nE "s/^package:.* $1='([^']*)'.*/\1/p" <<< "$badging"; }
version() { node -p "require('$repo/packages/finder/app-version.json').$1"; }
expect 'package' "$(field name)" "$package"
expect 'versionCode' "$(field versionCode)" "$(version code)"
# It is installed over the build of 2811faad1, and keeps what that one saved.
[[ $(field versionCode) =~ ^[0-9]+$ ]] && (( $(field versionCode) >= 1145 )) && echo 'versionCode is 1145 or more' || wrong 'versionCode is below 1145: it would not install over the last one'
case "$(field name)" in cloud.temestudo.finder.fixture | cloud.temestudo.finder.debug) ;; *) wrong 'the package is none of the two' ;; esac
expect 'versionName' "$(field versionName)" "$(version name)"
expect 'ABIs' "$(sed -nE 's/^native-code: //p' <<< "$badging")" "'arm64-v8a' 'armeabi-v7a'"
grep -E '^(minSdkVersion|sdkVersion|targetSdkVersion|application-debuggable|leanback-launchable-activity)' <<< "$badging" || true

out=$(mktemp -d)
unzip -q "$apk" -d "$out"
echo 'native libraries of each ABI:'
for abi in "$out"/lib/*/; do echo "  $(basename "$abi"): $(ls "$abi" | wc -l)"; done
diff <(ls "$out/lib/arm64-v8a") <(ls "$out/lib/armeabi-v7a") || wrong 'one ABI lacks a library'

# The address the Kotlin code calls is a constant of the module's BuildConfig.
origins=$(for dex in "$out"/classes*.dex; do
  "${tools}dexdump" "$dex" | awk '/Class descriptor/ { own = /cloud\/temestudo\/finder[^;]*\/BuildConfig;|cloud\/temestudo\/finder\/BuildConfig;/ }
    own && /name +: .ORIGIN./ { name = 1 } own && name && /value +:/ { sub(/.*value +: /, ""); gsub(/"/, ""); print; name = 0 }'
done | sort -u)
expect 'the origin it talks to' "$origins" "$origin"
echo 'expo-updates, as the manifest in the APK has it:'
updates=$("${tools}aapt2" dump xmltree "$apk" --file AndroidManifest.xml | awk '
  /:name\(/ { name = ""; if (match($0, /="expo\.modules\.updates\.[A-Z_]+"/)) name = substr($0, RSTART + 2, RLENGTH - 3) }
  /:value\(/ && name { value = $0; sub(/.*:value\([^)]*\)=/, "", value); sub(/ \(Raw:.*/, "", value); print name "=" substr(value, 1, 90); name = "" }')
sed 's/^/  /' <<< "$updates"
echo "  the runtime version in its assets: $(cat "$out/assets/fingerprint" 2> /dev/null || echo none)"
# Off, it runs the JavaScript it carries and asks for no other.
grep -qx 'expo.modules.updates.ENABLED=false' <<< "$updates" || wrong 'its JavaScript updates are not off'
[[ -s $out/assets/index.android.bundle ]] || wrong 'it carries no JavaScript'
js=$(sha256sum < "$out/assets/index.android.bundle" | cut -d' ' -f1)
echo "SHA-256 of the JavaScript it carries: $js"
echo "$js" > "$apk.js"

echo 'signature:'
certs=$("${tools}apksigner" verify --print-certs "$apk")
grep -E 'certificate (DN|SHA-256)' <<< "$certs"
print=$(sed -nE 's/.*certificate SHA-256 digest: ([0-9a-f]+)/\1/p' <<< "$certs" | sort -u)
key=$(keytool -list -v -keystore "$keystore" -storepass android 2> /dev/null | sed -nE 's/.*SHA256: ([0-9A-F:]+)/\1/p' | tr -d : | tr A-F a-f)
expect 'signed by the debug key of the generated project' "$print" "$key"
# React Native's debug key, which its public template holds.
if [[ $print == fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c ]]; then
  echo 'this is the public debug key of the React Native template: a later CI build updates this one in place'
else
  wrong 'it is not the public debug key of the template'
fi
grep -q 'CN=Android Debug' <<< "$certs" || wrong 'the certificate is not one of a debug key'
echo "$print" > "$apk.cert"

echo 'files, by folder:'
(cd "$out" && find . -type f | sed -E 's|^\./||; s|^([^/]+/[^/]+)/.*|\1/|' | sort | uniq -c | sort -rn | head -60)
echo 'files at the top and in assets:'
(cd "$out" && find . -maxdepth 1 -type f -printf '%s %P\n'; find assets -type f ! -name 'country-*.png' -printf '%s %p\n' | head -80; echo "$(find assets -name 'country-*.png' | wc -l) flags")
names=$(cd "$out" && find . -type f | grep -iE '(^|/)\.env|\.(jks|keystore|p12|pfx|key|sqlite3?|db|toml)$|users\.sqlite|google-services|credentials' || true)
[[ -z $names ]] || wrong "files with a private kind of name: $names"
find "$out" -type f \( -name '*.pem' -o -name '*.crt' \) -printf 'certificate: %P\n'

scan() { # name pattern
  local files
  files=$(cd "$out" && LC_ALL=C grep -rlaE -e "$2" . || true)
  if [[ -n $files ]]; then wrong "$1 in: $(tr '\n' ' ' <<< "$files")"; else echo "no $1"; fi
}
scan 'private key' '-----BEGIN [A-Z ]*PRIVATE KEY-----[[:space:]\\nr]*[A-Za-z0-9+/]{40}'
scan 'GitHub token' '(gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50})'
scan 'Google key or client' '(AIza[0-9A-Za-z_-]{35}|[0-9]{8,}-[a-z0-9]{32}\.apps\.googleusercontent\.com|GOCSPX-[A-Za-z0-9_-]{20})'
scan 'AWS, Slack or AI key' '(^|[^A-Za-z0-9+/])(AKIA[0-9A-Z]{16}([^A-Za-z0-9+/=]|$)|xox[abpr]-[0-9A-Za-z-]{20}|sk-(ant|proj)-[A-Za-z0-9_-]{20})'
scan 'token in a web address' 'https?://[A-Za-z0-9._-]+:[A-Za-z0-9._-]{6,}@[a-z]'
scan 'release signing variable with a value' 'FINDER_RELEASE_(STORE|KEY)_PASSWORD=.'
scan 'name of a private store' '(users\.sqlite|filmes-dados|local\.toml)'

echo 'e-mail addresses, the name cut to its first letter, by file:'
(cd "$out" && LC_ALL=C grep -raoE '\b[A-Za-z][A-Za-z0-9._+-]{2,40}@[A-Za-z0-9-]{2,}(\.[A-Za-z0-9-]+)*\.(com|org|net|br|io|dev|me|edu|cloud|de|fr|cz|cn|uk|ru|jp|info|eu)\b' . || true) \
  | sort | uniq -c | sort -rn | sed -E 's/:([A-Za-z])[A-Za-z0-9._+-]+@/: \1***@/' | head -80
echo 'home folders named in it, and how many files of each kind have them:'
# runner is this job; expo is where Expo builds the libraries it publishes.
homes() { (cd "$out" && LC_ALL=C grep -raoE '(/home/|/Users/|[A-Za-z]:\\+Users\\+)[A-Za-z0-9._-]{2,}' . || true); }
homes | grep -E ':/home/(runner|expo)$' | sort -u | sed -E 's|^\./||; s|^lib/[^/]+/|lib/*/|' | sort -u | head -40 || true
others=$(homes | grep -vE ':/home/(runner|expo)$|^$' | sed -E 's|(/home/.\|/Users/.\|Users\\+.)[A-Za-z0-9._-]+$|\1***|' | sort | uniq -c || true)
[[ -z $others ]] || { echo '::warning::other home folders'; echo "$others" | head -40; }
rm -rf "$out"
exit "$bad"
