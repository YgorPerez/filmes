// The routine's own code (#2933): a checkout apart from the clone it works in, and only the owner moves it. A run
// merges changes to `master` and never runs them here: they reach this checkout when the owner updates it, after
// reading what comes.

import type { Workspace } from './workspace.ts'

/** What the routine runs of its own, and what that loads of the product. */
export const OWN = [
  'frontend/scripts',
  'frontend/server/addons/release.ts',
  'frontend/server/source-maps.ts',
  'packages/engine/src/failures',
  'packages/finder/distribution',
]

type Own = Pick<Workspace, 'git' | 'fetch' | 'update' | 'isAncestor'>

const lines = (text: string) => text.split('\n').filter(Boolean)

/** How many commits of `master` changed its own code since. */
export async function behind(own: Own) {
  await own.fetch()
  const range = 'HEAD..origin/master'
  return lines(await own.git('log', '--format=%h', range, '--', ...OWN)).length
}

/** What `master` has that the routine does not run yet, a merge a line, the
 * newest first, with the ones it made itself marked. */
export async function coming(own: Own) {
  await own.fetch()
  const merges = await own.git(
    'log',
    '--first-parent',
    '--format=%h %s',
    'HEAD..origin/master',
  )
  return {
    tip: await own.git('rev-parse', 'origin/master'),
    merges: lines(merges).map((merge) =>
      merge.includes('/routine/failure-') ? `${merge}   <- the routine` : merge,
    ),
  }
}

/** Moves it to `commit`, one of `master` the owner names whole. */
export async function moveTo(own: Own, commit: string) {
  await own.fetch()
  if (
    !/^[\da-f]{40}$/.test(commit) ||
    !(await own.isAncestor(commit, 'origin/master'))
  )
    throw new Error('that is not a commit of master')
  return own.update(commit)
}
