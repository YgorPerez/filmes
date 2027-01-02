import { expect, test } from 'vite-plus/test'
import type { Media, Stream } from '../addons/stremio'
import { episodeMapping, mappedRelease, matchedFiles } from '../episode-mapping'
import { provedBy } from './proof'
import type { PublishedRelease } from './store'

const HASH = 'a'.repeat(40)
const SIZE = 500 * 1024 ** 2
const media = {
  film: 'tt7441658',
  season: 5,
  episode: 13,
  from: 0,
  catalogEpisode: {
    episode: 'tt54016008',
    airDate: '2026-12-26',
    previousAirDate: '2026-12-19',
  },
}
const mapping = episodeMapping(media)!

const release = (
  title: string,
  published: string,
  more: Partial<PublishedRelease> = {},
): PublishedRelease => ({
  source: 'animetosho',
  hash: HASH,
  title,
  published: Date.parse(published),
  size: SIZE,
  files: 1,
  ...more,
})
const NAME = '[Group] Black Clover - S02E13 [1080p].mkv'
const before = release(
  '[Group] Black Clover - S02E12 [1080p].mkv',
  '2026-12-19T16:00Z',
  { hash: 'b'.repeat(40) },
)
const now = release(NAME, '2026-12-26T18:00Z')
const stream = (filename = NAME, more: Partial<Stream> = {}): Stream => ({
  hash: HASH,
  index: 0,
  filename,
  size: SIZE,
  audio: ['ja'],
  addons: ['offline'],
  ...more,
})

/** The names that pass, with what is known of the publications. */
function accepted(
  releases: PublishedRelease[],
  file = stream(),
  {
    catalogEpisode = media.catalogEpisode,
    as = mapping,
  }: { catalogEpisode?: Media['catalogEpisode']; as?: typeof mapping } = {},
) {
  const streams = provedBy(releases, as, [file], catalogEpisode)
  return streams
    .filter((s) => mappedRelease(as, s, catalogEpisode))
    .map((s) => s.release)
}

test('A single file of the week, by a group that published the one before, is the newer episode', () => {
  expect(accepted([now, before])).toEqual([
    '[Group] Black Clover - S02E13 tt54016008 [1080p].mkv',
  ])
  expect(accepted([])).toEqual([])
})

test.each([
  ['2026-12-24T23:59:59Z', false],
  ['2026-12-25T00:00:00Z', true],
  ['2027-01-02T23:59:59Z', true],
  ['2027-01-03T00:00:00Z', false],
])('Published at %s: %s', (published, passes) => {
  const found = accepted([release(NAME, published), before])
  expect(found.length > 0).toBe(passes)
})

test('The one before counts only in its own week, from the same group', () => {
  const other = (title: string, published = '2026-12-19T16:00Z') =>
    release(title, published, { hash: 'b'.repeat(40) })
  for (const wrong of [
    other('[Group] Black Clover - S02E12.mkv', '2026-12-17T23:59Z'),
    other('[Group] Black Clover - S02E12.mkv', '2026-12-27T00:00Z'),
    other('[Another] Black Clover - S02E12.mkv'),
    other('Black Clover - S02E12.mkv'),
    other('[Group] Black Clover - S02E11.mkv'),
    other('[Group] Black Clover - S02E12-E13.mkv'),
    other('[Group] Another Show - S02E12.mkv'),
  ])
    expect(accepted([now, wrong])).toEqual([])
})

test('A week without an episode moves the week of the one before', () => {
  const catalogEpisode = {
    ...media.catalogEpisode,
    previousAirDate: '2026-12-12',
  }
  expect(accepted([now, before], stream(), { catalogEpisode })).toHaveLength(1)
  const late = { ...before, published: Date.parse('2026-12-21') }
  expect(accepted([now, late], stream(), { catalogEpisode })).toEqual([])
})

test('Without the air date of either episode nothing is proved', () => {
  const { episode, airDate, previousAirDate } = media.catalogEpisode
  for (const catalogEpisode of [
    { episode, airDate },
    { episode, previousAirDate },
  ])
    expect(
      accepted([now, before], stream(), {
        catalogEpisode: catalogEpisode,
      }),
    ).toEqual([])
})

test('The torrent of more than one file is refused', () => {
  expect(accepted([{ ...now, files: 2 }, before])).toEqual([])
  // Nyaa gives no count, and one decimal of the size.
  const nyaa = (size: number | null) => ({
    ...now,
    source: 'nyaa' as const,
    files: null,
    size,
  })
  expect(accepted([nyaa(SIZE + 50_000), before])).toHaveLength(1)
  expect(accepted([nyaa(SIZE + 1024 ** 2), before])).toEqual([])
  expect(accepted([nyaa(null), before])).toEqual([])
  const unsized = stream(NAME, { size: undefined })
  expect(accepted([nyaa(SIZE), before], unsized)).toEqual([])
})

test('Every source that knows the torrent has to agree', () => {
  const nyaa = { ...now, source: 'nyaa' as const, files: null }
  expect(accepted([now, nyaa, before])).toHaveLength(1)
  const early = { ...nyaa, published: Date.parse('2018-01-01') }
  expect(accepted([now, early, before])).toEqual([])
})

test.each([
  '[Group] Black Clover - S02E13 (064).mkv',
  '[Group] Black Clover (2018) - S02E13.mkv',
  '[Group] Black Clover - S02E13-E14.mkv',
  '[Group] Black Clover - S02E13-14.mkv',
  '[Group] Black Clover - S2 - 13-24.mkv',
  '[Group] Black Clover - S2 - 13 (24).mkv',
  '[Group] Black Clover - S2 - 13.5.mkv',
  '[Group] Black Clover - S02E12.mkv',
  '[Group] Black Clover - S05E13.mkv',
  '[Group] Black Clover - S02E13 OVA.mkv',
  '[Group] Black Clover S02E01-S02E13.mkv',
  '[Group] Another Show - S02E13.mkv',
  '[Group] Black Clover.mkv',
])('The date does not save %s', (name) => {
  expect(accepted([now, before], stream(name))).toEqual([])
  expect(accepted([release(name, '2026-12-26'), before])).toEqual([])
  expect(accepted([now, before], stream(NAME, { release: name }))).toEqual([])
})

test('The S2 - 09 that came out six days before its episode is refused', () => {
  const as = {
    ...mapping,
    episode: 9,
    provider: { season: 2, episode: 9 },
    alternate: { ...mapping.alternate, absolute: 179, episode: 'tt1000009' },
  }
  const catalogEpisode = {
    episode: 'tt1000009',
    airDate: '2026-11-28',
    previousAirDate: '2026-11-21',
  }
  const name = '[KiyoshiiSubs] Black Clover S2 - 09 [1080p].mkv'
  const eighth = release(
    '[KiyoshiiSubs] Black Clover S2 - 08 [1080p][H.265 - 10Bit].mkv',
    '2026-11-21T16:52:56Z',
    { hash: 'b'.repeat(40) },
  )
  const found = (published: string) =>
    accepted([release(name, published), eighth], stream(name), {
      catalogEpisode,
      as,
    })
  expect(found('2026-11-22T04:59:03Z')).toEqual([])
  expect(found('2026-11-28T17:00:00Z')).toHaveLength(1)
})

test('The older episode never takes a proof', () => {
  const older = { ...media, season: 2 }
  const [proved] = provedBy(
    [now, before],
    mapping,
    [stream()],
    media.catalogEpisode,
  )
  expect(matchedFiles(older, [stream(), proved!])).toEqual([])
})

test('A name with a key in it stays private', () => {
  const secret = stream(NAME, { privateNames: new Set([NAME]) })
  const [proved] = provedBy(
    [now, before],
    mapping,
    [secret],
    media.catalogEpisode,
  )
  expect(proved!.privateNames!.has(proved!.release!)).toBe(true)
})

const named = (title: string, published: string) =>
  release(title, published, { hash: 'b'.repeat(40) })

// A group posts the season of 2018 again, a file a week, and the one of the
// 26th is one of them without a word that says so.
test.each([
  '[Group] Black Clover - S02E12 (063) (2018) BD.mkv',
  '[Group] Black Clover - S02E12 (2018).mkv',
  '[Group] Black Clover (2018) - S02E12.mkv',
  '[Group] Black Clover - S02E12 (063).mkv',
  '[Group] Black Clover - S02E12 (63).mkv',
  '[Group] Black Clover - S02E12 [63].mkv',
  '[Group] Black Clover - S02E12 - 063.mkv',
  '[Group] Black Clover - S02E12 E063.mkv',
  '[Group] Black Clover - S02E12 (064).mkv',
  '[Group] Black Clover - S02E12 (62).mkv',
  '[Group] Black Clover - S02E12 OVA.mkv',
  '[Group] Black Clover - S02E12 Special.mkv',
  '[Group] Black Clover - S2 - 12 (063).mkv',
])('%s is not the one before', (title) => {
  expect(accepted([now, named(title, '2026-12-19T16:00Z')])).toEqual([])
  // Nor is its group believed for another file of that week.
  const clean = release(before.title, '2026-12-20', { hash: 'c'.repeat(40) })
  expect(accepted([now, named(title, '2026-12-19'), clean])).toEqual([])
})

test.each([
  '[Group] Black Clover (2017) - S02E12.mkv',
  '[Group] Black Clover - S02E12 (182).mkv',
  '[Group] Black Clover - S02E12 [1080p][HEVC 10bit].mkv',
  '[Group] Black Clover - S02E12v2.mkv',
  '[Group] Black Clover S2 - 12 [1080p].mkv',
])('%s is the one before', (title) => {
  expect(accepted([now, named(title, '2026-12-19T16:00Z')])).toHaveLength(1)
})

test.each([
  ['[Group] Black Clover - S02E13 (2018).mkv', '2026-12-26', false],
  ['[Group] Black Clover - S02E11 (062).mkv', '2026-12-18', false],
  ['[Group] Black Clover - S02E20.mkv', '2026-12-24', false],
  ['[Group] Black Clover - 063.mkv', '2026-12-19', false],
  ['[Group] Black Clover S02 [1080p].mkv', '2026-12-22', false],
  ['[Group] Black Clover (2018) [Batch]', '2026-12-22', false],
  // Long before, by others, or the newer season itself.
  ['[Group] Black Clover - S02E13 (2018).mkv', '2018-12-25', true],
  ['[Other] Black Clover - S02E13 (2018).mkv', '2026-12-26', true],
  ['[Group] Black Clover - S02E11.mkv', '2026-12-18', true],
  ['[Group] Black Clover - S02E14.mkv', '2027-01-02', true],
  ['[Group] Black Clover - 182.mkv', '2026-12-19', true],
])('The group beside %s of %s is believed: %s', (title, date, believed) => {
  const beside = release(title, date, { hash: 'c'.repeat(40) })
  expect(accepted([now, before, beside]).length > 0).toBe(believed)
})

test('Two files that name no group, or only a tag, are of strangers', () => {
  for (const [first, second] of [
    ['Black Clover - S02E12.mkv', 'Black Clover - S02E13.mkv'],
    [
      'Black Clover S02E12 1080p x264-Tsundere-Raws.mkv',
      'Black Clover S02E13 1080p x264-Erai-Raws.mkv',
    ],
    ['[1080p] Black Clover - S02E12.mkv', '[1080p] Black Clover - S02E13.mkv'],
    [
      'Black Clover S02E12 1080p Dual-Audio.mkv',
      'Black Clover S02E13 1080p Dual-Audio.mkv',
    ],
  ] as const) {
    const old = named(first, '2026-12-19T16:00Z')
    const file = release(second, '2026-12-26T18:00Z')
    expect(accepted([file, old], stream(second))).toEqual([])
  }
})

test('A count that one source has decides over the sizes', () => {
  const nyaa = { ...now, source: 'nyaa' as const, files: null, size: 1 }
  expect(accepted([now, nyaa, before])).toHaveLength(1)
  const close = { ...nyaa, size: SIZE }
  expect(accepted([{ ...now, files: 2 }, close, before])).toEqual([])
})

test('An endless name is refused at once', () => {
  const long = NAME + ' '.repeat(40_000) + 'x'
  const started = performance.now()
  expect(accepted([now, before], stream(long))).toEqual([])
  expect(accepted([release(long, '2026-12-26'), before])).toEqual([])
  expect(performance.now() - started).toBeLessThan(200)
})
