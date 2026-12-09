import { defineConfig } from 'vite-plus'

/** `FILMES_TEST_STORES=all` runs the suite on both stores, as the nightly
 * does (#1191, map #1189). */
const ALL_STORES = process.env['FILMES_TEST_STORES'] === 'all'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // One Vitest project per DataStore (#465), as in the engine. No test
    // here is about the store, so by default only `sqlite`, the store
    // production runs on, has a project; a test about the git store belongs
    // in the engine (`GIT_STORE_TESTS` in its `vite.config.ts`).
    projects: [
      ...(ALL_STORES
        ? [
            {
              extends: true as const,
              test: { name: 'git', sequence: { groupOrder: 0 } },
            },
          ]
        : []),
      {
        extends: true,
        test: {
          sequence: { groupOrder: 1 },
          name: 'sqlite',
          env: { FILMES_ENGINE_TEST_STORE: 'sqlite' },
        },
      },
    ],
    // Every call runs the real engine on a copy of the fixture; the limit is
    // the engine's, for the same loaded machine.
    testTimeout: 30_000,
    // The engine's fixture (filmes-dados and config in English, the database
    // from its `rebuild`), built once and cached, as in the engine's tests.
    globalSetup: ['../engine/test/global-setup.ts'],
    // The fixture is built from these, outside the import graph.
    forceRerunTriggers: [
      '**/package.json/**',
      '**/vite.config.*/**',
      '**/tests/fixture/**',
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
