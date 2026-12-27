import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { defineConfig, type Plugin } from 'vite-plus'

/** The server finds the page's files by their names (`src/platform/tv-page.ts`),
 * beside its own entry. */
const fileNames = (): Plugin => ({
  name: 'tv-page-file-names',
  writeBundle({ dir }, bundle) {
    const named = (end: string) => {
      const [name, ...others] = Object.keys(bundle).filter((file) =>
        file.endsWith(end),
      )
      if (!name || others.length > 0)
        throw new Error(`The TV page takes one ${end} file`)
      return '/' + name
    }
    const server = join(dir!, '../server')
    mkdirSync(server, { recursive: true })
    writeFileSync(
      join(server, 'tv-page.json'),
      JSON.stringify({ script: named('.js'), style: named('.css') }),
    )
  },
})

// `pnpm build`'s fourth bundle: the page a TV's own browser opens at `/tv`
// (#4024), one script and one CSS file among the site's assets. TVs from 2020
// have Chromium 68 (webOS 5) or 69 (Tizen 5.5), far below what the site's own
// build is for. The target rewrites the syntax and adds no missing function.
export default defineConfig({
  publicDir: false,
  resolve: { tsconfigPaths: true },
  plugins: [fileNames()],
  build: {
    outDir: '.output/public',
    // The site is already there: `vp build` made it just before.
    emptyOutDir: false,
    target: 'chrome68',
    cssTarget: 'chrome68',
    // Else an `iife` puts the CSS in a `<style>`, which the policy refuses.
    cssCodeSplit: false,
    modulePreload: false,
    rolldownOptions: {
      input: { 'tv-page': 'src/ui/tv-page/build.ts' },
      output: {
        format: 'iife',
        entryFileNames: 'assets/[name]-[hash].js',
        assetFileNames: 'assets/tv-page-[hash][extname]',
      },
    },
  },
})
