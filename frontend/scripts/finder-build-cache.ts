// What the APK's builds on this PC keep for the next one (#3429, ADR 0019): Gradle's build cache and
// ccache's, which has React Native's C++, in `build-cache/` beside the releases. The commit's own code runs with it in the sandbox, so what a bad build leaves there can reach
// the APKs after it. The owner took that risk on 2026-12-24 within these limits:
//
// - Only a release the owner, or a session of the owner's, started writes it. The Falhas routine's builds read it, and
//   what they write goes away with the sandbox (`Sandbox`'s overlay, not a setting of the two, which the commit's
//   code could change).
// - It is emptied before the first build a week after it began, and before the first one that has a revert the last did
//   not, whoever starts that build. `pnpm finder:release empty-cache` empties it by hand.
// - No key enters the sandbox, so none can be left in it.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Repository } from './routine/workspace.ts'
import { discard } from './routine/sandbox.ts'

const DAY = 24 * 60 * 60_000
const KEPT_FOR = 7 * DAY
/** How the commits that take a change back say so, here and in `git revert`.
 * Too wide only costs a slower build. */
const REVERT = String.raw`\brevert(s|ed|ing)?\b`

export type BuildCache = {
  /** The folder of the two, all of it the sandbox sees. */
  files: string
  /** Whether what the build writes stays. */
  writes: boolean
}

/** Beside the files, where no build reaches it: when the cache began and
 * the last commit that could write it. */
type Note = { since: string; commit: string }

type Place = {
  /** The releases' folder. */
  folder: string
  workspace: Pick<Repository, 'git'>
  now: () => Date
}

const filesIn = (folder: string) => join(folder, 'build-cache', 'files')
const noteIn = (folder: string) => join(folder, 'build-cache', 'note.json')

/** Its files go first: a run that dies between the two empties it again. */
export function emptyCache(folder: string) {
  discard(filesIn(folder))
  discard(join(folder, 'build-cache'))
}

/** Why what is there may not be used for `commit`; null when it may. */
async function whyEmpty(
  { workspace, now }: Place,
  note: Note,
  commit: string,
): Promise<string | null> {
  const age = now().getTime() - Date.parse(note.since)
  // NaN and a clock that went back too.
  if (!(age >= 0 && age < KEPT_FOR)) return 'it is a week old'
  try {
    const undone = await workspace.git('rev-list', `${commit}..${note.commit}`)
    if (undone !== '') return 'this commit is not after the last one'
    const reverts = await workspace.git(
      'log',
      '--perl-regexp',
      '-i',
      `--grep=${REVERT}`,
      '--format=%h',
      `${note.commit}..${commit}`,
    )
    return reverts === '' ? null : 'a change was reverted'
  } catch (error) {
    return `git could not say what came since: ${String(error)}`
  }
}

/** The cache for a build of `commit`, emptied when it is due. `writes` says
 * that the owner started it. */
export async function cacheFor(
  place: Place,
  commit: string,
  writes: boolean,
): Promise<BuildCache> {
  const { folder, now } = place
  const files = filesIn(folder)
  let note = existsSync(noteIn(folder))
    ? (JSON.parse(readFileSync(noteIn(folder), 'utf8')) as Note)
    : null
  const why = note === null ? 'it is new' : await whyEmpty(place, note, commit)
  if (why !== null) {
    console.error(`finder-release: an empty build cache: ${why}`)
    emptyCache(folder)
    note = null
  }
  mkdirSync(files, { recursive: true })
  if (writes) {
    // Before the build: one that dies may have written too.
    const next: Note = { since: note?.since ?? now().toISOString(), commit }
    writeFileSync(noteIn(folder), JSON.stringify(next))
  }
  return { files, writes }
}
