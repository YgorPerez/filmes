// What a fix of the routine must be before it is pushed, and before it is merged (#2933). Pure: the facts come from
// git and from GitHub, never from the agent. `master` has no protection there, so these are the only ones.

/** A file of the fix, against the commit it started from. */
export type Change = {
  /** `A`, `M`, `D` or `T`, as git says it. */
  status: string
  /** The file's mode after the fix. */
  mode: string
  path: string
  /** The lines it gained. */
  added: string
}

// The product and its tests. What is outside waits for the owner: the workflows and the scripts, which hold the
// secrets and decide what is green; the packages; the builds; and the documents, which other agents obey.
const ALLOWED = [
  /^frontend\/(src|server|e2e|test)\/.+\.(tsx?|css|js)$/,
  /^packages\/engine\/(src|test)\/.+\.(ts|sql)$/,
  /^packages\/finder\/[^/]+\.(tsx?|css)$/,
  /^packages\/finder\/[^/]+-golden\.json$/,
  /^packages\/finder\/(app|ui)\/.+\.tsx?$/,
  /^packages\/finder\/modules\/finder-device\/android\/src\/.+\.(kt|xml)$/,
]
const CONFIG = /(^|\/)(\.[^/]*|[^/]*\.config\.[^/]*|(global-)?setup\.ts)$/

export const isTest = (path: string) =>
  /\.(test|e2e)\.tsx?$/.test(path) ||
  /^(frontend\/(e2e|test)|packages\/engine\/test)\//.test(path) ||
  /\/src\/test\//.test(path) ||
  path.endsWith('-golden.json')

/** A file with tests of its own, and what runs it. */
export function runnerOf(path: string) {
  if (/^frontend\/e2e\/[^/]+\.e2e\.ts$/.test(path)) return 'e2e'
  if (/\/src\/test\/java\/.+Test\.kt$/.test(path)) return 'kotlin'
  if (!/\.test\.tsx?$/.test(path)) return null
  return path.startsWith('packages/finder/') ? 'node' : 'vitest'
}

const TURNED_OFF =
  /\b(?:test|it|describe|suite)(?:\.\w+)*\.(?:skip|only|todo|fixme|fails|skipIf|runIf)\b|\btest\.(?:skip|fixme|fail)\(|@Ignore\b|@Disabled\b/

/** Why the routine may not publish this fix by itself. */
export function changeProblems(changes: readonly Change[]): string[] {
  const problems = changes.flatMap(({ status, mode, path, added }) => {
    if (!ALLOWED.some((allowed) => allowed.test(path)) || CONFIG.test(path))
      return [`${path} is outside what the routine may change`]
    if (status !== 'D' && mode !== '100644')
      return [`${path} is not a plain file`]
    if (!isTest(path)) return []
    if (status === 'D') return [`${path}: a test is deleted`]
    return TURNED_OFF.test(added) ? [`${path}: a test is turned off`] : []
  })
  if (!changes.some(({ path }) => runnerOf(path) !== null))
    problems.push('no test changed')
  if (!changes.some(({ path }) => !isTest(path)))
    problems.push('nothing but tests changed')
  return problems
}

const plain = (text: string) =>
  ` ${text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `

const says = (said: string, words: string) =>
  words.trim() !== '' && said.includes(words)

/** Whether `text`, bound for a public place, says one of the `secrets`: what
 * the person watched, who she is, or this machine's user. */
export function leaks(text: string, secrets: readonly string[]) {
  const said = plain(text)
  return (
    secrets.some((secret) => says(said, plain(secret))) ||
    /real-debrid\.com\/d\//i.test(text) ||
    /[\w.+-]+@(?!example\.|users\.noreply\.)[\w-]+\.[a-z]{2,}/i.test(text)
  )
}

/** Every string of a report that is not one of its technical words. */
export function privateWords(kept: {
  account: string | null
  title: { title: string } | null
  report: Record<string, unknown>
}): string[] {
  const file = (kept.report.file ?? {}) as Record<string, unknown>
  const text = kept.report.text
  return [
    kept.account,
    kept.title?.title,
    kept.report.film,
    kept.report.episodeId,
    file.name,
    file.infoHash,
    ...(typeof text === 'string' ? text.split(/[\n.!?]+/) : []),
  ].filter((word): word is string => typeof word === 'string' && word !== '')
}

export type Check = {
  name: string
  /** GitHub's app that reports it. */
  app: string
  status: string
  conclusion: string | null
}

const ALWAYS = [
  'plan',
  'check-app',
  'check-engine',
  'stories',
  'e2e 1/3',
  'e2e 2/3',
  'e2e 3/3',
]
const FINDER = ['android', 'screens (before)', 'screens (after)']
/** The paths of `finder.yml`. */
const FINDER_PATHS =
  /^(packages\/finder\/|frontend\/src\/ui\/ds\/(button-class\.ts|icons\.tsx|tokens\.css)$)/

/** Where the checks of a commit stand. A check that is missing is waited for,
 * and is never taken as green. */
export function checksState(
  checks: readonly Check[],
  paths: readonly string[],
): { state: 'green' | 'waiting' | 'red'; names: string[] } {
  const named = (state: 'green' | 'waiting' | 'red', names: string[]) => ({
    state,
    names,
  })
  const bad = checks.filter(
    ({ status, conclusion }) =>
      status === 'completed' &&
      !['success', 'neutral', 'skipped'].includes(conclusion ?? ''),
  )
  if (bad.length > 0)
    return named(
      'red',
      bad.map(({ name }) => name),
    )
  const running = checks.filter(({ status }) => status !== 'completed')
  const passed = (name: string, app: string) =>
    checks.some(
      (check) =>
        check.name === name &&
        check.app === app &&
        check.conclusion === 'success',
    )
  const wanted = [
    ...ALWAYS,
    ...(paths.some((path) => FINDER_PATHS.test(path)) ? FINDER : []),
  ].filter((name) => !passed(name, 'github-actions'))
  if (!passed('GitGuardian Security Checks', 'gitguardian'))
    wanted.push('GitGuardian Security Checks')
  const names = [...running.map(({ name }) => name), ...wanted]
  return names.length > 0 ? named('waiting', names) : named('green', [])
}

/** The PR as GitHub has it. */
export type PullRequest = {
  number: number
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  author: string
  base: string
  branch: string
  head: string
  fork: boolean
  draft: boolean
  mergeable: string
}

/** What the routine itself wrote down when it proved and pushed the fix. */
export type Proven = {
  pr: number
  branch: string
  /** The commit pushed. */
  head: string
  /** The commit whose tests failed before and pass after. */
  proof: { commit: string; tests: readonly string[] } | null
}

/** Why the PR is not the routine's own proven commit, or cannot be merged. */
export function mergeProblems(
  pr: PullRequest,
  proven: Proven,
  owner: string,
): string[] {
  const facts: [boolean, string][] = [
    [pr.number === proven.pr, 'another PR'],
    [pr.state === 'OPEN' && !pr.draft, 'the PR is not open'],
    [pr.author === owner && !pr.fork, 'the PR is not from this repository'],
    [pr.base === 'master', 'the PR is not into master'],
    [
      pr.branch === proven.branch && pr.branch.startsWith('routine/'),
      'the branch is not the routine’s',
    ],
    [pr.head === proven.head, 'the PR has a commit the routine did not push'],
    [
      proven.proof !== null && proven.proof.tests.length > 0,
      'no test failed before and passes after',
    ],
    [pr.mergeable === 'MERGEABLE', 'it does not merge cleanly'],
  ]
  return facts.flatMap(([holds, problem]) => (holds ? [] : [problem]))
}
