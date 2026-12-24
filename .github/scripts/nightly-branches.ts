// Which branches the night tests, and which commits it left green: a branch
// that did not move since its last green night is not tested again. By branch,
// because one red `spec/*` must not have the others run every night.
//
// `green.json`, `{ branch: commit }`, goes from night to night as the
// artifact `nightly-green` (`.github/workflows/nightly.yml`):
//   node .github/scripts/nightly-branches.ts plan <green.json of the last night>
//     prints `heads=` and `branches=` for $GITHUB_OUTPUT; no file, all run
//   HEADS=... BRANCHES=... REPO=... RUN_ID=... GH_TOKEN=... \
//     node .github/scripts/nightly-branches.ts record <green.json of this one>
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

export type Commits = Record<string, string>
export type Job = { name: string; conclusion: string | null }

/** The branches whose commit is not the one their last green night had. */
export const toTest = (heads: Commits, green: Commits): string[] =>
  Object.keys(heads).filter((branch) => heads[branch] !== green[branch])

/** The green commits after a night that tested `tested`: a branch it did not
 * test was green already. One with no job, or with any that neither passed
 * nor was skipped, is not green. */
export function greenAfter(
  heads: Commits,
  tested: readonly string[],
  jobs: readonly Job[],
): Commits {
  const passed = (branch: string) => {
    const own = jobs.filter(({ name }) =>
      name.startsWith(`suite (${branch}) / `),
    )
    return (
      own.some(({ conclusion }) => conclusion === 'success') &&
      own.every(({ conclusion }) =>
        ['success', 'skipped'].includes(conclusion ?? ''),
      )
    )
  }
  return Object.fromEntries(
    Object.entries(heads).filter(
      ([branch]) => !tested.includes(branch) || passed(branch),
    ),
  )
}

const output = (command: string, args: string[]) =>
  execFileSync(command, args, { encoding: 'utf8' })

/** `master` and every `spec/*` not merged into it, by commit. */
function openBranches(): Commits {
  const refs = (...args: string[]) =>
    output('git', [
      'for-each-ref',
      '--format=%(refname:lstrip=3) %(objectname)',
      ...args,
    ])
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split(' ') as [string, string])
  return Object.fromEntries([
    ...refs('refs/remotes/origin/master'),
    ...refs('--no-merged=origin/master', 'refs/remotes/origin/spec'),
  ])
}

if (import.meta.main) {
  const [mode, file] = process.argv.slice(2)
  if (!file) throw new Error('nightly-branches: plan|record <green.json>')
  if (mode === 'plan') {
    const heads = openBranches()
    const green: Commits = existsSync(file)
      ? JSON.parse(readFileSync(file, 'utf8'))
      : {}
    console.log(`heads=${JSON.stringify(heads)}`)
    console.log(`branches=${JSON.stringify(toTest(heads, green))}`)
  } else {
    const { HEADS, BRANCHES, REPO, RUN_ID } = process.env
    const jobs: Job[] = output('gh', [
      'api',
      '--paginate',
      `repos/${REPO}/actions/runs/${RUN_ID}/jobs`,
      '--jq',
      '.jobs[] | {name, conclusion}',
    ])
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line))
    const green = greenAfter(JSON.parse(HEADS!), JSON.parse(BRANCHES!), jobs)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, JSON.stringify(green, null, 2))
    console.log(green)
  }
}
