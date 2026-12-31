import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { brotliDecompressSync, gzipSync } from 'node:zlib'
import { expect, test } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { brotliAssets } from './brotli-assets.ts'

test('each script and style gets a smaller Brotli copy beside it, and nothing else does', async () => {
  const folder = tempFolder('brotli-assets')
  const at = (name: string) => join(folder, name)
  const code = Array.from(
    { length: 400 },
    (_, n) => `export const title${n} = () => film(${n * 7919})\n`,
  ).join('')
  for (const name of ['page-abcdefgh.js', 'page-abcdefgh.css', 'a.woff2'])
    writeFileSync(at(name), code)
  // Too small for a copy to be worth its own file.
  writeFileSync(at('tiny-abcdefgh.js'), 'export{}')
  mkdirSync(at('folder.js'))

  const sum = await brotliAssets(folder)

  for (const name of ['page-abcdefgh.js', 'page-abcdefgh.css']) {
    const copy = readFileSync(at(`${name}.br`))
    expect(brotliDecompressSync(copy).toString()).toBe(code)
    // Smaller than what Nginx compresses as it answers.
    expect(copy.length).toBeLessThan(gzipSync(code, { level: 5 }).length)
  }
  for (const name of ['a.woff2', 'tiny-abcdefgh.js', 'folder.js'])
    expect(existsSync(at(`${name}.br`))).toBe(false)
  expect(sum.files).toBe(2)

  // A second run finds the copies and makes none of the copies.
  expect((await brotliAssets(folder)).files).toBe(2)
  expect(existsSync(at('page-abcdefgh.js.br.br'))).toBe(false)
})
