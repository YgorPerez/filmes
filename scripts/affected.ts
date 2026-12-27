// What the PR's CI runs for a diff, like pesquisa-relacionamentos' `affected.ts`.
//
// `plan-run.ts` asks it for each suite, with the files that changed since the
// commit that suite is compared with (#4261).
//
// Vitest tests pick themselves: `--changed <commit>` follows the import graph
// from what changed. What is left to decide here is when to run everything,
// because the graph does not see what changes outside it (the lockfile, a
// config, the CI), and which folders to run Vitest in. No e2e: the whole
// suite, with it, runs after the merge (`master.yml`, #3001).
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
  /** Whether Storybook build + story tests need to run. */
  readonly stories: boolean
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
const FROM_ROOT = /^((\.github\/)?scripts|packages\/extension)\//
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
 * evaluation, which a ticket about a screen never changes. The run after a
 * merge and the nightly, which follow no plan, always run them. */
export const SLOW_ENGINE_TESTS = [
  'packages/engine/test/evaluation/evaluate.test.ts',
  'packages/engine/test/evaluation/movielens.test.ts',
  'packages/engine/test/rebuild-real.test.ts',
]

/** What the slow engine tests prove: the evaluation, the load, the config
 * and the fixture they run on, and the files themselves. A full plan leaves
 * them out too, without one of these in the diff. */
const RUNS_SLOW_ENGINE_TESTS = [
  /^packages\/engine\/src\/(evaluation|rebuild)\//,
  ENGINE_FIXTURE,
  /^packages\/engine\/test\/(fixture|global-setup)\.ts$/,
  /^packages\/engine\/test\/evaluation\/(evaluate|movielens)\.test\.ts$/,
  /^packages\/engine\/test\/rebuild-real\.test\.ts$/,
]

/** What Storybook builds and tests: UI pieces, styles, fonts, Storybook config
 * and stand-ins, public assets, the story linter, and the finder's screens,
 * pieces (`ui/`), routes (`app/`), styles and stories (#2722). */
const RUNS_STORIES = [
  /^packages\/finder\/((ui|app)\/.+|(?![^/]*\.test\.ts$)[^/]+)\.(tsx?|css)$/,
  /^frontend\/src\/ui\/(?!.*\.test\.tsx?$)/,
  /^frontend\/src\/styles\.css$/,
  /^frontend\/src\/fonts\//,
  /^frontend\/src\/platform\/storybook\//,
  /^frontend\/\.storybook\//,
  /^frontend\/public\//,
  /^frontend\/lint\/stories\.ts$/,
]

/** Whether no test reads a file. Markdown under config/ or a test folder is data
 * the tests read, not text. */
export const isText = (file: string) =>
  TEXT_ONLY.test(file) && !CONFIG.test(file) && !TEST_DATA.test(file)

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
        stories: true,
        skip,
      }
    if (isText(file)) continue
    read.push(file)
    if (ENGINE_FIXTURE.test(file)) {
      vitest.add('packages/engine')
      vitest.add('packages/mcp-server')
    }
    if (file === '.github/query-budget.json') vitest.add('packages/engine')
    if (FROM_ROOT.test(file)) vitest.add('.')
    // The site imports the finder's shared client.
    else if (/^(frontend|packages\/finder)\//.test(file)) vitest.add('frontend')
    else if (file.startsWith('packages/mcp-server/'))
      vitest.add('packages/mcp-server')
    else if (file.startsWith('packages/engine/')) {
      vitest.add('packages/engine')
      vitest.add('frontend')
      vitest.add('packages/mcp-server')
    }
  }
  const stories = read.some((file) =>
    RUNS_STORIES.some((pattern) => pattern.test(file)),
  )
  return {
    full: null,
    vitest: VITEST_FOLDERS.filter((f) => vitest.has(f)),
    stories,
    skip,
  }
}
