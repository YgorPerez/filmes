import { configDefaults, defineConfig } from 'vite-plus'

// The test files a plan leaves out (`scripts/affected.ts`: the slow tests,
// when the diff touches neither the evaluation nor the load), with paths
// from the repo root. Each project names them: a project's `exclude`
// replaces `--exclude` and the root's.
const skipped = (process.env.FILMES_TEST_SKIP ?? '')
  .split(/\s+/)
  .filter((file) => file.startsWith('packages/engine/'))
  .map((file) => file.slice('packages/engine/'.length))

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Every test runs once per DataStore (#465): filmes-dados in git, and
    // the same documents in users.sqlite (`test/fixture.ts`). One store
    // after the other, so the suite never runs twice at once on a loaded
    // machine.
    projects: [
      {
        extends: true,
        test: {
          name: 'git',
          sequence: { groupOrder: 0 },
          exclude: [...configDefaults.exclude, ...skipped],
        },
      },
      {
        extends: true,
        test: {
          sequence: { groupOrder: 1 },
          name: 'sqlite',
          env: { FILMES_ENGINE_TEST_STORE: 'sqlite' },
          // The git store's own tests, and the sqlite store's, which pick
          // their store themselves.
          exclude: [
            'test/data-store-git.test.ts',
            'test/data/data-store-sqlite.test.ts',
            'test/data/data-transfer.test.ts',
            ...skipped,
          ],
        },
      },
    ],
    // Several tests check every code point. They take ~1-2 s alone but pass 5 s when other sessions load
    // this machine (load average 20-50), so the limit is generous.
    testTimeout: 30_000,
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
