// Rules on what a page change draws (#3416), read from the sources: neither a
// story nor a node test has Android's views, where the frames went wrong.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = import.meta.dirname
const sources = globSync('{*,app/**/*,ui/*}.tsx', { cwd: root }).filter(
  (file) => !file.endsWith('.stories.tsx'),
)

/** The files that import one of `names` from `from`. */
const importers = (names: string, from: string) =>
  sources.filter((file) =>
    [
      ...readFileSync(`${root}/${file}`, 'utf8').matchAll(
        /import \{([^}]*)\} from '([^']+)'/g,
      ),
    ].some(
      ([, list = '', module]) =>
        module === from && new RegExp(`(^|[\\s,])(${names})\\b`).test(list),
    ),
  )

void test('no page is drawn by a native stack, which changes it some frames after the bar and the header', () => {
  assert.ok(importers('View', 'react-native').includes('route-page.tsx'))
  assert.deepEqual(importers('Stack', 'expo-router'), [])
})
