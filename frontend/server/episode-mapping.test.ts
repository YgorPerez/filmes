import { episodeCode, mappedPath, matchedFiles } from './episode-mapping'
import { torrentSources } from './real-debrid'
import { lookedFile } from './debrid-files'
import { playbackFile, tracksFile } from './playback-file'
import { timeResolver } from './playback-stages'
import { chooseFile } from './debrid-client'
import { beforeEach, expect, test } from 'vite-plus/test'
import { MOST_STREAMS, type Addon, type Media } from './addons/stremio'
import { discoverUntil, forgetAddonAnswers } from './sources'

const chosen = { film: 'tt7441658', season: 5, episode: 13, from: 0 }
const file = 'Black.Clover.S02E13.Final.Declaration.183.mkv'

function provider(...names: string[]) {
  return listingFor(2, names)
}

function listingFor(listedSeason: number, names: string[]) {
  const calls: string[] = []
  const addon: Addon = {
    name: 'offline',
    async streams({ season, episode }) {
      calls.push(String(season) + ':' + String(episode))
      if (season !== listedSeason) return []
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
  expect(mapped).toMatchObject({
    providers: [
      { slot: 1, variant: 'canonical', state: 'empty', listed: 0 },
      {
        slot: 1,
        variant: 'mapped',
        state: 'answered',
        listed: 1,
        matched: 0,
        admitted: 0,
      },
    ],
  })
  expect(empty).toEqual({
    providers: [
      {
        slot: 1,
        state: 'empty',
        variant: 'canonical',
        raw: 0,
        omittedRows: 0,
        unique: 0,
        merged: 0,
        cached: false,
        listed: 0,
        matched: 0,
        admitted: 0,
        limit: 'unknown',
      },
    ],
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
  expect(streams.map((s) => s.index)).toEqual([7, 8])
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

test.each([2, 5])('Season %i needs one verified S02E13', async (season) => {
  const original = { path: 'Black Clover S02E13 2018.mkv' }
  const alternate = { path: 'Black Clover S02E13 Final Declaration E183.mkv' }
  const { addon } = provider(original.path, alternate.path)
  const media = { ...chosen, season }
  const { streams } = await discoverUntil(media, signal, [addon])
  const wanted = season === 2 ? original : alternate
  const other = season === 2 ? alternate : original
  expect(streams.map((s) => s.filename)).toEqual([wanted.path])
  const selected = streams[0]!
  expect(chooseFile([wanted], selected)).toBe(wanted)
  expect(chooseFile([alternate, original], selected)).toBe(wanted)
  expect(() => chooseFile([other], selected)).toThrow(
    expect.objectContaining({ kind: 'file_not_found' }),
  )
  const copy = { path: '/copy/' + wanted.path }
  expect(() => chooseFile([wanted, copy], selected)).toThrow(
    expect.objectContaining({ kind: 'file_not_found' }),
  )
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
  ['183.192kbps', true],
  ['E13 183.192kbps', false],
  ['Ep.13 183.192kbps', false],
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

test.each([undefined, 0])(
  'a replacement pack cannot rely on index %s or equal running time',
  (index) => {
    const source = { hash: 'a'.repeat(40), index, filename: 'Show.S01E05.mkv' }
    const neighbor = { path: '/Show.S01E04.mkv', duration: 1800 }
    const right = { path: '/Show.S01E05.1080p.mkv', duration: 1800 }
    const uncertain = { ...right, path: '/Show.S01E05.S01E04.mkv' }
    expect(chooseFile([neighbor, right], source)).toBe(right)
    expect(() => chooseFile([neighbor, uncertain], source)).toThrow(
      expect.objectContaining({ kind: 'file_not_found' }),
    )
  },
)

const episode = { film: 'tt9050701', season: 1, episode: 3, from: 0 }
const signal = new AbortController().signal
const right = { path: 'Show.S01E03.mkv' }
const neighbor = { path: 'Show.S01E04.mkv' }
const sample = { path: 'Show.S01E03.sample.mkv' }

test('A renamed pack without an explicit episode rejects conflicting codes', () => {
  const source = { hash: 'c'.repeat(40), filename: 'Show.1x03.mkv', index: 0 }
  const wrong = { path: 'S01E04\\Show.1x03.mkv' }
  expect(chooseFile([wrong, right], source)).toBe(right)
  expect(() => chooseFile([wrong], source)).toThrow(
    expect.objectContaining({ kind: 'file_not_found' }),
  )
  expect(() =>
    chooseFile([right], { ...source, filename: 'Show.S01E03.1x04.mkv' }),
  ).toThrow(expect.objectContaining({ kind: 'file_not_found' }))
})

test('An uncertain basename cannot override episode evidence in a pack', async () => {
  const { streams } = await discoverUntil(episode, signal, [
    pack('generic', 'video.mkv'),
  ])
  for (const path of [
    'S01E04/video.mkv',
    'video.mkv',
    '1x04/Show.S01E03.mkv',
  ]) {
    expect(chooseFile([{ path }, right], streams[0]!)).toBe(right)
    expect(() => chooseFile([{ path }], streams[0]!)).toThrow(
      expect.objectContaining({ kind: 'file_not_found' }),
    )
  }
  const nested = { path: '1x03/video.mkv' }
  expect(chooseFile([nested, neighbor], streams[0]!)).toBe(nested)
})

function pack(
  name: string,
  filename?: string,
  index?: number,
  release?: string,
): Addon {
  return {
    name,
    async streams() {
      return [
        {
          hash: 'b'.repeat(40),
          release,
          filename,
          index,
          audio: ['en'],
          addons: [name],
        },
      ]
    },
  }
}

test('Pack resolution ignores neighboring episodes and extras in either provider order', async () => {
  const addons = [
    pack('neighbor', neighbor.path, 0),
    pack('sample', sample.path, 1),
    pack('wanted', right.path, 0),
    pack('missing', right.path),
    pack('unnamed'),
  ]
  for (const order of [addons, addons.toReversed()]) {
    const { streams } = await discoverUntil(episode, signal, order)
    expect(streams.flatMap((s) => s.addons).toSorted()).toEqual([
      'missing',
      'unnamed',
      'wanted',
    ])
    expect(new Set(streams.map(playbackFile)).size).toBe(3)
    for (const stream of streams) {
      expect(chooseFile([neighbor, sample, right], stream)).toBe(right)
      expect(() => chooseFile([neighbor, sample], stream)).toThrow(
        expect.objectContaining({ kind: 'file_not_found' }),
      )
    }
  }
})

test('Peers never guess a missing or disputed index, even if the neighbor was filtered', async () => {
  const from = [
    pack('wanted', right.path, 0),
    pack('neighbor', neighbor.path, 0),
    pack('missing', right.path),
    pack('verified', 'Other.S01E03.mkv', 2),
  ]
  const options = { language: 'en', torrents: true }
  const answer = await torrentSources(episode, options, from)
  expect(answer.choices?.map((s) => s.index)).toEqual([2])
})

test('Peers reject conflicting release-only claims before filtering', async () => {
  const from = [
    pack('wanted', undefined, 0, 'Show.S01E03'),
    pack('neighbor', undefined, 0, 'Show.S01E04'),
    pack('verified', right.path, 2),
  ]
  const options = { language: 'en', torrents: true }
  const answer = await torrentSources(episode, options, from)
  expect(answer.choices?.map((s) => s.index)).toEqual([2])
})

test('A warm list preserves the numbers of two files for one episode in the same torrent', async () => {
  const from = [pack('a', right.path, 0), pack('b', 'Other.S01E03.mkv', 1)]
  const options = {
    language: 'en',
    play: 'pack',
    torrents: true,
    capabilities: { tenBits: [] },
  }
  const first = await torrentSources(episode, options, from)
  const next = await torrentSources(episode, options, from.toReversed(), true)
  const numbers = (answer: typeof first) =>
    answer.choices?.map((s) => [s.index, s.next]).toSorted()
  expect(numbers(first)).toEqual([
    [0, 1],
    [1, 2],
  ])
  expect(numbers(next)).toEqual(numbers(first))
})

test('Disputed pack entries cannot borrow a lookup or tracks from the claimed position', async () => {
  const from = [
    pack('a', right.path, 0),
    pack('b', 'Other.S01E03.mkv', 0),
    pack('c', right.path, 1),
  ]
  const { streams } = await discoverUntil(episode, signal, from)
  expect(new Set(streams.map(lookedFile)).size).toBe(3)
  expect(new Set(streams.map(tracksFile)).size).toBe(3)
  for (const stream of streams)
    expect(tracksFile(stream)).not.toBe(
      tracksFile({ hash: stream.hash, index: stream.index }),
    )
})

test('Extras as a series title survives filtering alongside bonus files', async () => {
  const title = 'Extras.S01E03.mkv'
  const { streams } = await discoverUntil(episode, signal, [
    pack('show', title),
    pack('bonus', 'Extras/' + title),
    pack('sample', 'Extras.S01E03.sample.mkv'),
  ])
  expect(streams.map((s) => s.filename)).toEqual([title])
  expect(chooseFile([{ path: title }], streams[0]!)).toEqual({ path: title })
})

test('One pack consumes one slot per distinct file after rejecting neighbors and extras', async () => {
  const addon: Addon = {
    name: 'capped',
    async streams() {
      return [
        'Show.1x04.mkv',
        'Extras/Show.S01E03.mkv',
        ...Array.from(
          { length: MOST_STREAMS + 1 },
          (_, i) => 'Show.S01E03.cut' + i + '.mkv',
        ),
      ].map((filename, index) => ({
        hash: 'd'.repeat(40),
        filename,
        index,
        addons: ['capped'],
        audio: ['en'],
      }))
    },
  }
  const response = await timeResolver({}, 'list', signal, async () => {
    const { streams } = await discoverUntil(episode, signal, [addon])
    expect(streams).toHaveLength(MOST_STREAMS)
    expect(streams[0]?.index).toBe(2)
    expect(streams.at(-1)?.index).toBe(MOST_STREAMS + 1)
    return Response.json({})
  })
  const evidence = response.headers.get('Finder-Discovery')
  expect(JSON.parse(evidence ?? 'null')).toMatchObject({
    providers: [
      {
        listed: MOST_STREAMS + 3,
        matched: MOST_STREAMS + 1,
        admitted: MOST_STREAMS,
        limit: 'truncated',
      },
    ],
  })
})

test('A primary-only alternate opens the verified file with reversed pack positions', async () => {
  const first = 'Black Clover S02E13 E183v2 H.265 192 kbps.mkv'
  const wrong = 'Black Clover S02E13 Final Declaration E182.mkv'
  const second = 'Black Clover S02E13 Final Declaration x264.mkv'
  const { addon } = listingFor(5, [
    first,
    wrong,
    second,
    'Black Clover S02E13 2018.mkv',
  ])
  const { streams } = await discoverUntil(
    chosen,
    new AbortController().signal,
    [addon],
  )
  expect(streams.map((s) => s.filename)).toEqual([first, second])
  const videos = [wrong, second, first].map((name) => ({
    path: '/' + name,
    duration: 1440,
    bytes: name === wrong ? 900 : 500,
  }))
  expect(chooseFile(videos, streams[0]!)).toBe(videos[2])
  expect(chooseFile(videos, streams[1]!)).toBe(videos[1])
  expect(() => chooseFile(videos.slice(0, 2), streams[0]!)).toThrow(
    expect.objectContaining({ kind: 'file_not_found' }),
  )
  const duplicate = { ...videos[2]!, path: '/copy/' + first }
  expect(() => chooseFile([...videos, duplicate], streams[0]!)).toThrow(
    expect.objectContaining({ kind: 'file_not_found' }),
  )
})

test('Missing or disputed positions need a unique verified name even beside a larger video', async () => {
  const wrong = 'Black Clover S02E13 Final Declaration E182.mkv'
  const { streams } = await discoverUntil(chosen, signal, [
    pack('missing', file),
    pack('conflict', file, 0),
    pack('neighbor', wrong, 0),
  ])
  expect(streams).toHaveLength(2)
  const larger = { path: '/' + wrong, bytes: 900, duration: 1440 }
  const wanted = { path: '/' + file, bytes: 500, duration: 1440 }
  for (const stream of streams) {
    expect(stream.uncertainFile).toBeDefined()
    expect(chooseFile([larger, wanted], stream)).toBe(wanted)
    expect(() => chooseFile([larger], stream)).toThrow(
      expect.objectContaining({ kind: 'file_not_found' }),
    )
  }
})

test('Technical fields cannot corroborate or hide an episode number', async () => {
  const valid = 'Black Clover S02E13 183.10bit 1920x1080 H.264.mkv'
  const { addon } = provider(
    'Black Clover S02E13 183.25 MB.mkv',
    'Black Clover S02E13 183 kbps.mkv',
    'Black Clover S02E13 183,5GiB/s.mkv',
    'Black Clover S02E13 183.5 Mbit/s.mkv',
    'Black Clover S02E13 183,5 Gbps.mkv',
    'Black Clover S02E13 Final Declaration 182.10bit.mkv',
    'Black Clover S02E13 183_E182v2.mkv',
    'Black Clover S02E13 E183 2018.mkv',
    valid,
  )
  const { streams } = await discoverUntil(chosen, signal, [addon])
  expect(streams.map((s) => s.filename)).toEqual([valid])
})

const quantities = [' ', '.', '_', '-', '[', ''].flatMap((separator) =>
  ['', '.5', ',5'].flatMap((fraction) =>
    ['Mbps', 'Gbps', 'kbps', 'MiB', 'MB'].map(
      (unit) => fraction + separator + unit + (separator === '[' ? ']' : ''),
    ),
  ),
)

test.each(quantities)(
  'Technical suffix %s cannot identify either S02E13',
  async (suffix) => {
    const prefix = 'Black.Clover.S02E13.'
    const ambiguous = prefix + '183' + suffix + '.mkv'
    const year = prefix + '2018' + suffix + '.mkv'
    const neighbor = prefix + 'E182.mkv'
    const absolute = prefix + 'E183.2018' + suffix + '.mkv'
    const title = prefix + 'Final.Declaration.182' + suffix + '.mkv'
    const bare = 'Black.Clover.-.183.mkv'
    const former = prefix + '2018 183' + suffix + '.mkv'
    const paths = [ambiguous, year, neighbor, former, title, absolute, bare]
    const videos = paths.map((path) => ({ path }))
    for (const index of [undefined, 0]) {
      forgetAddonAnswers()
      const candidates =
        index === undefined ? [ambiguous] : [ambiguous, neighbor]
      const rejected = await discoverUntil(
        chosen,
        signal,
        candidates.map((name, i) => pack('candidate' + i, name, index)),
      )
      expect(rejected.streams).toEqual([])
      const addons = paths.map((name, i) => pack('source' + i, name, index))
      for (const season of [5, 2]) {
        const { streams } = await discoverUntil(
          { ...chosen, season },
          signal,
          addons,
        )
        // Only a dotted fraction can also be a separate filename field.
        const dotted = suffix.startsWith('.5')
        const mapped = dotted ? [bare] : [title, absolute, bare]
        const original = dotted ? [] : [former]
        const expected = season === 5 ? mapped : original
        expect(streams.map((s) => s.filename)).toEqual(expected)
        for (const stream of streams) {
          expect(stream.uncertainFile).toBeDefined()
          expect(chooseFile(videos, stream).path).toBe(stream.filename)
          expect(() => chooseFile(videos.slice(0, 3), stream)).toThrow(
            expect.objectContaining({ kind: 'file_not_found' }),
          )
        }
      }
    }
  },
)

test.each(['.5.Mbit', '.5.fps', ',5 Kbits', '.25.kHz', '.5.Gbit/s'])(
  'A decimal measurement 183%s cannot identify the alternate episode',
  async (suffix) => {
    const { addon } = provider('Black.Clover.S02E13.183' + suffix + '.mkv')
    expect((await discoverUntil(chosen, signal, [addon])).streams).toEqual([])
  },
)

test.each(['700MB', '1024.MiB', '384 kbps'])(
  'A separate %s field preserves conflicting numbering and the former year',
  async (size) => {
    const name = (label: string) =>
      'Black.Clover.S02E13.' + label + '.' + size + '.mkv'
    const former = name('2018.E064')
    const valid = name('E183v2.2026')
    const { addon } = provider(
      name('Final.Declaration.182'),
      name('E183.2018'),
      name('Final.Declaration.184'),
      name('183'),
      name('2018'),
      former,
      valid,
    )
    const alternate = await discoverUntil(chosen, signal, [addon])
    expect(alternate.streams.map((s) => s.filename)).toEqual([valid])
    const original = await discoverUntil({ ...chosen, season: 2 }, signal, [
      addon,
    ])
    expect(original.streams.map((s) => s.filename)).toEqual([former])
  },
)

test.each(['5.Mbit', '24fps', '60fps', '96_kHz', '700MB', '1024 MiB'])(
  'A dotted %s quantity cannot hide a conflict or prove episode 183',
  async (quantity) => {
    const name = (suffix: string) => 'Black.Clover.S02E13.' + suffix + '.mkv'
    const conflicts = [
      name('Final.Declaration.182.' + quantity),
      name('E183.2018.' + quantity),
      name('183.' + quantity),
      name('2018.E182'),
      name('2018.E182v2.' + quantity),
      name('2018.182.' + quantity),
      name('2018.S02E14'),
      name('2018.2026'),
    ]
    const original = [name('2018'), name('2018.E064v2')]
    const mapped = [name('E183v2.2026'), name('183.10bit')]
    const paths = [...conflicts, ...original, ...mapped]
    const rejected = conflicts.map((path) => ({ path }))
    const videos = paths.toReversed().map((path) => ({ path }))
    for (const season of [2, 5]) {
      forgetAddonAnswers()
      const { addon } = listingFor(season, paths)
      const { streams } = await discoverUntil({ ...chosen, season }, signal, [
        addon,
      ])
      const expected = season === 2 ? original : mapped
      expect(streams.map((stream) => stream.filename)).toEqual(expected)
      for (const stream of streams) {
        expect(chooseFile(videos, stream).path).toBe(stream.filename)
        expect(() => chooseFile(rejected, stream)).toThrow(
          expect.objectContaining({ kind: 'file_not_found' }),
        )
      }
    }
  },
)

const catalog = { episode: 'tt54016008', airDate: '2026-12-26' }
const desktop = 'Black.Clover.S02E13.1080p.mkv'

test('A bare desktop filename needs independent catalog evidence on that entry', async () => {
  const { addon } = provider(desktop, desktop, desktop, desktop, desktop)
  const list = addon.streams
  addon.streams = async (media, until) =>
    (await list(media, until)).map((stream, i) => ({
      ...stream,
      release: [
        'Black Clover S02E13 tt54016008',
        'Black Clover S02E13',
        'Black Clover S02E13 tt54016009',
        'Black Clover S03E13 tt54016008',
        'Black Clover S02E13 2018 tt54016008',
      ][i],
    }))
  for (const catalogEpisode of [undefined, { episode: 'tt54016009' }]) {
    const answer = await discoverUntil({ ...chosen, catalogEpisode }, signal, [
      addon,
    ])
    expect(answer.streams).toEqual([])
  }
  const { streams } = await discoverUntil(
    { ...chosen, catalogEpisode: catalog },
    signal,
    [addon],
  )
  expect(streams).toMatchObject([
    {
      index: 0,
      filename: desktop,
      episodeCode: '2:13',
      exactFilename: true,
      audio: ['ja'],
      release: 'Black Clover S02E13 tt54016008',
    },
  ])
})

test('The physical folder must agree with the catalog even at index zero', async () => {
  const { streams } = await discoverUntil(
    { ...chosen, catalogEpisode: catalog },
    signal,
    [pack('valid', desktop, 0, 'Black Clover S02E13 tt54016008')],
  )
  const selected = streams[0]!
  expect(selected.index).toBe(0)
  const wanted = { path: 'Black Clover tt54016008/' + desktop }
  for (const folder of ['2026-12-28', 'tt54016009', '2018', 'Season 3']) {
    const wrong = { path: 'Black Clover ' + folder + '/' + desktop }
    expect(() => chooseFile([wrong], selected)).toThrow(
      expect.objectContaining({ kind: 'file_not_found' }),
    )
    expect(chooseFile([wrong, wanted], selected)).toBe(wanted)
  }
})

test('Equal duration pack entries keep the verified path across services', async () => {
  const path = 'Black Clover tt54016008/S02E13.1080p.mkv'
  const { addon } = provider(
    path,
    'Black Clover tt54016008/Season 3/S02E13.mkv',
    'Black Clover tt54016008/S02E13 - 64.mkv',
    'Black Clover tt54016008/S02E13/E12.mkv',
    'Black Clover tt54016008/S02E13/video.mkv',
    file,
  )
  const { streams } = await discoverUntil(
    { ...chosen, catalogEpisode: catalog },
    signal,
    [addon],
  )
  expect(streams.map((s) => s.filename)).toEqual([path, file])
  const former = { path: '/Black Clover 2018/S02E13.1080p.mkv', duration: 1440 }
  const wanted = { path: '/' + path.replace('/', '\\'), duration: 1440 }
  const selected = streams[0]!
  expect(chooseFile([former, wanted], selected)).toBe(wanted)
  for (const videos of [[former], [wanted, { path }]])
    expect(() => chooseFile(videos, selected)).toThrow(
      expect.objectContaining({ kind: 'file_not_found' }),
    )
  expect(chooseFile([{ path: file }], streams[1]!)).toEqual({ path: file })
})

test('A catalog release alone cannot supply the missing physical file', async () => {
  const release = 'Black Clover S02E13 tt54016008'
  const { streams } = await discoverUntil(
    { ...chosen, catalogEpisode: catalog },
    signal,
    [
      pack('missing', undefined, 0, release),
      pack('pack', desktop, 1, 'Black Clover 183'),
      pack('date', desktop, 2, 'Black Clover S02E13 tt54016008 2026-12-29'),
      pack('valid', desktop, 3, release),
    ],
  )
  expect(streams.map((s) => s.index)).toEqual([3])
})

test('Catalog evidence cannot turn a multi-episode listing into a single episode', async () => {
  const release = 'Black Clover S02E13 tt54016008'
  const clean = [
    desktop,
    'Black.Clover.S02E13-1080p.mkv',
    'Black.Clover.S02E13-2026.mkv',
  ]
  const ranges = [
    'S02E13-14',
    'S02E13E14',
    'S02E13-E14',
    'S02E13 - 14',
    '2x13-14',
    'S02E13-14v2',
  ]
  const { streams } = await discoverUntil(
    { ...chosen, catalogEpisode: catalog },
    signal,
    [
      ...clean.map((name, i) => pack('clean' + i, name, i, release)),
      ...ranges.map((code, i) =>
        pack('range' + i, desktop.replace('S02E13', code), i + 3, release),
      ),
      pack('release', desktop, 10, 'Black Clover S02E13-14 tt54016008'),
    ],
  )
  expect(streams.map((s) => s.filename)).toEqual(clean)
})

test('A compact season folder must agree with the listed and physical episode', async () => {
  const release = 'Black Clover S02E13 tt54016008'
  const wanted = { path: 'Season02/' + desktop }
  const wrong = { path: 'Season03/' + desktop }
  const { streams } = await discoverUntil(
    { ...chosen, catalogEpisode: catalog },
    signal,
    [
      pack('clean', desktop, 0, release),
      pack('wrong', wrong.path, 1, release),
      pack('right', wanted.path, 2, release),
    ],
  )
  expect(streams.map((s) => s.index)).toEqual([0, 2])
  const selected = streams[0]!
  expect(() => chooseFile([wrong], selected)).toThrow(
    expect.objectContaining({ kind: 'file_not_found' }),
  )
  expect(chooseFile([wrong, wanted], selected)).toBe(wanted)
})

test.each([
  'Season03/' + desktop,
  'Season 03/' + desktop,
  'S03\\' + desktop,
  'Black.Clover.S02E13-14.1080p.mkv',
  'Black.Clover.S02E13E14.1080p.mkv',
  'Black.Clover.S02E13-E14.1080p.mkv',
  'Black.Clover.2x13-14.1080p.mkv',
  'Black.Clover.S02E13-14v2.1080p.mkv',
])(
  'A conflicting path %s cannot win by basename or episode fallback',
  (path) => {
    const source = { hash: 'b'.repeat(40), filename: desktop, index: 0 }
    const wrong = { path }
    const wanted = { path: 'Season02/Black.Clover.S02E13-1080p.mkv' }
    expect(() => chooseFile([wrong], source)).toThrow(
      expect.objectContaining({ kind: 'file_not_found' }),
    )
    expect(chooseFile([wrong, wanted], source)).toBe(wanted)
  },
)

const listedEpisode = {
  hash: 'b'.repeat(40),
  index: 0,
  filename: desktop,
  release: 'Black Clover S02E13 tt54016008',
  audio: ['en'],
  addons: ['offline'],
}

test.each([
  'S02E13v2-14',
  'S02E13.v2.-.14',
  'S02E13.-.14',
  'S02E13.E14',
  'S02E13_E14v2',
  'S02E13v2 + E14v3',
  '2x13v2_&_14',
  '2x13.x14',
  'S02E13.Ep14',
  'S02E13 - E.14',
])('Episode sequence %s cannot win by listing, index or fallback', (code) => {
  const path = 'Black.Clover.' + code + '.mkv'
  const media = { ...chosen, catalogEpisode: catalog }
  const [mapped] = matchedFiles(media, [listedEpisode])
  expect(mapped).toBeDefined()
  const wrong = { path }
  const wanted = { path: desktop }
  const missing = expect.objectContaining({ kind: 'file_not_found' })
  for (const source of [
    mapped!,
    listedEpisode,
    { ...listedEpisode, episodeCode: '2:13' },
  ]) {
    expect(() => chooseFile([wrong], source)).toThrow(missing)
    expect(chooseFile([wrong, wanted], source)).toBe(wanted)
    expect(() => chooseFile([wrong], { ...source, filename: path })).toThrow(
      missing,
    )
  }
  const alternative = { path: 'Black.Clover.S02E13-x264.mkv' }
  expect(chooseFile([wrong, alternative], listedEpisode)).toBe(alternative)
  expect(() =>
    chooseFile([wanted], {
      ...listedEpisode,
      episodeCode: '2:13',
      filename: path,
    }),
  ).toThrow(missing)
  expect(
    matchedFiles(media, [
      { ...listedEpisode, filename: path },
      { ...listedEpisode, release: path },
    ]),
  ).toEqual([])
})

test.each(['-x264', '-x265', '-2026', '-1080p', '-720p', 'v2', 'v2-x265'])(
  'Release suffix %s keeps the listed and physical episode',
  (suffix) => {
    const filename = 'Black.Clover.S02E13' + suffix + '.mkv'
    const [mapped] = matchedFiles({ ...chosen, catalogEpisode: catalog }, [
      { ...listedEpisode, filename },
    ])
    expect(mapped).toBeDefined()
    const wanted = { path: filename }
    for (const source of [mapped!, listedEpisode])
      expect(chooseFile([{ path: 'S02E14.mkv' }, wanted], source)).toBe(wanted)
  },
)

const pairs = ['S02E13', '2x13v2'].flatMap((code) =>
  [
    '.[E14]',
    '.1080p.E14',
    ' (13-14)',
    '.WEB-DL.[13v2–14v3]',
    '.x265.Episode.14',
    '.AAC.5.1.{Ep14}',
    '.1080p.[E13-E14]',
    '.1080p.[13]-[14]',
  ].map((suffix) => code + suffix),
)

const runs = Array.from({ length: 6 }, (_, index) => {
  const markers = Array.from({ length: index + 1 }, (_, i) => 'E' + (14 + i))
  const run = markers.join('')
  return ['S02E13' + run, 'S02E13.1080p.[' + run + ']']
}).flat()

test.each([
  ...runs,
  ...['S02E13', '2x13v2', 'S02E13.[E183v2].'].flatMap((start) =>
    ['E14', 'S02E14', '[E14]', 'E13v2E14'].flatMap((other) =>
      ['', 'v2E15', 'S02E15', '[E15]', '.2x15', 'unknown'].map(
        (tail) => start + other + tail,
      ),
    ),
  ),
  ...pairs,
  '[E14].S02E13',
  '(13-14).S02E13',
  'S02E13.[12-13]',
  'S02E13.2018.E064',
  'S02E13.E064',
  'S02E13 13-183',
  '13-183 S02E13',
  '183-13 S02E13',
])(
  'Conflicting evidence anywhere in %s is removed before selection',
  (code) => {
    const media = { ...chosen, catalogEpisode: catalog }
    const wrong = { path: 'Black.Clover.' + code + '.mkv' }
    const valid = { path: 'Black.Clover.S02E13-x264.mkv' }
    const clean = { ...listedEpisode, filename: valid.path }
    const conflict = { ...listedEpisode, filename: wrong.path }
    const [mapped] = matchedFiles(media, [clean])
    expect(mapped).toMatchObject({ filename: valid.path, index: 0 })
    expect(matchedFiles(media, [conflict])).toEqual([])
    const release = wrong.path + ' tt54016008'
    expect(matchedFiles(media, [{ ...clean, release }])).toEqual([])
    for (const source of [mapped!, listedEpisode]) {
      expect(chooseFile([valid], source)).toBe(valid)
      expect(() => chooseFile([wrong], source)).toThrow(
        expect.objectContaining({ kind: 'file_not_found' }),
      )
    }
    for (const files of [
      [valid, wrong],
      [wrong, valid],
    ]) {
      expect(chooseFile(files, listedEpisode)).toBe(valid)
      expect(chooseFile(files, mapped!)).toBe(valid)
      const rows = files.map(({ path }) => ({
        ...listedEpisode,
        filename: path,
      }))
      expect(matchedFiles(media, rows)).toEqual([mapped])
    }
  },
)

test('The former episode keeps its own absolute number', () => {
  const filename = 'Black.Clover.S02E13.2018.E064.mkv'
  const [former] = matchedFiles({ ...chosen, season: 2 }, [
    { ...listedEpisode, filename, release: filename },
  ])
  expect(former).toBeDefined()
  const video = { path: filename }
  expect(chooseFile([video], former!)).toBe(video)
})

test.each([
  ' (13-13)',
  '-x265.183.AAC.5.1',
  '-720.H.265.DTS.7.1',
  '.1080p.[E183v2]',
  '.2026-12-26.[E13]',
  '-x265.1920x1080.[E14A09FF].AAC.5.1',
  '.H.264.DD+5.1.10bit.[12345678]',
])('Consistent or technical fields in %s preserve the episode', (suffix) => {
  const filename = 'Black.Clover.S02E13' + suffix + '.mkv'
  const [mapped] = matchedFiles({ ...chosen, catalogEpisode: catalog }, [
    { ...listedEpisode, filename },
  ])
  expect(mapped).toBeDefined()
  const video = { path: 'Season 02/' + filename }
  for (const source of [mapped!, listedEpisode])
    expect(chooseFile([video], source)).toBe(video)
})

test('Ordinary discovery filters distant conflicts before merging a pack', async () => {
  const valid = pack('valid', 'Show.S01E03-x264.mkv', 0)
  const conflicts = [
    pack('marker', 'Show.S01E03.1080p.[E04].mkv', 0),
    pack('range', 'Show.S01E03.WEB-DL.(03-04).mkv', 0),
  ]
  for (const addons of [
    [valid, ...conflicts],
    [...conflicts, valid],
  ]) {
    forgetAddonAnswers()
    const { streams } = await discoverUntil(episode, signal, addons)
    expect(streams.flatMap((stream) => stream.addons)).toEqual(['valid'])
  }
})

const matchedNames = (season: number, names: string[]) =>
  matchedFiles(
    { ...chosen, season },
    names.map((filename) => ({
      hash: 'a'.repeat(40),
      filename,
      audio: ['ja'],
      addons: ['offline'],
    })),
  ).map((s) => s.filename)

test.each(
  ['23.976', '59.94', '119.88', '143.856', '143.8561', '239.76'].flatMap(
    (rate) => ['fps', ' FPS', '.fps', '_fps'].map((unit) => rate + unit),
  ),
)('The decimal rate %s is not an episode', (rate) => {
  const name = (label: string) => 'Black Clover ' + label + ' ' + rate + '.mkv'
  const right = [name('183'), name('S02E13 (183)')]
  const former = name('S02E13 2018')
  const wrong = [
    name('182'),
    name('S02E12 (183)'),
    name('S02E13'),
    name('S02E13 (182)'),
    name('Final Declaration 119'),
    name('Final Declaration 143'),
  ]
  expect(matchedNames(5, [...right, former, ...wrong])).toEqual(right)
  expect(matchedNames(2, [...right, former, ...wrong])).toEqual([former])
})

test.each([
  '182.24fps',
  '182.976fps',
  '119.24fps',
  '119.8fps',
  '143.60fps',
  'E119.88fps',
  'Ep 143.8561fps',
  '143.856kbps',
  '119.88 MB',
])('The dotted number in %s may still be another episode', (field) => {
  const name = 'Black Clover Final Declaration ' + field + '.mkv'
  expect(matchedNames(5, [name])).toEqual([])
})

const seasonForms = [
  (season: string, rest: string) => season + ' - ' + rest,
  (season: string, rest: string) => (season + ' - ' + rest).replace(/ /g, '.'),
  (season: string, rest: string) => (season + ' - ' + rest).replace(/ /g, '_'),
  (season: string, rest: string) => season + '-' + rest,
]
const matchedRelease = (
  season: number,
  { filename, release }: { filename?: string; release: string },
) =>
  matchedFiles({ ...chosen, season }, [
    { hash: 'a'.repeat(40), filename, release, audio: [], addons: ['offline'] },
  ]).length > 0

test.each(seasonForms)(
  'A dash after the season separates the episode, form %#',
  (form) => {
    const name = (season: string, rest: string) =>
      'Black Clover ' + form(season, rest) + '.mkv'
    const seasons = ['2nd Season', 'Season 2', 'Season 02', 'S2']
    const right = seasons.flatMap((season) => [
      name(season, '13 (183)'),
      name(season, '13v2 [183] [1080p]'),
      name(season, '13 - 183'),
      name(season, '13 Final Declaration'),
    ])
    const former = seasons.map(
      (season) => 'Black Clover 2018 ' + form(season, '13 (64) [1080p].mkv'),
    )
    const wrong = [
      ...seasons.flatMap((season) =>
        ['12 (183)', '3 (183)', '13', '13 (182)'].map((rest) =>
          name(season, rest),
        ),
      ),
      ...['1st Season', '3rd Season', '13th Season', 'Season 1'].flatMap(
        (season) => [name(season, '13 (183)'), name(season, '2 (183)')],
      ),
    ]
    expect(matchedNames(5, [...right, ...former, ...wrong])).toEqual(right)
    expect(matchedNames(2, [...right, ...former, ...wrong])).toEqual(former)
  },
)

const notOneEpisode = [
  ' - 13-24 X',
  ' 13~24 X',
  ' - 13~24 X',
  ' - 13 to 24 X',
  ' - 13 + 14 X',
  ' - 13.5 X',
  ' - 13 of 24 X',
  ' - 13 Episodes X',
  '.13.Episodes.X.1080p',
  ' - 13 (24) X',
  ' - 13-24.700MB X',
  ' - 13 [BD] X 01-51',
  ' - 13 [1080p] 14 X',
  ' - X',
  ' 12 X',
]
test.each(
  notOneEpisode.flatMap((rest) =>
    ['S2', 'S02', 'Season 2', '2nd Season'].map((season) => season + rest),
  ),
)('%s is no proof of one episode', (suffix) => {
  const name = (number: string) =>
    'Black Clover ' + suffix.replace('X', number) + '.mkv'
  expect(matchedNames(2, [name('2018'), name('(2018)')])).toEqual([])
  const ordinal = suffix.startsWith('2nd')
  const names = ordinal ? [name('(183)'), name('2026')] : [name('2026')]
  // "2nd Season - 183" names the absolute episode.
  const right = suffix === '2nd Season - X' ? [name('(183)')] : []
  expect(matchedNames(5, names)).toEqual(right)
})

test.each([
  '3rd Season 2nd Season - 13 (183)',
  '2nd Season - 13 (183) Season 3',
  '2nd Season - 13 (183) 2026-12-28.24fps 12',
  'Season 2 - 12 Final Declaration',
  'S2 12 (183) 143.8561fps',
  '12 Final Declaration 119.88fps',
  '183.12.119.88fps',
  '2nd Season - 13 (183).12.700MB',
  '2nd Season 2026 183.192kbps',
  '12 - 2nd Season - 13 (183)',
  '1st Season E13 (183) 119.88fps',
  'S02E13.2026.12.183.5MB',
  'S02E13 2026-12 183 MB',
])('%s does not name the alternate episode', (suffix) => {
  expect(matchedNames(5, ['Black Clover ' + suffix + '.mkv'])).toEqual([])
})

test.each([
  '183 2026 12 700 MB',
  'Season 2 183 119.88fps',
  '183 DDP5.1 119.88fps',
  'Season 2 - 183',
  'S2 - 2 Audios - 183',
  'Season 2 29.12.2026 Final Declaration',
  'S2 01 of 13 183',
  'S2 10-bit 183',
  '2nd Season Final Declaration',
  '5th Season Final Declaration',
  'Season 2 - 13.183.24fps',
  '2nd Season 1080p 183.24fps',
  '2nd.Season.1080p.183.192kbps',
])('%s still names the alternate episode', (suffix) => {
  const name = 'Black Clover ' + suffix + '.mkv'
  expect(matchedNames(5, [name])).toEqual([name])
})

test('A size after a year and a month keeps the 2018 episode', () => {
  const name = 'Black Clover S02E13 2018 12 350 MB.mkv'
  expect(matchedNames(2, [name])).toEqual([name])
})

test.each([
  ['Season 2 - 01-51 [BD 1080p]', true],
  ['S02 01-51 BDRip', true],
  ['S2 01~24', true],
  ['2nd Season - 01-51 [BD 1080p]', true],
  ['2nd Season 01~24', true],
  ['2nd Season - 01-12 [BD 1080p]', false],
  ['2nd Season - 12 [1080p]', false],
  ['2nd Season - 12 - 183', false],
  ['3rd Season 01-51', false],
])('The release and the folder %s hold episode 13: %s', (label, holds) => {
  const batch = '[G] Black Clover - ' + label
  for (const [season, filename] of [
    [5, 'Black Clover - 183.mkv'],
    [2, 'Black Clover 2018 S02E13.mkv'],
  ] as const) {
    expect(matchedRelease(season, { filename, release: batch })).toBe(holds)
  }
  const filename = 'Black Clover - 183.mkv'
  expect(mappedPath(batch + '/' + filename, filename)).toBe(holds)
})

test('A batch in the canonical numbering keeps its file', () => {
  const filename = 'Black Clover S05E13.mkv'
  for (const release of ['Season 5 01-51', '5th Season 01-51'])
    expect(
      matchedRelease(5, { filename, release: 'Black Clover ' + release }),
    ).toBe(true)
})

test.each([
  ['Naruto-S02E13-2026 12-700 MB', '2:13'],
  ['Naruto S02E13 119.88fps', '2:13'],
  ['Naruto 2nd Season - 13', undefined],
  ['Naruto Season 2 - 13', undefined],
])('Another series keeps the reading of %s', (name, code) => {
  expect(episodeCode(name)).toBe(code)
})

const repeated = [
  ' ',
  '.',
  '_',
  '(',
  '[',
  ')',
  '-',
  '~',
  '1',
  's',
  '/',
  'a/',
  '13-',
  '1.',
  '2 ',
  '13 ',
  'S2 - 13 (183) ',
  '2nd Season - 13 ',
  '2nd Season 01-51 ',
  '2nd Season 1080p ',
]
test.each(repeated)('A long name that repeats "%s" is read quickly', (unit) => {
  const heads = ['S2 - 13', '2nd Season - 13', '2nd Season 01-51', '2nd Season']
  const names = heads.flatMap((head) =>
    ['x', '/x', '(183).mkv'].map(
      (end) =>
        'Black Clover ' +
        head +
        unit.repeat(Math.ceil(32_000 / unit.length)) +
        end,
    ),
  )
  const start = performance.now()
  for (const name of names) {
    matchedNames(5, [name])
    matchedNames(2, [name])
    matchedRelease(5, { filename: 'Black Clover 183.mkv', release: name })
    mappedPath(name + '/Black Clover 183.mkv', 'Black Clover 183.mkv')
  }
  // Some 100 ms. A cost that grows with the square takes over 20 s.
  expect(performance.now() - start).toBeLessThan(5000)
})
