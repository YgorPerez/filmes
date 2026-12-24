import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, onTestFinished, test } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { sourceMaps } from '../server/source-maps.ts'
import { publicKeyOf, sealClosed } from './map-box.ts'
import { sourceMapFiles } from './source-maps.ts'

// The build's source maps (#2929): none beside a file of the site, none that reads without the key.

const KEY = 'a key of the test'
const SOURCE = resolve(import.meta.dirname, 'source-maps.ts')
const lines = readFileSync(SOURCE, 'utf8').split('\n')
/** The line, from 0, of the body of the function called `name`. */
const within = (name: string) =>
  lines.findIndex((line) => line.includes(`function ${name}(`)) + 1

/** A number of a map's `mappings`. */
function vlq(value: number): string {
  const digits =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
  let rest = value * 2
  let text = ''
  do {
    const digit = rest % 32
    rest = Math.floor(rest / 32)
    text += digits[rest > 0 ? digit + 32 : digit]
  } while (rest > 0)
  return text
}

test.each([
  ['with the key', { FILMES_SOURCE_MAPS_KEY: KEY }, () => undefined],
  // The deploy's build, and the job after it.
  [
    'closed to its public key',
    { FILMES_SOURCE_MAPS_FOR: publicKeyOf(KEY) },
    (out: string) => sealClosed(out, KEY),
  ],
])(
  'a build %s takes the maps out of the site, and only the key gives our line and function',
  (_, env, then) => {
    const root = tempFolder('source-maps', onTestFinished)
    const out = join(root, 'source-maps')
    const assets = join(root, 'public/assets')
    const plugin = sourceMapFiles(env, out)!
    const { handler } = plugin.generateBundle as unknown as {
      handler: (this: object, options: object, bundle: object) => void
    }
    const map = {
      version: 3,
      sources: [
        `${SOURCE}?tss-serverfn-split`,
        join(root, 'node_modules/react/index.js'),
      ],
      sourcesContent: ['what we wrote'],
      names: [],
      mappings: `AA${vlq(within('sourceName'))}A,UCAA`,
    }
    const bundle = {
      'page-AbCdEf12.js': { type: 'chunk', map },
      'page-AbCdEf12.js.map': { type: 'asset' },
      'app.css': { type: 'asset' },
    }
    handler.call({ environment: { name: 'client' } }, { dir: assets }, bundle)
    expect(Object.keys(bundle)).toEqual(['page-AbCdEf12.js', 'app.css'])
    expect(existsSync(out)).toBe(false)
    handler.call({ environment: { name: 'nitro' } }, { dir: root }, {})

    expect(readdirSync(join(out, 'site'))).toEqual(['page-AbCdEf12.js'])
    const built = readFileSync(join(out, 'site/page-AbCdEf12.js'), 'latin1')
    expect(built).not.toMatch(/what we wrote|source-maps/)
    then(out)
    const sealed = readFileSync(join(out, 'site/page-AbCdEf12.js'), 'latin1')
    expect(sealed).not.toMatch(/what we wrote|source-maps/)
    const stack = ['page-AbCdEf12.js:1:1']
    expect(sourceMaps([join(out, 'site')], KEY)(stack)).toEqual([
      {
        file: 'frontend/scripts/source-maps.ts',
        line: within('sourceName') + 1,
        name: 'sourceName',
      },
    ])
  },
)

test('without the key the build makes none', () => {
  expect(sourceMapFiles({})).toBeUndefined()
})
