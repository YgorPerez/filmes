// @vitest-environment happy-dom
// A film opened at a place asks the Motor for the segment of that place, and
// for none before it (#6132). hls.js is the real one.
import { afterEach, expect, it, vi } from 'vite-plus/test'
import { listOf, readsList } from './motor-list.fixture'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const ONE_VOICE = [
  '#EXTM3U',
  '#EXT-X-STREAM-INF:BANDWIDTH=4000000,CODECS="avc1.640029,mp4a.40.2"',
  'playlist.m3u8',
].join('\n')
/** The segments asked for: 20 of 6 seconds. */
const segments = async (master: string, place: number) => {
  const { asked } = await readsList(master, { startsAt: () => place })
  return new Set(asked.filter((name) => name.endsWith('.ts')))
}

it.each([
  ['the start', 0, 'seg0.ts'],
  ['a saved place', 48.7, 'seg8.ts'],
  ['a place in the last segment', 119, 'seg19.ts'],
  // As before: the player goes to its end once it opens.
  ['a place past a shorter file', 900, 'seg0.ts'],
])('%s', async (_, place, segment) => {
  expect(await segments(ONE_VOICE, place)).toEqual(new Set([segment]))
})

it('the voice apart from the picture begins at the same place', async () => {
  const asked = await segments(listOf('ja*', 'pt'), 48.7)
  expect(asked).toContain('seg8.ts')
  expect(
    [...asked].filter((name) => !['seg8.ts', 'a0seg8.ts'].includes(name)),
  ).toEqual([])
})
