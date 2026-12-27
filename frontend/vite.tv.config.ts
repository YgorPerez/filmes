import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite-plus'

/** The server finds the page's files by their names (`src/platform/tv-page.ts`),
 * beside its own entry. */
const fileNames = (): Plugin => ({
  name: 'tv-page-file-names',
  writeBundle({ dir }, bundle) {
    const chunks = Object.values(bundle)
    const code = chunks.filter((file) => file.type === 'chunk')
    const named = (what: string, found: { fileName: string }[]) => {
      const [file, ...others] = found
      if (!file || others.length > 0)
        throw new Error(`The TV page takes one ${what} file`)
      return '/' + file.fileName
    }
    const server = join(dir!, '../server')
    mkdirSync(server, { recursive: true })
    writeFileSync(
      join(server, 'tv-page.json'),
      JSON.stringify({
        script: named(
          'script',
          code.filter((file) => file.isEntry),
        ),
        style: named(
          'CSS',
          chunks.filter(({ fileName }) => fileName.endsWith('.css')),
        ),
        parts: code
          .filter((file) => !file.isEntry)
          .map(({ fileName }) => '/' + fileName),
      }),
    )
  },
})

/** Vite's own helper preloads the CSS and the chunks of an `import()`, with
 * functions these browsers lack. A part of the page has neither. */
const plainImport = (): Plugin => ({
  name: 'tv-page-plain-import',
  enforce: 'pre',
  load: (id) =>
    id === '\0vite/preload-helper.js'
      ? 'export const __vitePreload = (load) => load()'
      : undefined,
})

// `pnpm build`'s fourth bundle: the page a TV's own browser opens at `/tv`
// (#4024), one CSS file and one script among the site's assets, and what the
// script loads only for a file it converts (#4026). TVs from 2020
// have Chromium 68 (webOS 5) or 69 (Tizen 5.5), far below what the site's own
// build is for. The target rewrites the syntax and adds no missing function.
export default defineConfig({
  publicDir: false,
  resolve: { tsconfigPaths: true },
  plugins: [plainImport(), fileNames()],
  build: {
    outDir: '.output/public',
    // The site is already there: `vp build` made it just before.
    emptyOutDir: false,
    target: 'chrome68',
    cssTarget: 'chrome68',
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: {
      // A field of a class is set, not defined by a chain of helpers: no class
      // of the page extends another, where the two would differ.
      transform: { assumptions: { setPublicClassFields: true } },
      input: { 'tv-page': 'src/ui/tv-page/build.ts' },
      output: {
        // A module, as those browsers take, to have parts.
        format: 'es',
        entryFileNames: 'assets/[name]-[hash].js',
        chunkFileNames: 'assets/tv-page-[name]-[hash].js',
        assetFileNames: 'assets/tv-page-[hash][extname]',
      },
    },
  },
})
