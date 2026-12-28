#!/usr/bin/env bash
# The top folders of the bundle, and that nothing private is in it. The log is
# public: a finding is told by its kind and its file.
set -euo pipefail
cd "$1"
bad=0
echo 'top folders:'
for one in * frontend/* frontend/.output/*; do [[ -e $one ]] && echo "  $(du -sh "$one" | tr '\t' ' ')"; done
names=$(find . -type f | grep -iE '(^|/)\.env($|\.)|local\.toml$|users\.sqlite|filmes-dados|\.(jks|keystore|p12|pfx|sqlite3?|db)$|(^|/)\.git(/|$)' || true)
if [[ -n $names ]]; then echo "::error::private kinds of file: $names"; bad=1; else echo 'no .env, local.toml, users.sqlite, filmes-dados, database, keystore or .git'; fi
find . -type l | grep . && { echo '::error::a link'; bad=1; } || echo 'no links'
scan() {
  local files
  files=$(LC_ALL=C grep -rlaE --exclude=node.exe --exclude-dir=check -e "$2" . || true)
  if [[ -n $files ]]; then echo "::error::$1 in: $(tr '\n' ' ' <<< "$files")"; bad=1; else echo "no $1"; fi
}
scan 'private key' '-----BEGIN [A-Z ]*PRIVATE KEY-----[[:space:]\\nr]*[A-Za-z0-9+/]{40}'
scan 'GitHub token' '(gh[pousr]_[A-Za-z0-9]{36}|github_pat_[A-Za-z0-9_]{50})'
scan 'Google key or client' '(AIza[0-9A-Za-z_-]{35}|[0-9]{8,}-[a-z0-9]{32}\.apps\.googleusercontent\.com|GOCSPX-[A-Za-z0-9_-]{20})'
scan 'AWS, Slack or AI key' '(^|[^A-Za-z0-9+/])(AKIA[0-9A-Z]{16}([^A-Za-z0-9+/=]|$)|xox[abpr]-[0-9A-Za-z-]{20}|sk-(ant|proj)-[A-Za-z0-9_-]{20})'
echo 'e-mail addresses outside the packages, by domain:'
(LC_ALL=C grep -rohaE --exclude=node.exe --exclude-dir=node_modules '\b[A-Za-z][A-Za-z0-9._+-]*@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.(com|org|net|br|io|dev|me|cloud)\b' . || true) | sed 's/.*@//' | sort | uniq -c | sort -rn | head -30
exit "$bad"
