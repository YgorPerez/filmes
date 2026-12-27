// The player's sheet leaves out the classes that the app's has already
// (`finder-player.css`). One that the app no longer uses would then be in
// neither, and the player would lose it without a word.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import { build, type Plugin } from 'vite-plus'
import { expect, it } from 'vite-plus/test'

/** The classes of the built sheet, `change` made to its source first. */
async function classesOf(file: string, change = (css: string) => css) {
  const path = resolve(import.meta.dirname, file)
  const source: Plugin = {
    name: 'source',
    enforce: 'pre',
    transform: (css, id) =>
      id.endsWith(file.replace(/^.*\//, '')) ? change(css) : undefined,
  }
  const built = await build({
    configFile: false,
    logLevel: 'silent',
    plugins: [source, tailwindcss()],
    build: { write: false, minify: false, rolldownOptions: { input: path } },
  })
  const css = [built]
    .flat()
    .flatMap((each) => ('output' in each ? each.output : []))
    .map((each) => (each.type === 'asset' ? String(each.source) : ''))
    .join('')
  return new Set(css.match(/\.(?:\\.|[\w-])+/g))
}

/** Words of comments, which are no class in either sheet. */
const WORDS = readFileSync(
  resolve(import.meta.dirname, '../styles.css'),
  'utf8',
).match(/^@source not inline.*$/m)![0]

it('each class the player leaves out is in the app’s sheet', async () => {
  const [app, player, whole] = await Promise.all([
    classesOf('app.css'),
    classesOf('finder-player.css'),
    classesOf('finder-player.css', (css) =>
      css.replace(/^@source not inline.*$/gm, '').concat(WORDS),
    ),
  ])
  expect(whole.size).toBeGreaterThan(player.size)
  expect([...whole].filter((one) => !app.has(one) && !player.has(one))).toEqual(
    [],
  )
})
