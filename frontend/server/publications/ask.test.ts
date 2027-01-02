import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { stremioAddon } from '../addons/stremio'
import { forgetOutsideFailures } from '../outside-failure'
import { discoverUntil, forgetAddonAnswers } from '../sources'
import { forgetSubtitles, findSubtitles } from '../subtitles'
import { askPublications, forgetPublicationRequests } from './ask'
import { feedOf, listingOf, sourceOf } from './fixture'
import { closePublications, releasesOf } from './store'

const MINUTE = 60_000
const chosen = {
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
const addon = stremioAddon('offline', 'https://addon.test/')
let asked: { source: string; words: string; at: number; agent: unknown }[] = []
type Answer = (url: string) => Response | Promise<Response>
let answers: Record<string, Answer>

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse('2027-01-02T12:00Z') })
  vi.stubEnv('FILMES_GRAVACOES', undefined)
  vi.stubEnv('FILMES_PUBLICATIONS', undefined)
  asked = []
  answers = {}
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    if (input.startsWith('https://addon.test/'))
      return new Response(listingOf(input))
    const source = sourceOf(input)
    asked.push({
      source,
      words: new URL(input).searchParams.get('q')!,
      at: Date.now(),
      agent: init?.headers,
    })
    return (answers[source] ?? ((url) => new Response(feedOf(url))))(input)
  })
})
afterEach(() => {
  forgetPublicationRequests()
  closePublications()
  forgetAddonAnswers()
  forgetOutsideFailures()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

async function play(media: object = chosen) {
  const { streams } = await discoverUntil(
    { ...chosen, ...media },
    new AbortController().signal,
    [addon],
  )
  return streams
}
const groups = (streams: { filename?: string }[]) =>
  streams.map((s) => /^\[(.*?)\]/.exec(s.filename!)![1]).sort()
const from = (source: string) => asked.filter((a) => a.source === source)
const settle = (ms = 2 * MINUTE) => vi.advanceTimersByTimeAsync(ms)

test('The first play starts without the dates, and the next has the seven groups', async () => {
  const waiting = Promise.withResolvers<Response>()
  answers = { nyaa: () => waiting.promise, animetosho: () => waiting.promise }
  expect(await play()).toEqual([])
  answers = {}
  waiting.resolve(new Response('{'))
  await settle(40 * MINUTE)
  await play()
  await settle()
  expect(groups(await play())).toEqual([
    'Buzz-Subs',
    'Buzz-Subs',
    'DKB',
    'Judas',
    'KiyoshiiSubs',
    'NanakoRaws',
    'Naruto-Kun.Hu',
    'SubsNoJutsu',
  ])
})

test('One request at a time of each source, spaced, with only the show and the number', async () => {
  await play()
  await play()
  await settle()
  expect(from('nyaa').map((a) => a.words)).toEqual([
    'black clover s02e13',
    'black clover s2 13',
    'black clover s02e12',
    'black clover s2 12',
  ])
  expect(from('animetosho').map((a) => a.words)).toEqual([
    'black clover s02e13',
    'black clover s02e12',
  ])
  for (const source of ['nyaa', 'animetosho']) {
    const times = from(source).map((a) => a.at)
    times.slice(1).forEach((at, i) => {
      expect(at - times[i]!).toBeGreaterThanOrEqual(5000)
    })
  }
  expect(asked[0]!.agent).toEqual({
    'User-Agent': 'Mozilla/5.0 (compatible; release-dates/1.0)',
  })
})

test('What was answered is asked again in an hour, and once a day after its week', async () => {
  const again = async (wait: number) => {
    asked = []
    await settle(wait)
    await play()
    await settle()
    return asked.length
  }
  expect(await again(0)).toBe(6)
  expect(await again(50 * MINUTE)).toBe(0)
  expect(await again(10 * MINUTE)).toBe(6)
  vi.setSystemTime(Date.parse('2027-02-01'))
  expect(await again(0)).toBe(6)
  expect(await again(23 * 60 * MINUTE)).toBe(0)
  expect(await again(60 * MINUTE)).toBe(6)
})

test('Only an ambiguous episode that aired is asked about', async () => {
  await play({ season: 5, episode: 12 })
  await play({ season: 2 })
  await play({ catalogEpisode: undefined })
  await play({
    catalogEpisode: { episode: 'tt54016008', airDate: '2026-12-26' },
  })
  vi.setSystemTime(Date.parse('2026-12-24T23:00Z'))
  await play()
  await settle()
  expect(asked).toEqual([])
})

test('A source that refuses rests, longer each time, and the other goes on', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  answers.animetosho = () => new Response('', { status: 429 })
  await play()
  await settle()
  expect(from('animetosho')).toHaveLength(1)
  expect(from('nyaa')).toHaveLength(4)
  // Nyaa alone leaves out the group that only nekoBT lists.
  expect(groups(await play())).toEqual(
    expect.not.arrayContaining(['SubsNoJutsu']),
  )
  expect(await play()).toHaveLength(7)
  await settle(14 * MINUTE)
  await play()
  await settle()
  expect(from('animetosho')).toHaveLength(2)
  await settle(25 * MINUTE)
  await play()
  await settle()
  expect(from('animetosho')).toHaveLength(2)
  await settle(5 * MINUTE)
  await play()
  await settle()
  expect(from('animetosho')).toHaveLength(3)
  expect(new Set(warn.mock.calls.flat())).toEqual(
    new Set(['outside: animetosho publications: status 429']),
  )
})

test('A refusal that says for how long is obeyed', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  answers.nyaa = () =>
    new Response('', { status: 503, headers: { 'Retry-After': '7200' } })
  await play()
  await settle(119 * MINUTE)
  await play()
  await settle(MINUTE / 2)
  expect(from('nyaa')).toHaveLength(1)
  await settle(MINUTE)
  await play()
  await settle(MINUTE)
  expect(from('nyaa')).toHaveLength(2)
})

test.each<[string, Answer, string]>([
  ['no answer', () => Promise.reject(new TypeError('x')), 'unreachable'],
  ['a page', () => new Response('<html>'), 'malformed'],
])(
  'With %s nothing is kept, and the log has only the kind',
  async (_, answer, kind) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    answers = { nyaa: answer, animetosho: answer }
    expect(await play()).toEqual([])
    await settle()
    expect(asked).toHaveLength(2)
    expect(releasesOf('black clover')).toEqual([])
    expect(new Set(warn.mock.calls.flat())).toEqual(
      new Set([
        'outside: animetosho publications: ' + kind,
        'outside: nyaa publications: ' + kind,
      ]),
    )
  },
)

test('A source that is off is not asked', async () => {
  vi.stubEnv('FILMES_PUBLICATIONS_OFF', 'animetosho')
  await play()
  await settle()
  expect(from('animetosho')).toEqual([])
  expect(await play()).toHaveLength(7)
  vi.stubEnv('FILMES_PUBLICATIONS_OFF', 'nyaa, animetosho')
  asked = []
  askPublications('another show', 2, 13, Date.now())
  await settle()
  expect(asked).toEqual([])
})

test('A store that cannot open leaves the files unproved', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.stubEnv('FILMES_PUBLICATIONS', '/nowhere/at/all.sqlite')
  expect(await play()).toEqual([])
  await settle()
  expect(await play()).toEqual([])
  expect(warn).toHaveBeenCalled()
})

test('An accepted file gets the subtitles of its episode, and not those of the twin', async () => {
  await play()
  await settle()
  const files = await play()
  vi.useRealTimers()
  const right = 'Black Clover S02E13 Final Declaration'
  const names = [right, 'Black Clover S02E13', 'Black Clover S02E13 2018 E064']
  vi.stubGlobal('fetch', async (input: string) =>
    Response.json({
      subtitles: new URL(input).pathname.includes(':2:13')
        ? names.map((movieReleaseName, i) => ({
            lang: 'pob',
            movieReleaseName,
            url: 'https://subs.test/proved/' + i,
          }))
        : [],
    }),
  )
  for (const { release } of files) {
    forgetSubtitles()
    const offers = await findSubtitles(
      { ...chosen, imdb: chosen.film, release },
      'pt-BR',
      { household: 'casa' },
    )
    expect(offers.map((offer) => offer.release)).toEqual([right])
  }
})
