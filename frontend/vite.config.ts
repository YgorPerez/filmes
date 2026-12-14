import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react'
import { nitro } from 'nitro/vite'
import { defineConfig, type PluginOption } from 'vite-plus'
import { routePreloads } from './scripts/route-preloads'

// Vitest only needs React: Start and nitro build the server, which no Vitest
// test uses.
const appPlugins = (): PluginOption[] => [
  // The Tailwind classes (`styles.css`, `ui/tokens.css`), before Start.
  tailwindcss(),
  // Import a route once, including its loader, pending UI and 404. Leaving
  // any of those eager can pull the entire screen into the route tree.
  tanstackStart({
    router: {
      codeSplittingOptions: {
        defaultBehavior: [
          [
            'loader',
            'pendingComponent',
            'component',
            'notFoundComponent',
            'errorComponent',
          ],
        ],
      },
    },
  }),
  routePreloads(),
  nitro(),
  viteReact(),
  // The React Compiler memoizes every component and hook in the build.
  // React's plugin 6 no longer brings Babel, and the compiler is still a
  // Babel plugin: it runs through `@rolldown/plugin-babel`, only in the
  // browser bundle (the preset skips SSR).
  babel({ presets: [reactCompilerPreset()] }),
]

export default defineConfig({
  environments: {
    client: {
      build: {
        rolldownOptions: {
          output: {
            // Rolldown's codeSplitting replaces advancedChunks. Keep the Start
            // client entry with the app: it imports the router instance.
            codeSplitting: {
              includeDependenciesRecursively: false,
              minSize: 4096,
              groups: [
                {
                  name: 'react',
                  test: /node_modules\/(react|react-dom|scheduler)\//,
                  priority: 30,
                },
                {
                  name: 'tanstack',
                  test: /node_modules\/(?:@tanstack\/(?:react-router|router-core|history|react-store|store|react-query|query-core)|seroval|seroval-plugins|cookie-es|use-sync-external-store)\//,
                  tags: ['$initial'],
                  priority: 20,
                },
                { name: 'startup', tags: ['$initial'], priority: 10 },
                // Group by fan-out alone. A size filter can strand a dependency
                // in a chunk that imports this one, breaking initialization.
                { name: 'shared', minShareCount: 25, priority: 5 },
                // Meu gosto and Pessoa open the same import and export screens.
                // Share their small route entries without pulling either screen
                // into startup or loading imports on the export page.
                {
                  name: 'import-entries',
                  test: /\/routes\/_owner\/(?:meu-gosto|pessoas\/\$pessoa)\/importar\.tsx\?/,
                },
                {
                  name: 'export-entries',
                  test: /\/routes\/_owner\/(?:meu-gosto|pessoas\/\$pessoa)\/levar\.tsx\?/,
                },
                // Friends and the profile links in its navigation are read
                // together. Keep their small route entries in one request.
                {
                  name: 'social',
                  test: /\/routes\/(?:_owner\/(?:amigos\/[^/]+|pessoas\/index)|u\/\$handle\/(?:index|seguindo|seguidores))\.tsx\?/,
                  includeDependenciesRecursively: true,
                },
              ],
            },
          },
        },
      },
    },
  },
  resolve: { tsconfigPaths: true },
  // resvg's WebAssembly goes into the share image's chunk as an asset
  // (`?inline`, `platform/year-in-review-image.ts`, #628): Vite only takes
  // a `.wasm` as `?init` otherwise.
  assetsInclude: ['**/*.wasm'],
  plugins: process.env.VITEST ? [viteReact()] : appPlugins(),
  test: {
    include: [
      'src/**/*.test.{ts,tsx}',
      'scripts/**/*.test.ts',
      'nginx/**/*.test.ts',
      'lint/**/*.test.ts',
    ],
    // The stories run in a Chrome (`vitest.stories.config.ts`).
    exclude: ['src/**/*.browser.test.tsx'],
    environment: 'node',
    // The DOM tests (`@vitest-environment happy-dom`) run with reduced
    // motion, so a Voto counts at once; a test that wants the animation
    // stubs `matchMedia`.
    environmentOptions: {
      happyDOM: { settings: { device: { prefersReducedMotion: 'reduce' } } },
    },
    setupFiles: ['./vitest.setup.ts'],
    // The manifest reads its colors from the tokens (`platform/pwa.ts`);
    // Vitest blanks every other stylesheet.
    css: { include: [/tokens\.css/u] },
    // The deploy tests run real ssh/rsync fakes and the engine tests read the
    // fixture; they pass 5 s when other sessions load this machine.
    testTimeout: 30_000,
    // The engine's fixture (English filmes-dados and config, the database
    // the engine builds), for the tests that run the real engine
    // (`useFixture`). Built once and cached, as in the engine's own tests.
    globalSetup: ['../packages/engine/test/global-setup.ts'],
    // The coverage serves `fallow health` (the `json` format) and has a
    // floor: the measured value, which rises with it and never falls.
    coverage: {
      provider: 'v8',
      reporter: ['text-summary', 'json'],
      include: ['src/**/*.{ts,tsx}', 'scripts/**/*.ts', 'lint/**/*.ts'],
      // The stories and their harness run in `pnpm test:stories`, not here.
      exclude: [
        'src/routeTree.gen.ts',
        'src/**/*.stories.tsx',
        'src/platform/storybook/**',
      ],
      // The routes and the router are covered by the build and its `/`
      // (CI's `build` job), not by Vitest; the deploy scripts' `ssh` and
      // `scp` and their command lines, by the deploy itself.
    },
  },
})
