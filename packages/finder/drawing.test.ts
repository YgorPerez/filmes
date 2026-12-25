// Rules on what a page change draws (#3416), read from the sources: neither a
// story nor a node test has Android's views, where the frames went wrong.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const root = import.meta.dirname
const sources = globSync('{*,app/**/*,ui/*}.tsx', { cwd: root }).filter(
  (file) => !/^story-|\.stories\.tsx$/.test(file),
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

void test('no picture fades in, the ones of the APK and on disk least of all', () => {
  assert.deepEqual(
    importers('Image|ImageBackground', 'react-native').filter(
      (file) => file !== 'image.tsx',
    ),
    [],
  )
  for (const file of ['image.tsx', 'ui/avatar.tsx'])
    assert.match(
      readFileSync(`${root}/${file}`, 'utf8'),
      /ImagePrimitive\s+fadeDuration=\{0\}|<NativeImage fadeDuration=\{0\}/,
    )
})

void test("the shelves' posters on the TV alone are expo-image's, as big and as still as the others (#3480)", () => {
  assert.deepEqual(importers('Image', 'expo-image'), ['tv-poster.native.tsx'])
  const poster = readFileSync(`${root}/tv-poster.native.tsx`, 'utf8')
  // React Native decodes a poster at the size it comes in, not the card's.
  assert.match(poster, /allowDownscaling=\{false\}/)
  // The one before goes at once, never another title's under this one's name.
  assert.match(poster, /recyclingKey=\{uri\}/)
  assert.doesNotMatch(poster, /transition|placeholder/)
})
