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
// Of the product, what holds or guards a secret: it merges with nobody reading it, and only the owner may take that
// risk. `secret-code.test.ts` fails when a job or a script with a secret loads anything that is not refused.
const REFUSED = [
  // What a report may say, the limits, and the schema and migrations of every database: the routine itself relies on
  // the first two.
  /^packages\/engine\/src\/(failures|data|rebuild|runtime|sqlite)\//,
  // Who someone is, and what they may see and do: every file with an access check of its own.
  /^packages\/engine\/src\/(households\/|(export\/(csv|trakt|kinds\/index)|imports\/(restore|(service-(sync|transfer|limits|undo)|mal-send))|people\/(accounts|actions|consent|edit|profile-approval)|social\/(visibility|moderation|friend-invite)|sources\/(anilist-api|mal-service))\.ts$)/,
  /^frontend\/src\/(start|server|content\/owner)\.ts$/,
  /^frontend\/src\/platform\/(owners|web-tv|tv-page|page-cookie|cast|cast-early|profile-session|device-profile|child-profile|connected-service|service-pages|simkl|anilist|kitsu|mal|pin-tries|site-sign-in|auth-database-path|device-sessions|mcp-endpoint|form-post|server-env|households|household-share|shared-browsers|lists|people|operations|playback-report|platform-keys|addon-status|push|imports|trakt|invitation|paired-download|session-(link|votes)|signing-key|friend-invite|video-proxy|finder-(handoff|household-share|personal|import|tv-social|cursors))\.ts$/,
  /^frontend\/server\/(viewing-grants|administration|household-link|debrid-account|torbox-client|direct-(link|http|probe|tracks|playlist)|public-(address|fetch)|(real-debrid|video)-proxy|addons\/configured|failure-link|live|signaling|file-transfer|account-zip)\.ts$/,
  // Whose profile opens which route (#3676): with it, a fix cannot open one.
  /^frontend\/src\/platform\/access-inventory\.test\.ts$/,
  // The isolated browser, its socket and the outbound requests it may make.
  /^frontend\/server\/cinemark-(browser|public|reader)\.ts$/,
  // Who reads a video through the server, and from where (#3619).
  /^frontend\/src\/routes\/api\/video\//,
  // Loaded by the deploy, by the build of the app and by the routine, beside their keys.
  /^frontend\/server\/(source-maps|addons\/release)\.ts$/,
  /^packages\/finder\/(app-links|incoming-link|household-(enter-source|leave|link-flow)|secret-on-screen)\.ts$/,
  /\/finder\/(HouseholdLink|SecretScreen)\.kt$/,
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

/** The site's own code: its fix needs an e2e, since no PR runs one. */
const SITE = /^frontend\/(src|server)\//
const isSite = (path: string) => SITE.test(path) && !isTest(path)

/** What a person sees. No check here compares two pictures, so the owner
 * does. */
const isScreen = (path: string) =>
  !isTest(path) && /\.(tsx|css)$|\/res\/.+\.xml$/.test(path)

/** The files that keep a good fix waiting for the owner. */
export const screensOf = (changes: readonly Change[]) =>
  changes.map(({ path }) => path).filter(isScreen)

const TURNED_OFF =
  /\b(?:test|it|describe|suite)(?:\.\w+)*\.(?:skip|only|todo|fixme|fails|skipIf|runIf)\b|\btest\.(?:skip|fixme|fail)\(|@Ignore\b|@Disabled\b/

/** Whether it has a byte or a mark that no reader sees. */
export const hasUnseen = (text: string) => /[^\P{Cc}\t\n\r]|\p{Cf}/u.test(text)

/** Why the routine may not change this file by itself. */
function placeProblem(path: string) {
  if (!ALLOWED.some((allowed) => allowed.test(path)) || CONFIG.test(path))
    return `${path} is outside what the routine may change`
  return REFUSED.some((refused) => refused.test(path))
    ? `${path} holds or guards a secret: the owner changes it`
    : null
}

function testProblem({ status, path, added }: Change) {
  if (!isTest(path)) return null
  if (status === 'D') return `${path}: a test is deleted`
  return TURNED_OFF.test(added) ? `${path}: a test is turned off` : null
}

function fileProblem(change: Change) {
  const { status, mode, path, added } = change
  const place = placeProblem(path)
  if (place !== null) return place
  if (status !== 'D' && mode !== '100644') return `${path} is not a plain file`
  return hasUnseen(added)
    ? `${path} has bytes or marks that no reader sees`
    : testProblem(change)
}

/** Why the routine may not publish this fix by itself. */
export function changeProblems(changes: readonly Change[]): string[] {
  const problems = changes
    .map(fileProblem)
    .filter((problem) => problem !== null)
  if (!changes.some(({ path }) => runnerOf(path) !== null))
    problems.push('no test changed')
  if (
    changes.some(({ path }) => isSite(path)) &&
    !changes.some(({ path }) => runnerOf(path) === 'e2e')
  )
    problems.push('the site changed and no e2e test did (`frontend/e2e/`)')
  if (!changes.some(({ path }) => !isTest(path)))
    problems.push('nothing but tests changed')
  return problems
}

const plain = (text: string) =>
  ` ${text
    .normalize('NFKD')
    .replace(/[\p{M}\p{Cf}]/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()} `

/** What of a report must not be said in public: whole, and word by word. */
export type Secrets = {
  phrases: readonly string[]
  words: readonly string[]
}

/** Whether a text, as `plain` leaves it, has the phrase, with or without
 * the spaces. */
function has(said: string, phrase: string) {
  const secret = plain(phrase)
  const joined = secret.replaceAll(' ', '')
  if (joined === '') return false
  if (said.includes(secret)) return true
  // `theIntouchables`; a short one is inside other words.
  return (
    joined.length >= 8 &&
    secret.trim().includes(' ') &&
    said.replaceAll(' ', '').includes(joined)
  )
}

/** Whether `text`, bound for a public place, says one of the `secrets`: what
 * the person watched, who she is, or this machine's user. */
export function leaks(text: string, { phrases, words }: Secrets) {
  // `watchedByMaria` as it is, and as three words.
  const said = plain(text) + plain(text.replace(/(\p{Ll})(?=\p{Lu})/gu, '$1 '))
  const each = new Set(said.split(' '))
  return (
    phrases.some((phrase) => has(said, phrase)) ||
    words.some((word) => each.has(word)) ||
    /real-debrid\.com\/d\//i.test(text) ||
    /[\w.+-]+@(?!example\.|users\.noreply\.)[\w-]+\.[a-z]{2,}/i.test(text)
  )
}

/** Words of three letters or more, as `leaks` compares them. */
const wordsOf = (text: string) =>
  plain(text)
    .split(' ')
    .filter((word) => /\p{L}{3}/u.test(word))

/** Every string of a report that is not one of its technical words: each
 * title, name and text whole, and each part of a title, of a name and of the
 * file's name alone. */
export function privateWords(kept: {
  account: string | null
  title: { title: string } | null
  titles?: readonly string[]
  report: Record<string, unknown>
}): Secrets {
  const { film, episodeId, text } = kept.report
  const file = (kept.report.file ?? {}) as Record<string, unknown>
  const strings = (...values: unknown[]) =>
    values.filter((value) => typeof value === 'string')
  const named = strings(
    kept.account,
    kept.title?.title,
    ...(kept.titles ?? []),
    file.name,
  )
  return {
    phrases: [
      ...named,
      ...strings(film, episodeId, file.infoHash),
      ...strings(text).flatMap((said) => said.split(/[\n.!?]+/)),
    ],
    words: [...new Set(named.flatMap(wordsOf))],
  }
}

export type Check = {
  name: string
  /** GitHub's app that reports it. */
  app: string
  status: string
  conclusion: string | null
}

/** What every PR runs. It runs no e2e: `proof.ts` does, before the PR, and
 * `master.yml` after the merge (#3001). */
const ALWAYS = [
  'plan',
  'auto-fix',
  'check-code',
  'react-compiler',
  'code-health',
  'build',
  'report',
]
/** The suites that run in parts, each a check `<suite> <i>/<n>`: the CI's plan
 * says how many (#4260). */
const IN_PARTS = ['check-app', 'check-engine']
/** One check for each of these browsers. */
const STORIES = ['phone', 'tv', 'mobile', 'desktop'].map(
  (project) => `stories ${project}`,
)
/** The suites the plan may leave out, and says so: one skipped check, with
 * the name its workflow gives the parts. */
const PLANNED = ['check-engine', 'stories']
const FINDER = [
  'client',
  'android',
  'kotlin',
  'screens (before)',
  'screens (after)',
]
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
  const leftOut = (suite: string) =>
    PLANNED.includes(suite) &&
    checks.some(
      ({ name, app, conclusion }) =>
        name.startsWith(`${suite} `) &&
        app === 'github-actions' &&
        conclusion === 'skipped',
    )
  /** The parts of a suite, from the number its checks say; before any of
   * them shows up, the suite itself. */
  const partsOf = (suite: string) => {
    const numbers = checks.flatMap(({ name }) =>
      name.startsWith(`${suite} `)
        ? [Number(/ \d+\/(\d+)$/.exec(name)?.[1] ?? 0)]
        : [],
    )
    const total = Math.max(0, ...numbers)
    return total === 0
      ? [suite]
      : Array.from({ length: total }, (_, i) => `${suite} ${i + 1}/${total}`)
  }
  const wanted = [
    ...ALWAYS,
    ...IN_PARTS.flatMap((suite) => (leftOut(suite) ? [] : partsOf(suite))),
    ...(leftOut('stories') ? [] : STORIES),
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
