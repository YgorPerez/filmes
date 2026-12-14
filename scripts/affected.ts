// What a diff affects, like pesquisa-relacionamentos' `affected.ts`: the push
// hook (`verify-push.ts`) runs only that. The full suite runs in the PR's CI.
//
// Vitest tests pick themselves: `--changed <base>` follows the import graph
// from what changed. What is left to decide here is when to run everything,
// because the graph does not see what changes outside it (the lockfile, a
// config, the CI), and which folders to run Vitest in.
//
// Runs on plain `node`, which reads TypeScript by itself: only syntax it
// strips.

export type Plan = {
  /** Why everything runs, or `null` when only the affected part runs. */
  readonly full: string | null
  /** The folders where Vitest runs (with `--changed`, unless `full`): `frontend`,
   * `packages/engine`, `packages/mcp-server`, or `.` for the root
   * scripts. */
  readonly vitest: readonly string[]
  /** The e2e specs (`frontend/e2e/*.e2e.ts`) to run, the smoke spec first,
   * or `'all'`. */
  readonly e2e: readonly string[] | 'all'
  /** The test files Vitest leaves out, with paths from the repo root: the
   * slow engine tests, unless the diff touches what they prove. */
  readonly skip: readonly string[]
}

/** What changes outside the import graph, or what everything else uses. */
const AFFECTS_ALL: ReadonlyArray<[RegExp, string]> = [
  [/(^|\/)pnpm-(lock|workspace)\.yaml$/, 'pnpm-lock or the workspace changed'],
  [/(^|\/)package\.json$/, 'a package.json changed'],
  [/(^|\/)tsconfig[^/]*\.json$/, 'a tsconfig changed'],
  [/(^|\/)[^/]+\.config\.(ts|js|mjs)$/, 'a config changed'],
  [/^\.github\/workflows\//, 'the CI changed'],
]

/** Has no tests: text for people and for agents. */
const TEXT_ONLY = /(\.md$|^docs\/|^\.claude\/)/
/** The engine's config: its Markdown is data too. */
const CONFIG = /^config\//
/** A test folder, whose files (fixtures, a corpus) are data. */
const TEST_DATA = /(^|\/)tests?\//
const FROM_ROOT = /^(\.github\/)?scripts\//
/** What the engine's and the MCP server's tests read outside the import
 * graph: the fixture and the config the engine's fixture is built from
 * (`packages/engine/test/global-setup.ts`). */
const ENGINE_FIXTURE = /^(tests\/fixture\/|config\/)/
const VITEST_FOLDERS = [
  'frontend',
  'packages/engine',
  'packages/mcp-server',
  '.',
]

/** About 200 s of file time: they prove the whole database and the
 * evaluation, which a ticket about a screen never changes. A PR into
 * `master` and the nightly, which follow no plan, always run them. */
export const SLOW_ENGINE_TESTS = [
  'packages/engine/test/evaluation/evaluate.test.ts',
  'packages/engine/test/evaluation/movielens.test.ts',
  'packages/engine/test/rebuild-real.test.ts',
]

/** What the slow engine tests prove: the evaluation, the load, the config
 * and the fixture they run on, and the files themselves, with their
 * recorded snapshots. A full plan leaves them out too, without one of
 * these in the diff. */
const RUNS_SLOW_ENGINE_TESTS = [
  /^packages\/engine\/src\/(evaluation|rebuild)\//,
  ENGINE_FIXTURE,
  /^packages\/engine\/test\/(fixture|global-setup)\.ts$/,
  /^packages\/engine\/test\/evaluation\/(__snapshots__\/)?(evaluate|movielens)\.test\.ts(\.snap)?$/,
  /^packages\/engine\/test\/rebuild-real\.test\.ts$/,
]

/** Runs on every plan: the app builds, serves its login, lets a Dono in, and
 * holds its network budget. */
const SMOKE_E2E = ['login.e2e.ts', 'perf-budget.e2e.ts']

/** What every e2e spec stands on: the harness that builds and serves the
 * app, the routes' root, the engine's core and the data the app's servers
 * are copied from. A config file (`playwright.config.ts`) is already in
 * `AFFECTS_ALL`. */
const ALL_E2E = [
  /^frontend\/e2e\/(?!.*\.e2e\.ts$)/,
  /^frontend\/src\/(router\.tsx|server\.ts|routeTree\.gen\.ts|routes\/__root\.tsx)$/,
  /^packages\/engine\/src\/(runtime|sqlite|rebuild|compat|data)\//,
  /^packages\/engine\/src\/[^/]+$/,
  ENGINE_FIXTURE,
]

/** From an app or engine area (a word in the path) to the e2e specs of the
 * screens over it. A file no area claims runs only the smoke spec. */
const E2E_BY_AREA: ReadonlyArray<[RegExp, readonly string[]]> = [
  [/arrivals|chegou/, ['arrivals.e2e.ts']],
  [/billboard|cartaz/, ['billboard.e2e.ts']],
  [/catalog/, ['catalog-search.e2e.ts']],
  [/edit-attendees|session-edit/, ['edit-attendees.e2e.ts']],
  [/export/, ['export.e2e.ts']],
  [/feedback|contar|tonight/, ['feedback.e2e.ts']],
  [/import|fila|trakt/, ['imports.e2e.ts']],
  [/^packages\/mcp-server\/|mcp|oauth/, ['mcp.e2e.ts']],
  [
    /operations|operacoes|evaluation|verify|consult/,
    ['operations.e2e.ts', 'not-admin.e2e.ts'],
  ],
  [/owners|setup-guide|inicio|meu-gosto/, ['owners.e2e.ts']],
  [/people|pessoas/, ['people.e2e.ts']],
  [
    /session|sessoes|recommendation|evidence|reading|sources/,
    ['sessions.e2e.ts'],
  ],
  [/recommendation|evidence|reading|sources/, ['billboard.e2e.ts']],
]

/** The e2e specs a diff affects; `files` skips text, which none reads. */
function e2eForDiff(files: readonly string[]): Plan['e2e'] {
  const specs = new Set(SMOKE_E2E)
  for (const file of files) {
    if (ALL_E2E.some((pattern) => pattern.test(file))) return 'all'
    const spec = /^frontend\/e2e\/([^/]+\.e2e\.ts)$/.exec(file)?.[1]
    if (spec) specs.add(spec)
    if (!/^(frontend|packages)\//.test(file)) continue
    for (const [area, areaSpecs] of E2E_BY_AREA)
      if (area.test(file)) for (const s of areaSpecs) specs.add(s)
  }
  return [...specs]
}

/** The plan for a run, from the files the diff changed, with paths from the
 * repo root. */
export function planForDiff(files: readonly string[]): Plan {
  const vitest = new Set<string>()
  const read: string[] = []
  const skip = files.some((file) =>
    RUNS_SLOW_ENGINE_TESTS.some((pattern) => pattern.test(file)),
  )
    ? []
    : SLOW_ENGINE_TESTS

  for (const file of files) {
    const affectsAll = AFFECTS_ALL.find(([pattern]) => pattern.test(file))
    if (affectsAll)
      return {
        full: `${affectsAll[1]} (${file})`,
        vitest: VITEST_FOLDERS,
        e2e: 'all',
        skip,
      }
    // Markdown under config/ or a test folder is data the tests read, not text.
    if (TEXT_ONLY.test(file) && !CONFIG.test(file) && !TEST_DATA.test(file))
      continue
    read.push(file)
    if (ENGINE_FIXTURE.test(file)) {
      vitest.add('packages/engine')
      vitest.add('packages/mcp-server')
    }
    if (file === '.github/query-budget.json') vitest.add('packages/engine')
    if (FROM_ROOT.test(file)) vitest.add('.')
    else if (file.startsWith('frontend/')) vitest.add('frontend')
    else if (file.startsWith('packages/mcp-server/'))
      vitest.add('packages/mcp-server')
    else if (file.startsWith('packages/engine/')) {
      vitest.add('packages/engine')
      vitest.add('frontend')
      vitest.add('packages/mcp-server')
    }
  }
  return {
    full: null,
    vitest: VITEST_FOLDERS.filter((f) => vitest.has(f)),
    e2e: e2eForDiff(read),
    skip,
  }
}

// The PR's CI (`.github/workflows/pr.yml`): `node scripts/affected.ts <base>`
// prints the plan of the diff from `<base>` to HEAD as `key=value` lines for
// `$GITHUB_OUTPUT`: `full` (empty when only the affected part runs),
// `vitest` and `e2e` (space-separated, or `all`) and `skip` (space-separated).
if (import.meta.main) {
  const { execFileSync } = await import('node:child_process')
  const base = process.argv[2]
  if (!base) throw new Error('usage: node scripts/affected.ts <base ref>')
  const files = execFileSync(
    'git',
    ['diff', '--name-only', '--no-renames', `${base}...HEAD`],
    { encoding: 'utf8' },
  )
    .split('\n')
    .filter(Boolean)
  const plan = planForDiff(files)
  console.log(
    [
      `full=${plan.full ?? ''}`,
      `vitest=${plan.vitest.join(' ')}`,
      `e2e=${plan.e2e === 'all' ? 'all' : plan.e2e.join(' ')}`,
      `skip=${plan.skip.join(' ')}`,
    ].join('\n'),
  )
}
