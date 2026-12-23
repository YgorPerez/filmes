// The PR's one comment (#3000), edited in place on each run: what got worse
// in code health, how much the shipped code grew, and the verdict of each
// failing test (`run-tests.ts`). With nothing to say and no comment yet, it
// writes none.
//
//   GH_TOKEN=... REPO=owner/name PULL=<number> node \
//     .github/scripts/pr-comment.ts <folder of .md parts> <folder of outcomes>
// `DRY_RUN=1` prints the comment and writes nothing.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { report, type Outcome } from './run-tests.ts'

export const MARKER = '<!-- ci-report -->'
const NOTHING =
  'Code health is no worse, the shipped code kept its size, and no test failed.'

/** The comment's text, or `null` when there is nothing to say. */
export function commentBody({
  parts,
  outcomes,
  exists,
}: {
  /** The Markdown sections of the jobs. */
  parts: readonly string[]
  outcomes: readonly Outcome[]
  /** The PR already has the comment: it says so once all is well. */
  exists: boolean
}): string | null {
  const suites = [...new Set(outcomes.map(({ suite }) => suite))]
  const sections = [
    ...parts,
    ...suites.map((suite) =>
      report(
        suite,
        outcomes.filter((outcome) => outcome.suite === suite),
      ),
    ),
  ]
    .map((section) => section.trim())
    .filter(Boolean)
  if (sections.length === 0 && !exists) return null
  return [MARKER, ...(sections.length > 0 ? sections : [NOTHING])].join('\n\n')
}

const gh = (args: string[], input?: string) =>
  execFileSync('gh', args, {
    encoding: 'utf8',
    input,
    maxBuffer: 64 * 1024 * 1024,
  })

/** The files of a folder and of the ones in it, by extension. */
const filesIn = (folder: string, extension: string) =>
  existsSync(folder)
    ? readdirSync(folder, { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith(extension))
        .sort()
        .map((name) => readFileSync(join(folder, name), 'utf8'))
    : []

if (import.meta.main) {
  const { REPO, PULL, DRY_RUN } = process.env
  const [parts, settled] = process.argv.slice(2)
  if (!REPO || !PULL || !parts || !settled)
    throw new Error('pr-comment: REPO, PULL and two folders are required')
  const [comment] = gh([
    'api',
    '--paginate',
    `repos/${REPO}/issues/${PULL}/comments`,
    '--jq',
    `.[] | select(.user.login == "github-actions[bot]" and (.body | startswith("${MARKER}"))) | .id`,
  ])
    .split('\n')
    .filter(Boolean)
  const body = commentBody({
    parts: filesIn(parts, '.md'),
    outcomes: filesIn(settled, '.json').flatMap(
      (text) => JSON.parse(text) as Outcome[],
    ),
    exists: comment !== undefined,
  })
  if (body === null) console.log('pr-comment: nothing to say')
  else if (DRY_RUN) console.log(body)
  else
    gh(
      [
        'api',
        '-X',
        comment ? 'PATCH' : 'POST',
        comment
          ? `repos/${REPO}/issues/comments/${comment}`
          : `repos/${REPO}/issues/${PULL}/comments`,
        '--input',
        '-',
      ],
      JSON.stringify({ body: body.slice(0, 60_000) }),
    )
}
