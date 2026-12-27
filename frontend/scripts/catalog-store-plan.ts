// What `catalog:store` (`catalog-store.ts`) runs on the VPS, whose folder is
// `/opt/filmes/catalog` (#4077), readable by root alone:
//
//   <sha256>/<name>       a file, as in the catalog folder of the engine;
//   <sha256>/<name>.part  one still on its way up, which rsync resumes;
//   manifests/<version>   the files the database `<version>` was built from,
//                         one `<sha256> <bytes> <name>` a line;
//   cache                 the same line, for the sources' cache.
//
// `db-live` and `db-previous` name the databases, so the store knows which
// manifests are in use without being told of a swap or a rollback.

import {
  checkVersion,
  DISK_MARGIN,
  LOCK,
  vpsPaths,
  type VpsPaths,
} from './deploy-plan.ts'

/** A file of the store: what the manifest pins, or the sources' cache. */
export type StoredFile = { name: string; sha256: string; bytes: number }

/** The name of the sources' cache in the store. */
export const CACHE_NAME = 'sources-cache.sqlite'

/** Every one of these goes into a script. */
export function checkFile({ name, sha256, bytes }: StoredFile) {
  if (
    !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(name) ||
    !/^[0-9a-f]{64}$/.test(sha256) ||
    !Number.isSafeInteger(bytes) ||
    bytes <= 0
  )
    throw new Error(`The manifest does not pin ${JSON.stringify(name)} right.`)
}

const lineOf = ({ sha256, bytes, name }: StoredFile) =>
  `${sha256} ${bytes} ${name}`

/** The files as a manifest of the store. */
export const linesOf = (files: readonly StoredFile[]) =>
  files.map(lineOf).toSorted().join('\n')

/** Where a file is on the VPS; `.part` until it is checked. */
export const storedPath = ({ sha256, name }: StoredFile, paths: VpsPaths) =>
  `${paths.catalog}/${sha256}/${name}`

/** `sha_of <file>`: its SHA-256, read 8 MB at a time with a pause after each,
 * when nothing else wants the CPU or the disk. The VPS has one vCPU, and the
 * sources' cache has 590 MB (#4080). `nocache` leaves the memory to the pages
 * of the live database. */
const SHA_OF = String.raw`sha_of() {
  { SIZE=$(stat -c %s "$1")
    for ((AT = 0; AT * 8388608 < SIZE; AT++)); do
      nice -n 19 ionice -c 3 dd if="$1" bs=8M skip="$AT" count=1 iflag=fullblock,nocache status=none
      sleep 0.1
    done
  } | nice -n 19 sha256sum | cut -d' ' -f1
}
`

/** What the VPS has of `files`, only reading: `stored <sha256>` for each one
 * that is whole, `part <sha256> <bytes>` for one still on its way up, and
 * `cache <line>` for the sources' cache it keeps. */
export function lookScript(
  files: readonly StoredFile[],
  paths: VpsPaths = vpsPaths(),
) {
  return String.raw`${SHA_OF}STORE="${paths.catalog}"
if [ -f "$STORE/cache" ]; then echo "cache $(cat "$STORE/cache")"; fi
while read -r SHA BYTES NAME; do
  FILE="$STORE/$SHA/$NAME"
  if [ -f "$FILE" ] && [ "$(sha_of "$FILE")" = "$SHA" ]; then
    echo "stored $SHA"
  elif [ -f "$FILE.part" ]; then
    echo "part $SHA $(stat -c %s "$FILE.part")"
  fi
done <<'FILES'
${linesOf(files)}
FILES
`
}

/** What a send asks before anything goes up, only reading: the live database
 * and the previous one, the size of the bigger of them, the free disk, and
 * the files the store already has for the database `version`, or for the live
 * one (`pinned <line>`). */
export function sendLookScript({
  version,
  files,
  paths = vpsPaths(),
}: {
  version?: string
  files: readonly StoredFile[]
  paths?: VpsPaths
}) {
  if (version !== undefined) checkVersion(version)
  const db = `${paths.data}/db`
  return String.raw`LIVE=$(cat db-live 2>/dev/null || true)
PREVIOUS=$(cat db-previous 2>/dev/null || true)
[ -n "$LIVE" ] && [ -f "${db}/$LIVE.sqlite" ] || { echo "No database is live on the VPS: publish one first (pnpm db:publish)." >&2; exit 1; }
VERSION="${version ?? '$LIVE'}"
BIGGER=0
for DB in $LIVE $PREVIOUS; do
  SIZE=$(stat -c %s "${db}/$DB.sqlite" 2>/dev/null || echo 0)
  if [ "$SIZE" -gt "$BIGGER" ]; then BIGGER=$SIZE; fi
done
echo "database $VERSION"
echo "incoming $BIGGER"
echo "free $(df -PB1 "${db}" | awk 'NR == 2 { print $4 }')"
if [ "$VERSION" = "$LIVE" ] || [ "$VERSION" = "$PREVIOUS" ]; then
  if [ -f "${paths.catalog}/manifests/$VERSION" ]; then sed 's/^/pinned /' "${paths.catalog}/manifests/$VERSION"; fi
fi
${lookScript(files, paths)}`
}

/** Why the disk has no room for `pending` bytes and still for the next
 * database, beside the live and the previous ones, or null. That one is taken
 * to be as big as the bigger of the two, and `db:publish` checks its real
 * size. */
export function roomProblem({
  free,
  pending,
  incoming,
}: {
  free: number
  pending: number
  incoming: number
}) {
  const needs = pending + incoming + DISK_MARGIN
  return free < needs
    ? `The VPS has ${free} bytes free, and needs ${needs}: ${pending} for these files and ${incoming} for the next database beside the live and the previous ones, with 1 GB left for the neighbours.`
    : null
}

/** The folders of what is about to go up. */
export function foldersScript(
  files: readonly StoredFile[],
  paths: VpsPaths = vpsPaths(),
) {
  const folders = files.map(({ sha256 }) => `"${paths.catalog}/${sha256}"`)
  return `install -d -m 700 "${paths.catalog}" "${paths.catalog}/manifests" ${folders.join(' ')}\n`
}

/** The part becomes the file once its SHA-256 is right; a wrong one goes, so
 * that the next upload starts over. */
export function installScript(file: StoredFile, paths: VpsPaths = vpsPaths()) {
  return String.raw`${SHA_OF}FILE="${storedPath(file, paths)}"
if [ "$(sha_of "$FILE.part")" != "${file.sha256}" ]; then
  rm -f "$FILE.part"
  echo "${file.name} did not arrive whole: send it again." >&2
  exit 1
fi
chmod 600 "$FILE.part"
mv -f "$FILE.part" "$FILE"
`
}

/** Deletes the files that neither the live database's manifest, nor the
 * previous one's, nor this send's names, and every sources' cache but the
 * last. A database whose manifest the store does not have, such as one
 * published by hand, may need any dump: then only old caches go. */
function pruneBody({ version, files, cache, dryRun }: Kept) {
  const shas = [...files, ...(cache ? [cache] : [])].map((f) => f.sha256)
  const remove = dryRun ? 'Would delete' : 'Deleted'
  return String.raw`KEEP=" ${shas.join(' ')} "
${cache ? '' : `if [ -f "$STORE/cache" ]; then KEEP="$KEEP$(cut -d' ' -f1 "$STORE/cache") "; fi`}
KNOWN=1
VERSIONS=" ${version} "
for DB in $(cat db-live db-previous 2>/dev/null || true); do
  VERSIONS="$VERSIONS$DB "
  [ "$DB" != "${version}" ] || continue
  if [ -f "$STORE/manifests/$DB" ]; then
    KEEP="$KEEP$(cut -d' ' -f1 "$STORE/manifests/$DB" | tr '\n' ' ')"
  else
    KNOWN=
    echo "No dump is deleted: the store does not have the manifest of the database $DB."
  fi
done
for FOLDER in "$STORE"/*/; do
  SHA=$(basename "$FOLDER")
  [[ "$SHA" =~ ^[0-9a-f]{64}$ ]] || continue
  [[ "$KEEP" != *" $SHA "* ]] || continue
  [ -n "$KNOWN" ] || compgen -G "${'$'}{FOLDER}${CACHE_NAME}*" >/dev/null || continue
  NAMES=$(ls "$FOLDER")
  ${dryRun ? '' : 'rm -rf "$FOLDER"'}
  echo "${remove} ${'$'}{NAMES:-an empty folder}."
done
${
  dryRun
    ? ''
    : String.raw`for MANIFEST in "$STORE"/manifests/*; do
  [[ "$VERSIONS" == *" $(basename "$MANIFEST") "* ]] || rm -f "$MANIFEST"
done`
}
`
}

type Kept = {
  /** The database the files belong to, live or about to be. */
  version: string
  files: readonly StoredFile[]
  cache?: StoredFile
  dryRun: boolean
}

/** The files are all there: they become the manifest of the database
 * `version`, the cache becomes the store's, and what nothing names any more
 * goes. Under the deploy's lock, since a swap changes which databases are in
 * use. A dry run only says what would go. */
export function keepScript({ paths = vpsPaths(), ...kept }: KeepRequest) {
  const { version, files, cache, dryRun } = kept
  checkVersion(version)
  const write = (to: string, lines: string) => `cat > "$STORE/.new" <<'FILES'
${lines}
FILES
mv -f "$STORE/.new" "$STORE/${to}"
`
  return `STORE="${paths.catalog}"
${
  dryRun
    ? ''
    : `${LOCK}
${write(`manifests/${version}`, linesOf(files))}${cache ? write('cache', linesOf([cache])) : ''}`
}${pruneBody(kept)}`
}

type KeepRequest = Kept & { paths?: VpsPaths }
