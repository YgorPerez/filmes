import {
  cpSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { expect, it } from 'vite-plus/test'
import { rankingCode } from './ranking-code.ts'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'

const ROOT = resolve(import.meta.dirname, '../..')
const SRC = 'packages/engine/src'

/** What the name reads, in a checkout of its own. */
function aCheckout() {
  const root = tempFolder('ranking-code')
  for (const path of [
    SRC,
    'config/other_releases.toml',
    'frontend/Dockerfile',
    'pnpm-lock.yaml',
    'pnpm-workspace.yaml',
  ])
    cpSync(join(ROOT, path), join(root, path), { recursive: true })
  mkdirSync(join(root, 'node_modules'))
  symlinkSync(
    join(ROOT, 'packages/engine/node_modules/effect'),
    join(root, 'node_modules/effect'),
  )
  return {
    name: () => rankingCode(root),
    change(path: string, from: string, to: string) {
      const text = readFileSync(join(root, path), 'utf8')
      if (!text.includes(from)) throw new Error(`${path} has no ${from}`)
      writeFileSync(join(root, path), text.replace(from, to))
    },
  }
}

it('is the same in another folder, and when the engine changes elsewhere', async () => {
  const checkout = aCheckout()
  const before = await rankingCode(ROOT)
  expect(before).toMatch(/^[0-9a-f]{32}$/)
  expect(await checkout.name()).toBe(before)

  // The one-line changes that threw the rankings away on 2026-12-24, one
  // beside the ranking in its own file, and a comment in the ranking.
  checkout.change(`${SRC}/people/terms.ts`, 'export const', '\nexport const')
  checkout.change(`${SRC}/failures/fields.ts`, 'export const', '\nexport const')
  checkout.change(
    `${SRC}/recommendation/candidates.ts`,
    'Effect.sleep(50)',
    'Effect.sleep(60)',
  )
  checkout.change(
    `${SRC}/recommendation/candidates.ts`,
    '/** `similarRanking`, measured.',
    '/** Measured.',
  )
  expect(await checkout.name()).toBe(before)
})

it.each([
  ['how it sorts', 'recommendation/candidates.ts', '-a[1], a[0]]', '-a[1]]'],
  [
    'which films it takes',
    'recommendation/candidates.ts',
    'votos >= ?',
    'votos > ?',
  ],
  [
    'how it measures a pair',
    'recommendation/similarity.ts',
    'weightOf(weights, source) * v',
    'weightOf(weights, source) * v * v',
  ],
  ['a SQL function', 'sqlite/Sqlite.ts', 'Math.log1p(x)', 'Math.log(x)'],
])('changes with %s', async (_what, path, from, to) => {
  const checkout = aCheckout()
  checkout.change(`${SRC}/${path}`, from, to)
  expect(await checkout.name()).not.toBe(await rankingCode(ROOT))
})

it.each(['config/other_releases.toml', 'pnpm-lock.yaml'])(
  'changes with %s',
  async (path) => {
    const checkout = aCheckout()
    checkout.change(path, '\n', '\n# another\n')
    expect(await checkout.name()).not.toBe(await rankingCode(ROOT))
  },
)
