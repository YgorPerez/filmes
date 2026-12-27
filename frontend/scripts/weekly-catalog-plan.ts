// What the weekly update of the Catálogo (`weekly-catalog.ts` builds it,
// `weekly-publish.ts` puts it live) runs on the VPS beside the plans of
// `db:publish` and `catalog:store`, and what its first job hands to the
// second (#4080).
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

import { dumpsOf } from './catalog-manifest.ts'
import {
  checkVersion,
  LOCK,
  settleScript,
  vpsPaths,
  type VpsPaths,
} from './deploy-plan.ts'

/** The start of the name of each database a run sends. */
const WEEKLY = 'weekly-'

/** The database of a run: running its last job again finds it. */
export function weeklyVersion(runId: string | undefined) {
  const version = `${WEEKLY}${runId}`
  if (!/^\d+$/.test(runId ?? '')) throw new Error('GITHUB_RUN_ID is missing.')
  checkVersion(version)
  return version
}

/** What the job that built the database says to the one that publishes it. */
export type WeeklyPlan = {
  /** The database it was checked against, which it replaces. */
  replaces: string
  schema: number
  /** The text of the new `config/catalog-versions.json`. */
  manifest: string
}

/** The plan from the job's output, checked: part of it goes into a script and
 * the rest into a commit. */
export function planFrom(text: string | undefined): WeeklyPlan {
  // GitHub drops an output that has the value of a secret.
  if (!text) throw new Error('The build left no plan to publish.')
  const { replaces, schema, manifest } = JSON.parse(text) as WeeklyPlan
  checkVersion(replaces)
  if (!Number.isSafeInteger(schema))
    throw new Error('The build left a plan with no schema.')
  dumpsOf(manifest)
  return { replaces, schema, manifest }
}

/** The databases in use, by name. `proven` is the last one whose real pages
 * opened after its swap (`provenScript`), or empty. */
export type Pointers = { live: string; previous: string; proven: string }

const POINTERS = String.raw`echo "db-live $(cat db-live 2>/dev/null || true)"
echo "db-previous $(cat db-previous 2>/dev/null || true)"
echo "db-proven $(cat db-proven 2>/dev/null || true)"
`

export const pointersScript = () => POINTERS

/** The same, after a swap that died is finished or undone, and after one that
 * still runs ends. */
export const settledPointersScript = (paths: VpsPaths = vpsPaths()) =>
  `${settleScript(paths)}${POINTERS}`

export function parsePointers(output: string): Pointers {
  const of = (name: string) =>
    new RegExp(`^${name} ([\\w-]*)$`, 'm').exec(output)?.[1]
  const live = of('db-live')
  const previous = of('db-previous')
  const proven = of('db-proven')
  if (!live || previous === undefined || proven === undefined)
    throw new Error('The VPS did not say which database is live.')
  return { live, previous, proven }
}

/** Marks the database `version` as good, before the retention deletes the one
 * from two swaps ago: from there on, a run that only has the manifest left to
 * land never takes it back. */
export function provenScript(version: string) {
  checkVersion(version)
  return String.raw`${LOCK}
[ "$(cat db-live 2>/dev/null || true)" = "${version}" ] || { echo "Another database went live meanwhile." >&2; exit 1; }
echo "${version}" > db-proven
`
}

/** Deletes the databases that weekly runs sent and nothing uses: a run that
 * was cancelled, or stopped, may have left one of 3.5 GB. */
const DROP_UNUSED = (
  paths: VpsPaths,
) => String.raw`KEEP=" $(cat db-live 2>/dev/null || true) $(cat db-previous 2>/dev/null || true) "
for FILE in ${paths.data}/db/${WEEKLY}*; do
  [ -e "$FILE" ] || continue
  NAME=$(basename "$FILE")
  [[ "$KEEP" != *" ${'$'}{NAME%%.*} "* ]] || continue
  rm -f "$FILE"
  echo "Deleted db/$NAME."
done
`

export const dropUnusedScript = (paths: VpsPaths = vpsPaths()) =>
  `${LOCK}\n${DROP_UNUSED(paths)}`

/** After the site went back from `version`: `db-previous` names what it named
 * before the swap, `before`, so that a later rollback never opens the
 * database that failed, and that one goes. */
export function forgetScript(
  { version, before }: { version: string; before: string },
  paths: VpsPaths = vpsPaths(),
) {
  checkVersion(version)
  if (before) checkVersion(before)
  return String.raw`${LOCK}
if [ "$(cat db-proven 2>/dev/null || true)" = "${version}" ]; then rm -f db-proven; fi
if [ "$(cat db-previous 2>/dev/null || true)" = "${version}" ]; then
  ${before ? `echo "${before}" > db-previous` : 'rm -f db-previous'}
fi
${DROP_UNUSED(paths)}`
}

/** What our scripts on the VPS say when they stop, with names, sizes and
 * ports alone. The rest of what they print stays out of the public log: the
 * last lines of an app that did not start may quote filmes-dados. */
const REASONS = [
  /The VPS has \d+ bytes free\b[^\n]*/,
  /The VPS (?:already has|does not have) the (?:image|database) [\w:-]+/,
  /The new app did not answer on \/\w* at port \d+/,
  /The image sha-\w+ was built for another schema than the database [\w-]+/,
  /nginx -t refused the new configuration/,
  /Another database went live meanwhile/,
  /Another deploy has been running on the VPS for 10 min/,
  /The upload of [\w-]+ (?:is not a SQLite database|does not have \d+ bytes)/,
  /No (?:app|database)(?: or no database)? is live on the VPS/,
  /[\w.-]+ did not arrive whole/,
  /^(?:ssh|rsync) failed[^\n]*/m,
]

/** Why something on the VPS failed, from an error of `vps.ts` and what the
 * script wrote. */
export function vpsReason(text: string) {
  for (const reason of REASONS) {
    const found = reason.exec(text)?.[0]
    if (found) return `${found.replace(/\.$/, '')}.`
  }
  return 'A script on the VPS failed.'
}
