import { createRequire } from 'node:module'
import { dirname, relative, resolve } from 'node:path'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite-plus'

const FINDER = resolve(import.meta.dirname, '../../packages/finder')

// The phone's and the TV's screens (`packages/finder`, #2722) render here
// through react-native-web, styled by uniwind as on the phone (ADR 0016).
// uniwind is the finder's dependency, not the app's: depending on it here
// would bring its Metro and React Native peers into the app.
const fromFinder = createRequire(resolve(FINDER, 'package.json'))
const UNIWIND = dirname(fromFinder.resolve('uniwind/package.json'))
const { uniwind } = fromFinder('uniwind/vite') as {
  uniwind: (config: { cssEntryFile: string; dtsFile?: string }) => Plugin
}

/** `react-native` for a finder story: the stand-in, which re-exports
 * uniwind's web components (each one turns `className` into the classes
 * react-native-web passes to the DOM) and adds what the web lacks. */
const REACT_NATIVE = resolve(FINDER, 'story-react-native.tsx')

function finderScreens(): Plugin[] {
  const theme = uniwind({
    cssEntryFile: relative(process.cwd(), resolve(FINDER, 'global.css')),
    dtsFile: relative(process.cwd(), resolve(FINDER, 'uniwind-types.d.ts')),
  })
  const own = theme.config as () => {
    css: object
    optimizeDeps: object
    resolve: object
  }
  const styleSheet = theme.resolveId as (
    source: string,
    importer?: string,
  ) => string | undefined
  return [
    {
      name: 'finder-react-native',
      enforce: 'pre',
      resolveId(source, importer, options) {
        if (source !== 'react-native' || !importer) return
        // uniwind's components wrap react-native-web's.
        if (importer.startsWith(UNIWIND))
          return this.resolve('react-native-web', importer, {
            ...options,
            skipSelf: true,
          })
        return importer === REACT_NATIVE
          ? resolve(UNIWIND, 'dist/module/components/web/index.js')
          : REACT_NATIVE
      },
    },
    {
      ...theme,
      // uniwind reads Vite's major version to pick its options, and Vite+
      // reports its own (1.x): it would pick Vite 7's esbuild options and an
      // alias that sends `react-native` to its components from everywhere.
      // These are its Vite 8 options, with the alias above in place of its.
      config(_, { mode }) {
        const { css } = own()
        return {
          css,
          // React Native's flag, which uniwind reads for its warnings.
          define: { __DEV__: JSON.stringify(mode !== 'production') },
          optimizeDeps: {
            // The app reaches react-native-web through the finder.
            include: ['@filmes/finder > react-native-web'],
            exclude: ['uniwind', 'react-native'],
            rolldownOptions: {
              plugins: [
                {
                  name: 'uniwind-rolldown-plugin',
                  resolveId: (source: string, importer?: string) =>
                    styleSheet(source, importer),
                },
              ],
            },
          },
        }
      },
    },
  ]
}

// The stories' Vite: the app's Tailwind and React, without TanStack Start and
// nitro, which build the server no story has.
export default defineConfig({
  // A site screen's server function loads the link cards' renderer when it
  // runs (`platform/card-image.ts`), and the build follows that import even
  // though no story calls one: its `.wasm?inline`, as the app takes it.
  assetsInclude: ['**/*.wasm'],
  resolve: {
    tsconfigPaths: true,
    // react-native-web's order: a `.web` file before the shared one, as
    // `platform.tsx` stands before `platform.native.tsx`.
    extensions: [
      '.web.tsx',
      '.web.ts',
      '.mjs',
      '.js',
      '.mts',
      '.ts',
      '.jsx',
      '.tsx',
      '.json',
    ],
    // A piece's module may define a server function next to what the piece
    // uses (`content/catalog-search.ts`). Without the Start plugin, Start's
    // own modules do not run in the browser: the stories get stand-ins whose
    // server functions refuse the call. No story calls one.
    alias: [
      {
        find: /^@tanstack\/react-start$/,
        replacement: resolve(
          import.meta.dirname,
          '../src/platform/storybook/start-stand-in.ts',
        ),
      },
      {
        find: /^@tanstack\/react-start\/server$/,
        replacement: resolve(
          import.meta.dirname,
          '../src/platform/storybook/start-server-stand-in.ts',
        ),
      },
    ],
  },
  plugins: [
    ...finderScreens(),
    tailwindcss(),
    viteReact(),
    // The React Compiler too, so the story renders as the app's browser
    // bundle renders.
    babel({ presets: [reactCompilerPreset()] }),
  ],
})
