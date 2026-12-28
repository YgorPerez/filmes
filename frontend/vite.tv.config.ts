import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, minifySync, type Plugin } from 'vite-plus'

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
  // Nor does the call need the function Vite wraps it in.
  renderChunk: (code) =>
    code.replace(
      /\w+\(async \(\) => \{\s*const \{[^}]*\} = await (import\([^)]*\));\s*return \{[^}]*\};\s*\}, __VITE_PRELOAD__\)/g,
      '$1',
    ),
})

const target = 'chrome68'

/** On these TVs a #field needs a WeakMap and helpers for every access. Keep
 * private members local to their class with TypeScript and reserve the _ prefix
 * for those members. Shorten them within their own module, before chunking.
 * Public members and every property crossing a module or the wire keep their names. */
const privateMembers = (): Plugin => ({
  name: 'tv-page-private-members',
  enforce: 'post',
  transform(code, id) {
    if (!id.includes('/src/ui/tv-page/') || !id.endsWith('.ts')) return
    const {
      code: js,
      map,
      errors,
    } = minifySync(id, code, {
      compress: { target },
      mangleProps: { include: /^_[a-z]/ },
      sourcemap: true,
    })
    if (errors.length) throw new Error('Could not minify the TV page')
    return { code: js, map: JSON.stringify(map) }
  },
})

// `pnpm build`'s fourth bundle: the page a TV's own browser opens at `/tv`
// (#4024), one CSS file and one script among the site's assets, and what the
// script loads only for a file it converts (#4026). TVs from 2020
// have Chromium 68 (webOS 5) or 69 (Tizen 5.5), far below what the site's own
// build is for. The target rewrites the syntax and adds no missing function.
export default defineConfig({
  publicDir: false,
  resolve: { tsconfigPaths: true },
  plugins: [plainImport(), fileNames(), privateMembers()],
  build: {
    outDir: '.output/public',
    // The site is already there: `vp build` made it just before.
    emptyOutDir: false,
    target,
    cssTarget: target,
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: {
      // Plain data tables like the playback settings have no getters.
      treeshake: { propertyReadSideEffects: false },
      // A field of a class is set, not defined by a chain of helpers: no class
      // of the page extends another, where the two would differ.
      transform: {
        typescript: { removeClassFieldsWithoutInitializer: true },
        assumptions: { setPublicClassFields: true },
      },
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
