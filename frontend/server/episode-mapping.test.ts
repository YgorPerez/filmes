import { timeResolver } from './playback-stages'
import { chooseFile } from './debrid-client'
import { beforeEach, expect, test } from 'vite-plus/test'
import type { Addon, Media } from './addons/stremio'
import { discoverUntil, forgetAddonAnswers } from './sources'

const chosen = { film: 'tt7441658', season: 5, episode: 13, from: 0 }
const file = 'Black.Clover.S02E13.Final.Declaration.183.mkv'

function provider(...names: string[]) {
  const calls: string[] = []
  const addon: Addon = {
    name: 'offline',
    async streams({ season, episode }) {
      calls.push(String(season) + ':' + String(episode))
      if (season !== 2) return []
      return names.map((filename, index) => ({
        hash: 'a'.repeat(40),
        index,
        filename,
        audio: ['ja'],
        addons: ['offline'],
      }))
    },
  }
  return { calls, addon }
}

beforeEach(() => forgetAddonAnswers())

test('simultaneous lists keep mapping conflicts apart from empty replies', async () => {
  const ask = async (media: Media) => {
    const signal = new AbortController().signal
    const { addon } = provider('Black Clover S02E13 2018.mkv')
    const reply = await timeResolver({}, 'list', signal, async () =>
      Response.json(await discoverUntil(media, signal, [addon])),
    )
    const evidence = reply.headers.get('Finder-Discovery')
    return JSON.parse(evidence ?? 'null') as unknown
  }
  const [mapped, empty] = await Promise.all([
    ask(chosen),
    ask({ ...chosen, season: 1 }),
  ])
  expect(mapped).toMatchObject({ mapped: 1, conflicts: 1, listed: 0, empty: 1 })
  expect(empty).toEqual({
    empty: 1,
    listed: 0,
    listMs: expect.any(Number),
    resolveMs: expect.any(Number),
  })
})

test('An empty Finder listing finds Final Declaration at the provider and keeps the selected episode', async () => {
  const { calls, addon } = provider(file)
  const media: Media = { ...chosen }
  const { streams } = await discoverUntil(media, new AbortController().signal, [
    addon,
  ])
  expect(calls).toEqual(['5:13', '2:13'])
  expect(streams.map((s) => s.filename)).toEqual([file])
  expect(media).toEqual(chosen)
})

test('Only corroborated files survive before pack deduplication', async () => {
  const { addon } = provider(
    'Black Clover S02E13 2018.mkv',
    'Black Clover S02E13.mkv',
    'Black Clover S00E13 Final Declaration.mkv',
    'Black Clover S02E12 183.mkv',
    'Black Clover S02E13 Final Declaration 182.mkv',
    'Black Clover 183 OVA.mkv',
    'Other Series 183.mkv',
    'Black Clover - 183.mkv',
    file,
  )
  const { streams } = await discoverUntil(
    chosen,
    new AbortController().signal,
    [addon],
  )
  expect(streams.map((s) => s.index)).toEqual([7])
})

test('Leaving after the empty answer stops the alternate search', async () => {
  const controller = new AbortController()
  const { addon, calls } = provider(file)
  const streams = addon.streams
  addon.streams = (media, signal) => {
    controller.abort()
    return streams(media, signal)
  }
  await expect(
    discoverUntil(chosen, controller.signal, [addon]),
  ).rejects.toMatchObject({
    name: 'AbortError',
  })
  expect(calls).toEqual(['5:13'])
})

test('An alternate keeps its verified filename for captions and cannot open another pack entry by index', async () => {
  const { addon } = provider(file)
  const { streams } = await discoverUntil(
    chosen,
    new AbortController().signal,
    [addon],
  )
  const selected = streams[0]!
  const other = { path: '/Black Clover - 182.mkv' }
  const right = { path: '/' + file }
  expect(chooseFile([other, right], selected)).toBe(right)
  expect(() => chooseFile([other], selected)).toThrow(
    expect.objectContaining({ kind: 'file_not_found' }),
  )
  expect(selected.release).toBe(file)
})

test('The same cached listing cannot give episode 183 to the 2018 Finder episode', async () => {
  const old = 'Black Clover S02E13 2018.mkv'
  const { addon } = provider(file, old)
  const signal = new AbortController().signal
  await discoverUntil(chosen, signal, [addon])
  const { streams } = await discoverUntil({ ...chosen, season: 2 }, signal, [
    addon,
  ])
  expect(streams.map((s) => s.filename)).toEqual([old])
})

test('A conflicting IMDb id, release date or pack description rules out an otherwise matching file', async () => {
  const { addon } = provider(
    'Black Clover 183 tt9999999.mkv',
    'Black Clover 183 2018-02-12.mkv',
    file,
  )
  const streams = addon.streams
  addon.streams = async (media, signal) =>
    (await streams(media, signal)).map((s) => ({
      ...s,
      release: s.index === 2 ? 'Black Clover S02E12' : s.filename,
    }))
  const answer = await discoverUntil(chosen, new AbortController().signal, [
    addon,
  ])
  expect(answer.streams).toEqual([])
})

test('When supplied, the catalog episode id and exact air date must agree with the file', async () => {
  const media = {
    ...chosen,
    catalogEpisode: { episode: 'tt9876543', airDate: '2026-12-29' },
  }
  const { addon } = provider(
    'Black Clover E183v2 tt9999999 2026-12-29.mkv',
    'Black Clover 183.192kbps 2026-12-28.mkv',
    'Black Clover 183 tt9876543 2026-12-29.mkv',
  )
  const answer = await discoverUntil(media, new AbortController().signal, [
    addon,
  ])
  expect(answer.streams.map((s) => s.index)).toEqual([2])
})

test('Ordinary series, specials and unmapped episodes make just the requested lookup', async () => {
  const { calls, addon } = provider(file)
  for (const media of [
    { ...chosen, film: 'tt9050701' },
    { ...chosen, season: 0 },
    { ...chosen, episode: 12 },
  ]) {
    const answer = await discoverUntil(media, new AbortController().signal, [
      addon,
    ])
    expect(answer.streams).toEqual([])
  }
  expect(calls).toEqual(['5:13', '0:13', '5:12'])
})

test('The alternate listing accepts an episode title without an absolute number and deduplicates providers', async () => {
  const { addon } = provider('Black Clover S02E13 Final Declaration.mkv')
  const { streams } = await discoverUntil(
    chosen,
    new AbortController().signal,
    [addon, { ...addon, name: 'other' }],
  )
  expect(streams).toHaveLength(1)
})

test('Cancelling one play leaves the shared alternate lookup available to another', async () => {
  const play = new AbortController()
  const signal = new AbortController().signal
  const started = Promise.withResolvers<void>()
  const resume = Promise.withResolvers<void>()
  const { addon, calls } = provider(file)
  const streams = addon.streams
  addon.streams = async (media, until) => {
    if (media.season === 2) {
      started.resolve()
      await resume.promise
    }
    return streams(media, until)
  }
  const first = discoverUntil(
    chosen,
    signal,
    [addon],
    false,
    undefined,
    play.signal,
  )
  await started.promise
  const second = discoverUntil(chosen, signal, [addon])
  play.abort()
  try {
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
  } finally {
    resume.resolve()
  }
  expect((await second).streams).toHaveLength(1)
  expect(calls).toEqual(['5:13', '2:13'])
})

test('The former year alone cannot select an unrelated file for the original season', async () => {
  const { addon } = provider(
    'Other Series 2018.mkv',
    'Black Clover S02E12 2018.mkv',
  )
  const { streams } = await discoverUntil(
    { ...chosen, season: 2 },
    new AbortController().signal,
    [addon],
  )
  expect(streams).toEqual([])
})

test('The original season rejects the alternate title or number even with the former year', async () => {
  const { addon } = provider(
    'Black Clover S02E13 2018 Final Declaration.mkv',
    'Black Clover S02E13 2018 183.mkv',
    'Other Series S02E13 2018.mkv',
    'Black Clover S02E13.mkv',
  )
  const { streams } = await discoverUntil(
    { ...chosen, season: 2 },
    new AbortController().signal,
    [addon],
  )
  expect(streams).toEqual([])
})

test('Every ID, date and episode code must agree even after a valid match', async () => {
  const media = {
    ...chosen,
    catalogEpisode: { episode: 'tt9876543', airDate: '2026-12-29' },
  }
  const valid = 'Black Clover 183 tt7441658 tt9876543 2026-12-29 S02E13 720 265'
  const { addon } = provider(
    valid + ' tt9999999.mkv',
    valid + ' 2026-12-28.mkv',
    valid + ' S02E14.mkv',
    valid + '.mkv',
  )
  const { streams } = await discoverUntil(media, new AbortController().signal, [
    addon,
  ])
  expect(streams.map((s) => s.filename)).toEqual([valid + '.mkv'])
})

test.each([
  ['S02E13 [183_MB]', false],
  ['Final Declaration 182.10bit', false],
  ['183.10bit', true],
  ['183_E182', false],
] as const)('Alternate episode evidence in %s', async (suffix, accepted) => {
  const filename = 'Black Clover ' + suffix + '.mkv'
  const { addon } = provider(filename)
  const { streams } = await discoverUntil(
    chosen,
    new AbortController().signal,
    [addon],
  )
  expect(streams.map((s) => s.filename)).toEqual(accepted ? [filename] : [])
})

test('Technical numbers neither contradict nor establish the absolute episode', async () => {
  const playable = 'Black Clover - 183v2 [10bit HEVC 192 kbps 5.1 384 MB].mkv'
  const { addon } = provider(
    'Black Clover S02E13 183 MB.mkv',
    'Black Clover 183 E182.mkv',
    'Black Clover 183 sample.mkv',
    'Black Clover 183 2x12.mkv',
    playable,
  )
  const { streams } = await discoverUntil(
    chosen,
    new AbortController().signal,
    [addon],
  )
  expect(streams.map((s) => s.filename)).toEqual([playable])
})

test('conflicting primary files cannot mask a verified alternate', async () => {
  const { addon, calls } = provider(file)
  const alternate = addon.streams
  addon.streams = async (media, signal) => {
    const mapped = await alternate(media, signal)
    if (media.season === 2) return mapped
    return [
      'Black Clover S02E13 2018',
      'Black Clover S05E13 sample',
      'Black Clover 182',
      'Black Clover S05E13 2026-12-28',
    ].map((filename) => ({
      hash: 'c'.repeat(40),
      filename,
      audio: ['ja'],
      addons: ['offline'],
    }))
  }
  const media = {
    ...chosen,
    catalogEpisode: { episode: 'tt9876543', airDate: '2026-12-29' },
  }
  const { streams } = await discoverUntil(media, new AbortController().signal, [
    addon,
  ])
  expect(calls).toEqual(['5:13', '2:13'])
  expect(streams.map((s) => s.filename)).toEqual([file])
})

for (const separator of [' ', '_', '.', '-']) {
  for (const version of ['', 'v2', 'V12']) {
    test.each([
      ['S02E12', false],
      ['S02E13', true],
      ['2x12', false],
      ['2x13', true],
      ['E12', false],
      ['E13', true],
      ['E182', false],
      ['E183', true],
      ['Ep182', false],
      ['Episode 183', true],
      ['E720', false],
    ] as const)(
      '183' + separator + '%s' + version + ' must agree on episode identity',
      async (code, accepted) => {
        const filename =
          'Black Clover 183' + separator + code + version + '.mkv'
        const { addon } = provider(filename)
        const { streams } = await discoverUntil(
          chosen,
          new AbortController().signal,
          [addon],
        )
        expect(streams.map((s) => s.filename)).toEqual(
          accepted ? [filename] : [],
        )
      },
    )
  }
}

for (const separator of ['.', '_', ' ']) {
  test.each(['10bit', '192kbps', '320 kb/s', '48kHz', '23.976fps', '600nits'])(
    'An episode before ' +
      separator +
      '%s remains independent of the measurement',
    async (unit) => {
      const tail = separator + unit + '.mkv'
      const right = 'Black Clover 183' + tail
      const { addon } = provider(
        'Black Clover Final Declaration 182' + tail,
        right,
      )
      const { streams } = await discoverUntil(
        chosen,
        new AbortController().signal,
        [addon],
      )
      expect(streams.map((s) => s.filename)).toEqual([right])
    },
  )
}

test.each(['183.25 MB', '1.183GiB', '183,5_GB', '183_MB', '183kbps'])(
  'A measurement of %s cannot establish identity',
  async (size) => {
    const { addon } = provider('Black Clover S02E13 ' + size + '.mkv')
    const { streams } = await discoverUntil(
      chosen,
      new AbortController().signal,
      [addon],
    )
    expect(streams).toEqual([])
  },
)
