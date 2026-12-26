import { createRequire } from 'node:module'
import { dirname, relative, resolve } from 'node:path'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import viteReact, { reactCompilerPreset } from '@vitejs/plugin-react'
import {
  defineConfig,
  normalizePath,
  transformWithOxc,
  type Plugin,
} from 'vite-plus'
import { thirdPartyNotices } from '../scripts/third-party-notices'

// Vite names every module with `/`, on Windows too, and `node:path` answers
// with `\` there: a path compared with a module's goes through
// `normalizePath`.
const FINDER = normalizePath(
  resolve(import.meta.dirname, '../../packages/finder'),
)

// The phone's and the TV's screens (`packages/finder`, #2722) render here
// through react-native-web, styled by uniwind as on the phone (ADR 0016).
// uniwind is the finder's dependency, not the app's: depending on it here
// would bring its Metro and React Native peers into the app.
const fromFinder = createRequire(resolve(FINDER, 'package.json'))
const UNIWIND = normalizePath(
  dirname(fromFinder.resolve('uniwind/package.json')),
)
const { uniwind } = fromFinder('uniwind/vite') as {
  uniwind: (config: { cssEntryFile: string; dtsFile?: string }) => Plugin
}

/** `react-native` for a finder story: the stand-in, which re-exports
 * uniwind's web components (each one turns `className` into the classes
 * react-native-web passes to the DOM) and adds what the web lacks. */
const REACT_NATIVE = `${FINDER}/story-react-native.tsx`

const COMPONENTS = `${UNIWIND}/dist/module/components/web/index.js`

/** `./device` for a finder story: the stand-in, since the Expo module the
 * app reads (#2754) does not exist in the browser. */
const DEVICE = `${FINDER}/story-device.ts`

/** Where `react-native` goes: uniwind's components wrap react-native-web's,
 * the stand-in takes uniwind's components, and every other module the
 * stand-in. */
const reactNative: Plugin = {
  name: 'finder-react-native',
  enforce: 'pre',
  resolveId(source, importer = '', options) {
    if (source !== 'react-native') return
    const from = normalizePath(importer)
    if (from.startsWith(UNIWIND))
      return this.resolve('react-native-web', importer, {
        ...options,
        skipSelf: true,
      })
    return from === REACT_NATIVE ? COMPONENTS : REACT_NATIVE
  },
}

/** A finder screen's `./device` goes to its stand-in. */
const finderDevice: Plugin = {
  name: 'finder-device',
  enforce: 'pre',
  resolveId(source, importer = '') {
    return source === './device' && dirname(normalizePath(importer)) === FINDER
      ? DEVICE
      : undefined
  },
}

/** The rn-primitives under React Native Reusables (#2748) ship their ESM
 * with JSX in `.mjs` files, which Vite reads as plain JavaScript. They stay
 * out of the dependency bundle and this compiles each one. */
const RN_PRIMITIVES = [
  'alert-dialog',
  'avatar',
  'checkbox',
  'dialog',
  'hooks',
  'portal',
  'separator',
  'slot',
  'switch',
  'tabs',
  'toggle',
  'toggle-group',
  'types',
  'utils',
].map((name) => `@rn-primitives/${name}`)
const rnPrimitives: Plugin = {
  name: 'finder-rn-primitives',
  async transform(code, id) {
    const file = id.split('?')[0]!
    if (!/[\\/]@rn-primitives[\\/].*\.mjs$/.test(file)) return
    const { code: js, map } = await transformWithOxc(code, file, {
      lang: 'jsx',
      jsx: { runtime: 'automatic' },
    })
    return { code: js, map }
  },
}

/** The three of the vote's swipe (#3482) read Vitest's `NODE_ENV`, "test", as
 * Jest, and then Reanimated and Worklets put a timer in the place of the
 * page's `requestAnimationFrame`, for every story: a play that waits some
 * frames waits a quarter of their time. For them it is "development", as in
 * Storybook's own page. For them alone: under "test" react-native-web's
 * `Animated` is its still stand-in, which the other stories are written on. */
const noJest = {
  name: 'finder-no-jest',
  transform(code: string, id: string) {
    if (
      !/[\\/]react-native-(gesture-handler|reanimated|worklets)[\\/](?!.*[\\/]node_modules[\\/])/.test(
        id,
      )
    )
      return
    return code.replaceAll("process.env.NODE_ENV === 'test'", 'false')
  },
}

/** uniwind's plugin with its Vite 8 options. It reads Vite's major version
 * to pick them, and Vite+ reports its own (1.x): it would pick Vite 7's
 * esbuild options and an alias that sends `react-native` to its components
 * from everywhere, where `reactNative` above routes it. */
function finderTheme(): Plugin {
  const theme = uniwind({
    cssEntryFile: relative(process.cwd(), resolve(FINDER, 'global.css')),
    dtsFile: relative(process.cwd(), resolve(FINDER, 'uniwind-types.d.ts')),
  })
  const own = theme.config as () => { css: object }
  const styleSheet = theme.resolveId as (
    source: string,
    importer?: string,
  ) => string | undefined
  return {
    ...theme,
    config: (_, { mode }) => ({
      css: own().css,
      // React Native's flag, which uniwind reads for its warnings.
      define: { __DEV__: JSON.stringify(mode !== 'production') },
      optimizeDeps: {
        // The app reaches all four through the finder. The three of the vote's
        // swipe (#3482) ask for `react-native`, which `reactNative` routes,
        // and for CommonJS packages, which only a bundled one may.
        include: [
          '@filmes/finder > react-native-web',
          '@filmes/finder > react-native-gesture-handler',
          '@filmes/finder > react-native-reanimated',
          '@filmes/finder > react-native-worklets',
        ],
        // FlashList asks for `react-native`, which `reactNative` routes.
        exclude: [
          'uniwind',
          'react-native',
          '@shopify/flash-list',
          ...RN_PRIMITIVES,
        ],
        rolldownOptions: {
          plugins: [
            { name: 'uniwind-rolldown-plugin', resolveId: styleSheet },
            noJest,
          ],
          // The bundle of the dependencies does not read `resolve.extensions`
          // below: its own list, with Gesture Handler's web files first.
          resolve: {
            extensions: [
              '.web.js',
              '.tsx',
              '.ts',
              '.jsx',
              '.js',
              '.css',
              '.json',
            ],
          },
        },
      },
    }),
  }
}

/** The notices' data for the Créditos' libraries screen (#2723), without
 * the app's audit of its client chunks, which a story's bundle is not. */
function noticesData(): Plugin {
  const { generateBundle: _audit, ...data } = thirdPartyNotices()
  return data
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
    // `platform.tsx` stands before `platform.native.tsx`, Gesture Handler's
    // `HostGestureDetector.web.js` before Android's and FlashList's
    // `measureLayout.web.js` before the one that asks Android. After `.mjs`,
    // which rn-primitives' own web files have too.
    extensions: [
      '.web.tsx',
      '.web.ts',
      '.mjs',
      '.web.js',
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
    reactNative,
    finderDevice,
    rnPrimitives,
    finderTheme(),
    noticesData(),
    tailwindcss(),
    viteReact(),
    // The React Compiler too, so the story renders as the app's browser
    // bundle renders.
    babel({ presets: [reactCompilerPreset()] }),
  ],
})
