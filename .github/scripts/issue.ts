// The one issue a scheduled run keeps while it is red: the first red run opens
// it, the next ones comment on it and the first green one closes it. The
// nightly, the suite after a merge (`nightly-issue.ts`) and the weekly update
// of the Catálogo (`weekly-issue.ts`) use it.
import { execFileSync } from 'node:child_process'

export type Kind = {
  label: string
  title: string
  subject: string
  /** The workflow whose green runs bound the suspects. */
  workflow?: string
}
export type Night =
  | { state: 'red'; body: string }
  | { state: 'green'; body: string }
  | { state: 'unknown' }

export type Action =
  | { kind: 'create'; body: string }
  | { kind: 'comment'; issue: number; body: string }
  | { kind: 'close'; issue: number; body: string }
  | { kind: 'none' }

/** What to do with the night, given the open issue (or none). */
export function decide(night: Night, open: number | null): Action {
  if (night.state === 'red')
    return open === null
      ? { kind: 'create', body: night.body }
      : { kind: 'comment', issue: open, body: night.body }
  if (night.state === 'green' && open !== null)
    return { kind: 'close', issue: open, body: night.body }
  return { kind: 'none' }
}

/** The `gh` arguments of an action; none for `none`. */
export function ghArgs(action: Action, repo: string, kind: Kind): string[] {
  switch (action.kind) {
    case 'create':
      return [
        'issue',
        'create',
        '-R',
        repo,
        '--label',
        kind.label,
        '--title',
        kind.title,
        '--body',
        action.body,
      ]
    case 'comment':
      return [
        'issue',
        'comment',
        String(action.issue),
        '-R',
        repo,
        '--body',
        action.body,
      ]
    case 'close':
      return [
        'issue',
        'close',
        String(action.issue),
        '-R',
        repo,
        '--comment',
        action.body,
      ]
    case 'none':
      return []
  }
}

export const gh = (args: string[]) =>
  execFileSync('gh', args, { encoding: 'utf8' })

/** The open issue of a kind, by its label and title. */
export function openIssue(repo: string, kind: Kind): number | null {
  const found = gh([
    'issue',
    'list',
    '-R',
    repo,
    '--label',
    kind.label,
    '--state',
    'open',
    '--json',
    'number,title',
    '--jq',
    `[.[] | select(.title == "${kind.title}")][0].number // empty`,
  ]).trim()
  return found === '' ? null : Number(found)
}

/** Does the action, or on a dry run prints its command. */
export function carryOut(
  script: string,
  action: Action,
  repo: string,
  kind: Kind,
  dryRun: boolean,
) {
  const args = ghArgs(action, repo, kind)
  console.log(`${script}: ${action.kind}`)
  if (args.length > 0 && !dryRun) console.log(gh(args).trim())
  else if (args.length > 0) console.log(`gh ${args.join(' ')}`)
}
