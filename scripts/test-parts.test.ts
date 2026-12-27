import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vite-plus/test'
import { tempFolder } from '../packages/engine/test/temp-folder.ts'
import { partsFor, reachedTests } from './test-parts.ts'

/** A repository with these files. */
function repository(files: Record<string, string>) {
  const root = tempFolder('test-parts-')
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return (...changed: string[]) =>
    reachedTests(root, Object.keys(files), changed).toSorted()
}

describe('reachedTests', () => {
  const reached = () =>
    repository({
      'packages/engine/package.json': JSON.stringify({
        exports: { '.': './src/index.ts', './words': './src/words.ts' },
      }),
      'packages/engine/src/index.ts': `export * from './rank.ts'`,
      'packages/engine/src/rank.ts': `export const rank = 1`,
      'packages/engine/src/words.ts': `export const words = 1`,
      'packages/engine/test/rank.test.ts': `import { rank } from '../src/index.ts'`,
      'frontend/src/platform/list.ts': `import { rank } from '@filmes/engine'`,
      'frontend/src/ui/list.tsx': `const list = await import('#/platform/list')`,
      'frontend/src/ui/list.test.tsx': `import { List } from './list'`,
      'frontend/src/ui/words.test.ts': `import { words } from '@filmes/engine/words'`,
      'frontend/src/ui/alone.test.ts': `import { it } from 'vite-plus/test'`,
    })

  it('follows the imports across the packages, to the tests of each', () => {
    expect(reached()('packages/engine/src/rank.ts')).toEqual([
      'frontend/src/ui/list.test.tsx',
      'packages/engine/test/rank.test.ts',
    ])
    expect(reached()('packages/engine/src/words.ts')).toEqual([
      'frontend/src/ui/words.test.ts',
    ])
  })

  it('a test that changed is reached, and one that left is not', () => {
    expect(
      reached()(
        'frontend/src/ui/alone.test.ts',
        'frontend/src/ui/deleted.test.ts',
      ),
    ).toEqual(['frontend/src/ui/alone.test.ts'])
  })
})

describe('partsFor', () => {
  const tests = (folder: string, count: number) =>
    Array.from({ length: count }, (_, i) => `${folder}/${i}.test.ts`)
  const affected = { full: null, changed: [], reached: [] }

  it('a few tests stay in one part, and many take more, up to the most', () => {
    const parts = (count: number) =>
      partsFor('frontend', {
        ...affected,
        reached: tests('frontend/src', count),
      })
    expect([0, 75, 76, 297, 2000].map(parts)).toEqual([1, 1, 2, 4, 4])
  })

  it('each suite counts only its own tests', () => {
    const reached = tests('packages/engine/test', 98)
    expect(partsFor('frontend', { ...affected, reached })).toBe(1)
    expect(partsFor('packages/engine', { ...affected, reached })).toBe(3)
  })

  it('a full plan takes every part, and so does the engine for its fixture', () => {
    const full = { ...affected, full: 'the CI changed' }
    expect(partsFor('frontend', full)).toBe(4)
    expect(partsFor('packages/engine', full)).toBe(3)
    for (const file of [
      'tests/fixture/catalogo/filmes.csv',
      'config/weights.toml',
      'packages/engine/src/rebuild/schema/01_catalog.sql',
    ]) {
      const changed = { ...affected, changed: [file] }
      expect(partsFor('packages/engine', changed)).toBe(3)
      expect(partsFor('frontend', changed)).toBe(1)
    }
  })
})
