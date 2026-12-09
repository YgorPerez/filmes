import { configDefaults, defineConfig } from 'vite-plus'

// The test files a plan leaves out (`scripts/affected.ts`: the slow tests,
// when the diff touches neither the evaluation nor the load), with paths
// from the repo root. Each project names them: a project's `exclude`
// replaces `--exclude` and the root's.
const skipped = (process.env.FILMES_TEST_SKIP ?? '')
  .split(/\s+/)
  .filter((file) => file.startsWith('packages/engine/'))
  .map((file) => file.slice('packages/engine/'.length))

/** `FILMES_TEST_STORES=all` runs the whole suite on both stores, as the
 * nightly does. By default only `sqlite`, the store production runs on,
 * takes the whole suite (#1191, map #1189). */
const ALL_STORES = process.env['FILMES_TEST_STORES'] === 'all'

const EVERY_TEST = ['test/**/*.test.ts']

/** Tests that pick their store themselves, or are about what only the git
 * store does: they run once, on the `git` project. */
const OWN_STORE_TESTS = [
  'test/data-store-git.test.ts',
  'test/data/git-folder.test.ts',
  'test/data/data-store-sqlite.test.ts',
  'test/data/data-transfer.test.ts',
  'test/data/nightly.test.ts',
]

/** What the `git` project runs by default: the data store's own tests.
 * A new test goes here only when it is about the store: the DataStore
 * seam, filmes-dados as a folder or a git repository (put it in
 * `test/data/git-folder.test.ts`), the import and export between the
 * stores, the nightly export. Any other test runs on `sqlite` alone. */
const GIT_STORE_TESTS = [
  ...OWN_STORE_TESTS,
  'test/data/data-store.test.ts',
  'test/data/documents.test.ts',
]

export default defineConfig({
  test: {
    environment: 'node',
    // One Vitest project per DataStore (#465): filmes-dados in git, and the
    // same documents in users.sqlite (`test/fixture.ts`). One store after
    // the other, so two suites never run at once on a loaded machine. Each
    // project has its own `include`: Vitest adds a project's to the root's.
    projects: [
      {
        extends: true,
        test: {
          name: 'git',
          sequence: { groupOrder: 0 },
          include: ALL_STORES ? EVERY_TEST : GIT_STORE_TESTS,
          exclude: [...configDefaults.exclude, ...skipped],
        },
      },
      {
        extends: true,
        test: {
          sequence: { groupOrder: 1 },
          name: 'sqlite',
          env: { FILMES_ENGINE_TEST_STORE: 'sqlite' },
          include: EVERY_TEST,
          exclude: [...OWN_STORE_TESTS, ...skipped],
        },
      },
    ],
    // Several tests check every code point. They take ~1-2 s alone but pass 5 s when other sessions load
    // this machine (load average 20-50), so the limit is generous.
    testTimeout: 30_000,
    // Never write a snapshot outside `vitest -u`. Vitest's default away from
    // CI (`new`) writes any snapshot the file lacks. A test that times out
    // keeps running, and its late `toMatchSnapshot` lands on the test running
    // by then, as that test's second snapshot: a new key, written into the
    // recorded `.snap`. With `none` that assertion fails (#1205).
    update: 'none',
    // Builds the fixture database with the engine's rebuild, once (see the
    // file).
    globalSetup: ['test/global-setup.ts'],
    // The fixture is built from these, outside the import graph: with
    // `--changed` (the push hook), a change to one of them reruns every test.
    forceRerunTriggers: [
      '**/package.json/**',
      '**/vite.config.*/**',
      '**/tests/fixture/**',
      // The schema the rebuild applies, read at run time.
      '**/engine/src/rebuild/schema/**/*.sql',
      '**/config/*.{toml,json}',
    ],
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json'],
      include: ['src/**/*.ts'],
    },
  },
})
