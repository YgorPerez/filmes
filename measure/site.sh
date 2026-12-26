#!/usr/bin/env bash
# site.sh <pairs: name=commit …> -- <scenarios…>: builds each version, serves all, measures them in turns.
set -euo pipefail
root=$(git rev-parse --show-toplevel); mkdir -p ~/trees; port=21000; args=''; first=''
while [ "$1" != -- ]; do
  name=${1%%=*} commit=${1#*=}; shift
  tree=$HOME/trees/site-$name
  if [ ! -d "$tree" ]; then
    git -C "$root" worktree add --detach "$tree" "$(git -C "$root" rev-parse --verify -q "$commit" || git -C "$root" rev-parse "origin/$commit")" > /dev/null
    [ -z "${FIXTURE:-}" ] || git -C "$tree" checkout -q "$FIXTURE" -- tests/fixture
    (cd "$tree" && pnpm install --frozen-lockfile --prefer-offline > /tmp/i-$name.log 2>&1 && cd frontend && pnpm run build > /tmp/b-$name.log 2>&1) || { tail -30 /tmp/[ib]-$name.log; exit 1; }
  fi
  (cd "$tree/frontend"; E2E_PORT=$port E2E_GOOGLE_PORT=$((port + 1)) E2E_SPECS=home.e2e.ts nohup node "$root/measure/serve-site.mjs" > /tmp/s-$name.log 2>&1 &)
  for i in $(seq 90); do grep -q READY /tmp/s-$name.log 2> /dev/null && break; sleep 1; done
  origin=$(sed -n 's/^READY //p' /tmp/s-$name.log); [ -n "$origin" ] || { cat /tmp/s-$name.log; exit 1; }
  echo "$name $(git -C "$tree" log -1 --format='%h %s') $origin"
  args="$args${args:+,}$name=$origin=$((port + 1))"; first=${first:-$tree}; port=$((port + 100))
done
shift
cd "$first/frontend"
node "$root/measure/site.mjs" "$args" "$@"
pkill -f serve-site.mjs || true; pkill -f .output/server/index.mjs || true
