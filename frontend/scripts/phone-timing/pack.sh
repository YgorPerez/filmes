#!/bin/bash
# The folder another machine runs, from the pack of the e2e: pack.sh <pack> <folder>
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd); front=$(cd "$here/../.." && pwd); root=$(cd "$front/.." && pwd)
pack=$1; to=$2
[ ! -e "$to" ] || { echo "$to exists" >&2; exit 1; }
mkdir -p "$to/site/frontend/e2e" "$to/site/tests/fixture"
cp "$here"/servers.mjs "$here"/bind-local.mjs "$here"/site-env.json "$to/"
cp -r "$pack/data" "$pack/pictures" "$to/"
cp -r "$front/.output" "$to/site/frontend/"
rm -rf "$to"/site/frontend/.output/server/source-maps
cp "$front"/e2e/{fake-google,compressed-site,end-with-parent,cinema-listings,live-clock}.ts "$to/site/frontend/e2e/"
git -C "$root" ls-files -z frontend/e2e | grep -zE '\.(webm|mkv|mp4|srt|ass|vtt|m4s|m3u8)$|fixture-hls/' | (cd "$root" && xargs -0 cp --parents -t "$to/site")
echo '{"type":"module"}' > "$to/site/frontend/package.json"
cp -r "$root/tests/fixture/catalogo" "$root/tests/fixture/gravacoes" "$to/site/tests/fixture/"
for db in $(find "$to/data" -name '*.sqlite'); do
  node -e 'const {DatabaseSync}=require("node:sqlite");const d=new DatabaseSync(process.argv[1]);d.exec("PRAGMA wal_checkpoint(TRUNCATE)");const r=d.prepare("PRAGMA integrity_check").get();if(r.integrity_check!=="ok")throw new Error(process.argv[1]);d.close()' "$db"
done
