// What a TV that saw a direct file open slowly is answered next (#4960): by the
// public playback API, and by a Cast receiver and a TV browser in front of it.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { useFixture } from '../../../packages/engine/test/fixture.ts'
import {
  browser,
  casa,
  chromecast,
  failed,
  idOf,
  order,
  plays,
  prompt,
  services,
  slow,
  THREE,
  TV,
  type Acts,
  type Files,
} from '../../test/direct-resume'
import { closeFileTracks, recordTracks } from '../../server/file-tracks'
import { forgetKeptLists } from '../../server/kept-list'
import { forgetAddonAnswers } from '../../server/sources'

beforeEach(() => {
  forgetKeptLists()
  forgetAddonAnswers()
  vi.spyOn(console, 'warn').mockReturnValue(undefined)
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  closeFileTracks()
})

test('an equivalent copy anywhere in the list goes before the slow one, and nothing else moves', async () => {
  const post = await casa(useFixture())
  services({
    a: { seeds: 90 },
    b: { seeds: 80, name: 'Film.2021.1080p.H264.AAC.Dual.German.mp4' },
    c: { seeds: 70, name: 'Film.2021.Extended.1080p.H264.AAC.German.mp4' },
    d: {},
  })
  // Dual audio needs conversion on Cast, so b follows all direct copies.
  expect(await order(post)).toBe('acdb')
  expect(await order(post, slow('a'))).toBe('dacb')
})

const named = (name: string): Files => ({ a: { seeds: 90 }, b: { name } })

test('a TV keeps the slow file ahead of any copy that is not surely the same to watch', async () => {
  const post = await casa(useFixture())
  const cases: Record<string, Files> = {
    'not ready': { a: { seeds: 90 }, b: { unready: true } },
    'no file named': { a: { seeds: 90 }, b: { unplaced: true } },
    'lower quality': named('Film.2021.720p.H264.AAC.German.mp4'),
    'another codec': named('Film.2021.1080p.HEVC.AAC.German.mp4'),
    'no codec named': named('Film.2021.1080p.AAC.German.mp4'),
    HDR: named('Film.2021.1080p.HDR.H264.AAC.German.mp4'),
    '10 bits': named('Film.2021.1080p.10bit.H264.AAC.German.mp4'),
    'another sound': named('Film.2021.1080p.H264.AC3.German.mp4'),
    'no sound named': named('Film.2021.1080p.H264.German.mp4'),
    'more channels': named('Film.2021.1080p.H264.AAC5.1.German.mp4'),
    'another container': named('Film.2021.1080p.H264.AAC.German.mkv'),
    'another language': named('Film.2021.1080p.H264.AAC.French.mp4'),
    'no language named': named('Film.2021.1080p.H264.AAC.mp4'),
    'two languages': named('Film.2021.1080p.H264.AAC.German.English.mp4'),
    'a language nobody reads': named(
      'Film.2021.1080p.H264.AAC.German.French.mp4',
    ),
    'dual audio': named('Film.2021.1080p.H264.AAC.Dual.German.mp4'),
    'another cut': named("Film.2021.Director's.Cut.1080p.H264.AAC.German.mp4"),
    ...Object.fromEntries(
      [
        'Ultimate.Edition',
        'Ultimate.Cut',
        'Redux',
        'Alternate.Ending',
        'Final-Cut',
        'Director.s.Cut',
        'Part.1',
        '_Extended_',
        '_HC_',
      ].map((cut) => [
        cut,
        named(`Film.2021.${cut}.1080p.H264.AAC.German.mp4`),
      ]),
    ),
    'one cut of two': {
      a: { seeds: 90, name: 'Film.2021.Extended.1080p.H264.AAC.German.mp4' },
      b: { name: 'Film.2021.Ultimate.Extended.1080p.H264.AAC.German.mp4' },
    },
    ...Object.fromEntries(
      'Hin Tam Tel Fre Fra Pol Chi Cze Swe Malayalam Kannada Bengali _French_'
        .split(' ')
        .map((said) => [
          said,
          named(`Film.2021.1080p.H264.AAC.German.${said}.mp4`),
        ]),
    ),
    'much smaller': { a: { seeds: 90, size: 12 }, b: { size: 9.5 } },
    'much larger': { a: { seeds: 90, size: 9.5 }, b: { size: 12 } },
    'no size said': { a: { seeds: 90, size: 12 }, b: {} },
    'another source': {
      a: { seeds: 90, name: 'Film.2021.1080p.BluRay.H264.AAC.German.mp4' },
      b: { name: 'Film.2021.1080p.WEBRip.H264.AAC.German.mp4' },
    },
    'no source named': named('Film.2021.1080p.BluRay.H264.AAC.German.mp4'),
    'burned-in subtitles': named('Film.2021.1080p.HC.H264.AAC.German.mp4'),
    'filmed in a cinema': {
      a: { seeds: 90, name: 'Film.2021.CAM.1080p.H264.AAC.German.mp4' },
      b: { name: 'Film.2021.CAM.1080p.H264.AAC.German.mp4' },
    },
  }
  for (const [why, files] of Object.entries(cases)) {
    services(files)
    for (const capabilities of [undefined, TV]) {
      const more = capabilities && { capabilities }
      expect({
        why,
        before: await order(post, undefined, more),
        after: await order(post, slow('a'), more),
      }).toEqual({ why, before: 'ab', after: 'ab' })
    }
  }
})

test('the same cut, source and language written another way, at nearly the same size, is the same to watch', async () => {
  const post = await casa(useFixture())
  const alike: Files[] = [
    { a: { seeds: 90, size: 10 }, b: { size: 8.1 } },
    {
      a: {
        seeds: 90,
        name: "Film.2021.Director's.Cut.1080p.Blu-Ray.H264.AAC.German.mp4",
      },
      b: { name: 'Film_2021_Director.s_Cut_1080p_BluRay_ H264 AAC German.mp4' },
    },
  ]
  for (const files of alike) {
    services(files)
    expect(await order(post)).toBe('ab')
    expect(await order(post, slow('a'))).toBe('ba')
  }
  // Close sizes do not chain: 'c' is near 'b', and not near 'a'.
  services({
    a: { seeds: 90, size: 10 },
    b: { seeds: 80, size: 8.5 },
    c: { size: 7.5 },
  })
  expect(await order(post, slow('a', 'b'))).toBe('abc')
  expect(await order(post, prompt('c'))).toBe('abc')
})

test('several slow copies stay in their order behind the one not seen yet', async () => {
  const post = await casa(useFixture())
  services({
    a: { seeds: 90 },
    b: { seeds: 80, name: 'Film.2021.Extended.1080p.H264.AAC.German.mp4' },
    c: { seeds: 70 },
    d: { seeds: 60 },
    e: { seeds: 50 },
  })
  expect(await order(post, slow('a', 'c'))).toBe('deabc')
  expect(await order(post, slow('a', 'c', 'd', 'e'))).toBe('abcde')
  // What was slow further down changes nothing before it.
  expect(await order(post, slow('d'))).toBe('abced')
})

test('a copy that opened promptly here goes first, then the ones not seen, then the slow ones (#4961)', async () => {
  const post = await casa(useFixture())
  services({
    a: { seeds: 90 },
    b: { seeds: 80, name: 'Film.2021.Extended.1080p.H264.AAC.German.mp4' },
    c: { seeds: 70 },
    d: { seeds: 60 },
    e: { seeds: 50 },
  })
  expect(await order(post, prompt('d'))).toBe('dabce')
  expect(await order(post, { ...slow('a'), ...prompt('d') })).toBe('dceab')
  // Equal ones keep the order of the list.
  expect(await order(post, { ...slow('a'), ...prompt('e', 'd') })).toBe('decab')
  expect(await order(post, prompt('a', 'c', 'd', 'e'))).toBe('abcde')
  // One that did not open goes behind the slow ones, wherever it was.
  expect(await order(post, { ...slow('a'), ...failed('c', 'd') })).toBe('eabcd')
  expect(await order(post, { ...slow('c'), ...failed('a') })).toBe('decab')
  // One that is not the same to watch gains nothing, and neither does a flag
  // that is not one, or a file said to be both.
  expect(await order(post, prompt('b'))).toBe('abcde')
  expect(await order(post, { [idOf('d')]: { promptDirect: 1 } })).toBe('abcde')
  const both = { [idOf('d')]: { promptDirect: true, slowDirect: true } }
  expect(await order(post, both)).toBe('abcde')
  // A pick by hand gets the file it names, under the numbers of the same list.
  const manual = { manual: true, from: 4, expectedFile: idOf('b') }
  const seen = { ...slow('a'), ...prompt('d') }
  expect(await order(post, seen, manual)).toBe('dceab')
})

test('only the automatic play of a TV browser heeds how a file opened', async () => {
  const post = await casa(useFixture())
  services({ a: { seeds: 90 }, b: {} })
  const context = (device: string) => ({
    context: { device, network: 'unknown' },
  })
  const promptly = prompt('b')
  expect(await order(post, slow('a'), { capabilities: TV })).toBe('ba')
  expect(await order(post, promptly, { capabilities: TV })).toBe('ba')
  for (const other of [
    { browser: undefined, capabilities: { video: ['H.264'] } },
    { capabilities: TV, ...context('phone') },
    { capabilities: TV, ...context('computer') },
    { capabilities: TV, pickedQuality: true },
  ]) {
    expect(await order(post, slow('a'), other)).toBe('ab')
    expect(await order(post, promptly, other)).toBe('ab')
  }
})

test('what the tracks prove counts, and only against a copy that was read too', async () => {
  const post = await casa(useFixture())
  services({ a: { seeds: 90 }, b: { seeds: 80 }, c: {} })
  const german = (channels: number, width = 1920) => ({
    source: 'provider' as const,
    video: { codec: 'h264', width, height: 800 },
    audio: [
      { language: 'de', codec: 'aac', channels, role: null, default: null },
    ],
  })
  recordTracks(idOf('a'), german(2))
  expect(await order(post, slow('a'))).toBe('abc')
  recordTracks(idOf('b'), german(6))
  recordTracks(idOf('c'), german(2, 1280))
  // Cast cannot open the six-channel copy directly.
  expect(await order(post, slow('a'))).toBe('acb')
  recordTracks(idOf('c'), german(2, 1916))
  expect(await order(post, slow('a'))).toBe('cab')
})

test('tracks that state no language prove nothing, and the slow file still gives way (#4959)', async () => {
  const post = await casa(useFixture())
  services({ a: { seeds: 90 }, b: { seeds: 80 }, c: {} })
  const unsaid = (channels: number) => ({
    source: 'provider' as const,
    video: { codec: 'h264', width: 1920, height: 800 },
    audio: [
      { language: null, codec: 'aac', channels, role: null, default: null },
    ],
  })
  recordTracks(idOf('a'), unsaid(2))
  expect(await order(post, slow('a'))).toBe('bca')
  // Two files that were read are compared by what was read.
  recordTracks(idOf('b'), unsaid(6))
  expect(await order(post, slow('a'))).toBe('cab')
  recordTracks(idOf('b'), unsaid(2))
  expect(await order(post, slow('a'))).toBe('bca')
})

test('a copy that failed to open is not tried ahead of the slow file again (#4959)', async () => {
  const post = await casa(useFixture())
  for (const televise of [chromecast, browser]) {
    const given = services(THREE)
    const tv = await televise(post, { fails: ['c'] })
    tv.send()
    await plays(tv, 'a', 1)
    tv.send()
    await plays(tv, 'a', 3)
    tv.send()
    await plays(tv, 'a', 4)
    expect(given.join('')).toBe('acaa')
    expect(tv.asked.at(-1)!.observed).toEqual({ ...slow('a'), ...failed('c') })
  }
})

test('Cast opens the later copy where the film stopped, and its numbers hold through a failure and a pick', async () => {
  const post = await casa(useFixture())
  const given = services(THREE)
  const acts: Acts = {}
  const tv = await chromecast(post, acts)
  tv.send()
  await plays(tv, 'a', 1)
  tv.send()
  await plays(tv, 'c', 2)
  expect(tv.asked.map(({ observed }) => observed)).toEqual([
    undefined,
    slow('a'),
  ])
  // The slow file is the next one, under the number the list gave it.
  acts.fails = ['c']
  tv.send()
  await plays(tv, 'a', 4)
  expect(tv.source()).toBe(2)
  acts.fails = []
  tv.pick(1)
  await plays(tv, 'c', 5)
  // Every request of a play says the same, though 'c' failed meanwhile.
  const seen = { ...slow('a'), ...prompt('c') }
  expect(tv.asked.slice(2).map((body) => body.observed)).toEqual([
    seen,
    seen,
    seen,
  ])
  // One link for each file opened: none was asked for ahead.
  expect(given.join('')).toBe('accac')
})

test('a TV browser opens the later copy where the film stopped', async () => {
  const post = await casa(useFixture())
  const given = services(THREE)
  const tv = browser(post)
  tv.send()
  await plays(tv, 'a', 1)
  tv.send()
  await plays(tv, 'c', 2)
  expect(tv.asked.map(({ observed }) => observed)).toEqual([
    undefined,
    slow('a'),
  ])
  expect(given.join('')).toBe('ac')
})

test('a TV browser goes back to the copy that opened promptly, ahead of one not seen (#4961)', async () => {
  const post = await casa(useFixture())
  const given = services({ a: { seeds: 90 }, b: { seeds: 80 }, c: {} })
  const acts: Acts = { fails: ['a', 'b'] }
  const tv = browser(post, acts)
  tv.send()
  await plays(tv, 'c', 3)
  acts.fails = []
  tv.send()
  await plays(tv, 'c', 4)
  expect(tv.asked.at(-1)!.observed).toEqual({
    ...prompt('c'),
    ...failed('a', 'b'),
  })
  // One link for each file opened: none was asked for ahead.
  expect(given.join('')).toBe('abcc')
})
