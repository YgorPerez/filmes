// Rules on what a page change draws (#3416), read from the sources: neither a
// story nor a node test has Android's views, where the frames went wrong.
import assert from 'node:assert/strict'
import { globSync, readFileSync } from 'node:fs'
import { test } from 'node:test'
import { pictureArrival } from './picture-arrival.ts'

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

void test('no page is drawn by a native stack, which changes it some frames after the bar', () => {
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
  assert.match(
    readFileSync(`${root}/ui/avatar.tsx`, 'utf8'),
    /ImagePrimitive\s+fadeDuration=\{0\}/,
  )
  // Only a remote one, on a page the TV dissolves into (#3958).
  assert.match(
    readFileSync(`${root}/image.tsx`, 'utf8'),
    /<NativeImage fadeDuration=\{remote \? arrival : 0\}/,
  )
})

void test("a picture comes after the words only while the TV's page dissolves in (#3958)", () => {
  assert.equal(pictureArrival(false).duration(), 0)
  const page = pictureArrival(true)
  assert.ok(page.duration() > 0)
  page.done()
  assert.equal(page.duration(), 0)
})

void test('nothing calls Vibration, which throws in react-native-tvos and has no permission here', () => {
  assert.deepEqual(importers('Vibration', 'react-native'), [])
})
