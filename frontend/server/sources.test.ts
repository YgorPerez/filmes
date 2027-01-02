import {
  realDebrid,
  hashOf as inventoryHash,
  rejected,
} from '../test/real-debrid'
import { rankedRecovery } from './ranked-recovery'
import { readFileSync } from 'node:fs'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { audioTrack, matroska, videoTrack } from '../test/matroska'
import { closeFileTracks } from './file-tracks'
import { stremioAddon } from './addons/stremio'
import { PUBLIC_TRACKERS } from './live-seeds'
import { refreshAddon, resolveAddon, torrentSources } from './real-debrid'
import { playbackFile } from './playback-file'
import { forgetKeptLists } from './kept-list'
import {
  capabilitiesOf,
  discoverUntil,
  forgetAddonAnswers,
  playsAsItIs,
  type Capabilities,
} from './sources'
import { playbackAggregates } from './playback-aggregates'

const recorded = (name: string) =>
  readFileSync(
    new URL('../../tests/fixture/gravacoes/addons/' + name, import.meta.url),
    'utf8',
  )

beforeEach(() => {
  forgetKeptLists()
  forgetAddonAnswers()
})

function debridReply(
  url: URL,
  init: RequestInit,
  held: string[],
  asked: string[],
  episodeFile?: string,
) {
  expect(url.host).toBe('api.real-debrid.com')
  if (url.pathname.endsWith('/torrents'))
    return Response.json(
      held.map((hash, i) => ({ id: `HELD${i}`, hash, status: 'downloaded' })),
    )
  if (url.pathname.endsWith('/addMagnet')) {
    const magnet = (init.body as URLSearchParams).get('magnet') ?? ''
    asked.push(magnet)
    return Response.json({ id: 'RD1' })
  }
  if (
    url.pathname.endsWith('/info/RD1') ||
    (episodeFile &&
      held.some((_, i) => url.pathname.endsWith('/info/HELD' + i)))
  )
    return Response.json({
      status: 'downloaded',
      files: Array.from({ length: 8 }, (_, id) => ({
        id,
        path: id === 1 && episodeFile ? episodeFile : '/film-' + id + '.mkv',
        selected: 1,
      })),
      links: Array.from({ length: 8 }, () => 'https://real-debrid.com/d/FILM'),
    })
  return Response.json({ download: 'https://cdn.example/film.mkv' })
}

type Answer = () => Response
/** The three addons answer from their recordings (Brazuca's is the 500 it
 * gave when recorded); Real-Debrid holds `held` and has any torrent cached. */
function stub(
  answers: Partial<
    Record<'torrentio' | 'brazuca' | 'mediafusion', Answer>
  > = {},
  held: string[] = [],
  episodeFile?: string,
) {
  // Each stub is another account.
  forgetKeptLists()
  const asked: string[] = []
  const file =
    (name: string, status = 200): Answer =>
    () =>
      new Response(recorded(name), {
        status,
        headers: { 'content-type': 'application/json' },
      })
  const reply = {
    torrentio: file('torrentio-movie-tt0063350.json'),
    brazuca: file('brazuca-movie-tt0063350.json', 500),
    mediafusion: file('mediafusion-movie-tt0063350.json'),
    ...answers,
  }
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    asked.push(url.host + url.pathname)
    if (url.host === 'torrentio.test') return reply.torrentio()
    if (url.host.endsWith('brazuca.test')) return reply.brazuca()
    if (url.host === 'mediafusion.test') return reply.mediafusion()
    if (episodeFile && input === 'https://cdn.example/film.mkv')
      return new Response(
        matroska([
          videoTrack('V_MPEGH/ISO/HEVC', 1920, 1080),
          audioTrack({ codec: 'A_AAC', language: 'eng' }),
          audioTrack({ codec: 'A_AAC', language: 'ger' }),
        ]),
      )
    return debridReply(url, init, held, asked, episodeFile)
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

const allow = async () => null
const film = { film: 'tt0063350', from: 0 }
const pt = { language: 'pt-BR' }

async function order(
  options: Parameters<typeof resolveAddon>[2],
  held: string[] = [],
) {
  stub({}, held)
  const resolved = await resolveAddon(film, 'fake-key', options, allow)
  if (resolved instanceof Response || !resolved.choices)
    throw new Error(JSON.stringify(resolved))
  return resolved.choices.map((c) => ({
    hash: c.hash,
    resolution: c.resolution,
    audio: c.audio.includes('pt-BR'),
    seeds: c.seeds,
  }))
}

test('Within the cap, Portuguese audio comes first, then quality and seeds', async () => {
  const ranked = await order({ ...pt, cap: 1080 })
  expect(ranked.map((c) => [c.resolution, c.audio, c.seeds])).toEqual([
    [1080, true, 31],
    [1080, true, 26],
    [720, true, 16],
    [1080, false, 1],
    [1080, false, 1],
  ])
})

test('A subtitled release is not Portuguese audio, and a dubbed or dual one is', async () => {
  stub()
  const found = await torrentSources(film, pt)
  if (!found.choices) throw new Error('no list')
  const byName = (part: string) =>
    found.choices.find((c) => c.filename?.includes(part))?.audio ?? []
  expect(byName('Legendado')).toEqual(['en'])
  expect(byName('Dublado - BetoFIC')).toContain('pt-BR')
  expect(byName('DUAL-WWW.CINEFAROL')).toEqual(['pt-BR', 'en'])
  expect(
    found.choices.find((c) => c.filename?.includes('DUAL-WWW.CINEFAROL')),
  ).toMatchObject({ ambiguousAudio: true })
})

test('a single ranked language can still be ambiguous for subtitle selection', async () => {
  const streams = ['Dublado', 'Dual Audio PT-BR', 'Unknown', 'English'].map(
    (title, i) => ({ title, infoHash: String(i + 1).repeat(40) }),
  )
  stub({ torrentio: () => Response.json({ streams }) })
  const result = await torrentSources(film, pt, [
    stremioAddon('torrentio', 'https://torrentio.test/'),
  ])
  const languages = streams.map(({ infoHash }) => {
    const source = result.choices?.find((choice) => choice.hash === infoHash)
    return [source?.audio, source?.ambiguousAudio]
  })
  expect(languages).toEqual([
    [['pt-BR'], undefined],
    [['pt-BR'], true],
    [['en'], true],
    [['en'], undefined],
  ])
})

// An episode the way Torrentio lists one with many dubs, under invented names (#2689).
const clarao =
  'Estacao.Norte.The.Last.Train.Home.S01.DUAL.1080p.WEBRip.x265-CLARAO\nEstacao.Norte.The.Last.Train.Home.S01E02.DUAL.1080p.WEBRip.x265-CLARAO.mkv\n👤 56 💾 896.55 MB ⚙️ IndiceUm\nDual Audio / 🇩🇪'
const gerEng =
  'Estacao.Norte.The.Last.Train.Home.A.K.A.Der.Zug.zwischen.uns.S01E02.DUAL-AUDIO.GER-ENG.1080p.10bit.WEBRip.6CH.x265.HEVC-SAL.mkv\n👤 12 💾 567.15 MB ⚙️ IndiceDois'
const russian = (original: string) =>
  `Северная станция / Северная станция - поезд между нами / Estacao Norte - The Last Train Home / Estacao Norte - Der Zug zwischen uns / Сезон: 1 / Серии: 1-6 из 6 [2024 WEB-DL 1080p] 3 x MVO (Blue Lamp Sound DunaDub AreiaVoice) + Original (${original}) + Sub (Rus Ukr Deu)\nEstacao.Norte.The.Last.Train.Home.S01E02.1080p.WEB-DL.3xRus.Eng.Subs-ilhamar.mkv\n👤 12 💾 2.48 GB ⚙️ IndiceTres\n🇬🇧 / 🇷🇺 / 🇩🇪 / 🇺🇦`
const filmesDuna =
  'Estacao.Norte.The.Last.Train.Home.S01.720P.DUAL.AMZN.FilmesDuna\nEstacao.Norte.The.Last.Train.Home.S01E02.Trilhos.Velhos.720P.English.German.Msubs.FilmesDuna.mkv\n👤 26 💾 405.76 MB ⚙️ IndiceTres\nMulti Subs / Dual Audio / 🇬🇧 / 🇩🇪'
const hindi =
  'Estacao Norte - The Last Train Home S01 COMPLETE 1080p 10bit WEBRip [Hindi DDP.5.1 German AAC 5.1 Dual Audio HEVC x265 Esub~ D∆N∆ ~ SAL [FarolFilmes]\nEstacao Norte - The Last Train Home S01E02 1080p 10bit WEBRip HEVC x265 ESub ~ D∆N∆ ~ SAL.mkv\n👤 2 💾 705.9 MB ⚙️ IndiceUm\nDual Audio / 🇩🇪 / 🇮🇳'
const italian =
  'Estacao Norte - Stagioni 01-02 (2024-2025) [COMPLETA] SD x264 AAC ITA SUB ITA - farol3\nEstacao.Norte.1x02.Trilhos.Velhos.ITA.WEBRIP.x264-farol3.mkv\n👤 2 💾 404.75 MB ⚙️ IndiceUm\n🇮🇹 / 🇩🇪'
const germanNames = ['German', 'Deutsch', 'GER'].map(
  (word) =>
    `Estacao.Norte.S01E02.${word}.1080p.WEB.H264.mkv\n👤 9 ⚙️ IndiceDois`,
)

test('A language listed only as a subtitle is not audio, and German release names are', async () => {
  const titles = [
    clarao,
    gerEng,
    russian('Deu'),
    russian('Eng'),
    filmesDuna,
    hindi,
    italian,
    ...germanNames,
  ]
  const streams = titles.map((title, i) => ({
    name: 'Torrentio\n1080p',
    title,
    infoHash: i.toString(16).repeat(40),
    fileIdx: 0,
  }))
  stub({ torrentio: () => Response.json({ streams }) })
  const result = await torrentSources(
    { film: 'tt9050703', season: 1, episode: 2, from: 0 },
    { language: 'de' },
    [stremioAddon('torrentio', 'https://torrentio.test/')],
  )
  const audio = streams.map(({ infoHash }) =>
    result.choices
      ?.find((choice) => choice.hash === infoHash)
      ?.audio.toSorted()
      .join(' '),
  )
  expect(audio).toEqual([
    'de',
    'de en',
    'de ru', // Eng.Subs explains the English flag.
    'en ru',
    'de en',
    'de hi',
    'de it',
    'de',
    'de',
    'de',
  ])
})

test('only a language no release names is told as assumed, and Dual stays ambiguous (#3645)', async () => {
  const releases: [string, string[], true | undefined, true | undefined][] = [
    // The title, its audio, `ambiguousAudio` and `assumedAudio`.
    ['Film 2021 1080p Dual Áudio Dublado', ['pt-BR'], true, undefined],
    ['Film.2021.1080p.Dual.Audio\n🇧🇷 / 🇬🇧', ['pt-BR', 'en'], true, undefined],
    ['Film.2021.1080p.Dual.Audio', ['en'], true, true],
    ['Film.2021.1080p.Legendado', ['en'], true, true],
    ['Film.2021.1080p.WEB.H264', ['en'], true, true],
    ['Film.2021.English.1080p', ['en'], undefined, undefined],
  ]
  const streams = releases.map(([title], i) => ({
    title,
    infoHash: String(i + 1).repeat(40),
  }))
  stub({ torrentio: () => Response.json({ streams }) })
  const { choices } = await torrentSources(film, pt, [
    stremioAddon('torrentio', 'https://torrentio.test/'),
  ])
  expect(
    streams.map(({ title, infoHash }) => {
      const found = choices?.find((choice) => choice.hash === infoHash)
      return [title, found?.audio, found?.ambiguousAudio, found?.assumedAudio]
    }),
  ).toEqual(releases)
})

test('Latin American Spanish is told apart when the release says so, and still ranks and matches as Spanish (#3645)', async () => {
  const releases: [string, string][] = [
    ['Film.2021.Latino.1080p.WEB.H264.mkv\n👤 9 ⚙️ IndiceDois', 'es-419'],
    ['Film.2021.1080p.WEB.H264.mkv\n👤 9 ⚙️ IndiceDois\n🇲🇽', 'es-419'],
    // One track, whose two words the addon draws as two flags.
    [
      'Film.2021.Spanish.Latino.1080p.WEB.H264.mkv\n👤 9 ⚙️ IndiceDois\n🇪🇸 / 🇲🇽',
      'es-419',
    ],
    ['Film.2021.Spanish.1080p.WEB.H264.mkv\n👤 9 ⚙️ IndiceDois', 'es'],
    ['Film.2021.1080p.WEB.H264.mkv\n👤 9 ⚙️ IndiceDois\n🇪🇸', 'es'],
    [
      'Film.2021.Castellano.Latino.1080p.WEB.H264.mkv\n👤 9 ⚙️ IndiceDois',
      'es es-419',
    ],
    ['Film.2021.1080p.WEB.H264.mkv\n👤 9 ⚙️ IndiceDois\n🇪🇸 / 🇲🇽', 'es es-419'],
    // Latin American subtitles are not Spanish audio, whichever the flag.
    [
      'Film.2021.ITA.1080p.WEB.H264.Sub.Latino.mkv\n👤 9 ⚙️ IndiceDois\n🇮🇹 / 🇪🇸',
      'it',
    ],
    ['Film.2021.English.2160p.WEB.H265.mkv\n👤 90 ⚙️ IndiceDois', 'en'],
  ]
  const streams = releases.map(([title], i) => ({
    name: 'Torrentio ' + (title.includes('2160p') ? '2160p' : '1080p'),
    title,
    infoHash: (i + 1).toString(16).repeat(40),
  }))
  stub({ torrentio: () => Response.json({ streams }) })
  const { choices } = await torrentSources(film, { language: 'es' }, [
    stremioAddon('torrentio', 'https://torrentio.test/'),
  ])
  const audio = streams.map(({ infoHash }) =>
    choices
      ?.find((choice) => choice.hash === infoHash)
      ?.audio.toSorted()
      .join(' '),
  )
  expect(audio).toEqual(releases.map(([, languages]) => languages))
  // Asked for Spanish, every Spanish one leads the larger English picture.
  expect(
    choices
      ?.slice(0, 7)
      .every((c) => c.audio.some((tag) => tag.startsWith('es'))),
  ).toBe(true)
})

test('a browser on Real-Debrid plays a held 1080p German release before uncached ones, but not a held 720p ahead of 1080p (#2638, #3735)', async () => {
  onTestFinished(closeFileTracks)
  const titles = [clarao, gerEng, russian('Eng'), filmesDuna]
  const streams = titles.map((title, i) => ({
    name: 'Torrentio\n' + (title === filmesDuna ? '720p' : '1080p'),
    title,
    infoHash: (i + 1).toString(16).repeat(40),
    fileIdx: 1,
  }))
  const [german, held1080, english, held720] = streams.map((s) => s.infoHash)
  const media = { film: 'tt9050703', season: 1, episode: 2, from: 0 }
  const browser = {
    language: 'de',
    browser: true,
    capabilities: { repackage: ['mkv'] },
  }
  const resolve = async (
    options: Parameters<typeof resolveAddon>[2],
    held: string[],
  ) => {
    closeFileTracks()
    const asked = stub(
      { torrentio: () => Response.json({ streams }) },
      held,
      '/Show.S01E02.mkv',
    )
    const resolved = await resolveAddon(media, 'fake-key', options, allow, [
      stremioAddon('torrentio', 'https://torrentio.test/'),
    ])
    if (resolved instanceof Response || !('url' in resolved))
      throw new Error(JSON.stringify(resolved))
    return { ...resolved, asked }
  }
  // A held 1080p German file leads an uncached 1080p with more seeds.
  const opened = await resolve(browser, [held1080, english])
  expect(opened.asked.some((path) => path.endsWith('/info/HELD0'))).toBe(true)
  expect(magnets(opened.asked)).toEqual([])
  expect(opened.choices?.map((c) => c.hash).slice(0, 2)).toEqual([
    held1080,
    german,
  ])
  expect(opened).toMatchObject({ audio: ['en', 'de'], resolution: 1080 })
  expect(opened.url).toMatch(/^https:\/\//)
  // A held 720p German file does not jump ahead of uncached 1080p files.
  const withHeld720 = await resolve(browser, [held720, english])
  expect(withHeld720.choices?.map((c) => c.hash).slice(0, 3)).toEqual([
    german,
    held1080,
    held720,
  ])
  expect(withHeld720.resolution).toBe(1080)
  // Nothing held, or a device that is no browser: quality still leads.
  expect((await resolve(browser, [])).resolution).toBe(1080)
  expect(
    (await resolve({ language: 'de' }, [held720])).choices?.[0]?.hash,
  ).toBe(german)
})

test('Without a cap, 4K comes first; a release that names no language is English', async () => {
  const ranked = await order({ language: 'en' })
  // Those that state English lead, then the ones that state nothing (#3245).
  expect(ranked.slice(0, 4).map((c) => [c.resolution, c.seeds])).toEqual([
    [2160, 24],
    [2160, 20],
    [2160, 253],
    [2160, 174],
  ])
  const portuguese = await order(pt)
  expect(portuguese[0]).toMatchObject({ resolution: 2160, seeds: 24 })
})

test('A torrent Real-Debrid already holds comes before an uncached one of the same rank', async () => {
  const plain = await order({ ...pt, cap: 1080 })
  const cached = await order({ ...pt, cap: 1080 }, [plain[1].hash])
  expect(cached[0].hash).toBe(plain[1].hash)
  expect(cached[1].hash).toBe(plain[0].hash)
})

test('A browser plays an MP4 before an MKV of the same rank', async () => {
  const ranked = await order({ ...pt, cap: 1080, browser: true })
  stub()
  const found = await torrentSources(film, pt)
  if (!found.choices) throw new Error('no list')
  const named = new Map(found.choices.map((c) => [c.hash, c.filename]))
  expect(named.get(ranked[0].hash)).toMatch(/\.mp4$/)
  expect(ranked[0]).toMatchObject({ resolution: 1080, audio: true })
})

test('A browser with the remux on its computer ranks an MKV like an MP4, and the source says when it needs it', async () => {
  const remuxing = await order({ ...pt, cap: 1080, browser: true, remux: true })
  const plain = await order({ ...pt, cap: 1080 })
  // The order of a device that plays everything (#1940).
  expect(remuxing).toEqual(plain)
  stub()
  const direct = await resolveAddon(
    film,
    'remux-key',
    { ...pt, cap: 1080, browser: true },
    allow,
  )
  // The file it opened is in the account now, which would put it first.
  forgetKeptLists()
  const relayed = await resolveAddon(
    film,
    'remux-key',
    { ...pt, cap: 1080, browser: true, remux: true },
    allow,
  )
  if (
    direct instanceof Response ||
    relayed instanceof Response ||
    !direct.choices ||
    !relayed.choices ||
    direct.next === undefined
  )
    throw new Error('no source')
  const named = new Map(direct.choices.map((c) => [c.next, c.filename]))
  // Without the remux the MP4 comes first and plays as it is.
  expect(named.get(direct.next)).toMatch(/\.mp4$/)
  expect(direct.native).toBe(true)
  const relayedName = relayed.choices.find((c) => c.next === relayed.next)
  expect(relayedName?.filename).toMatch(/\.mkv$/)
  expect(relayed.native).toBe(false)
})

test('The chosen source goes to Real-Debrid, and the next one skips the sources already tried', async () => {
  const asked = stub()
  // Another key: Real-Debrid jobs of the other tests stay for an hour.
  const first = await resolveAddon(
    film,
    'next-key',
    { ...pt, cap: 1080 },
    allow,
  )
  const second = await resolveAddon(
    { ...film, from: 1 },
    'next-key',
    { ...pt, cap: 1080 },
    allow,
  )
  expect(first).toMatchObject({ url: 'https://cdn.example/film.mkv', next: 1 })
  expect(second).toMatchObject({ next: 2 })
  expect(asked.filter((a) => a.startsWith('magnet:'))).toHaveLength(2)
  // Each addon was asked once: the second resolution read the cache.
  expect(asked.filter((a) => a.startsWith('torrentio.test')).length).toBe(1)
})

test('A failing or throttled addon leaves the others; only all failing fails the list', async () => {
  stub({ torrentio: () => new Response(null, { status: 429 }) })
  expect(await torrentSources(film, pt)).toEqual({ choices: [] })
  const asked = stub()
  const rested = await torrentSources(film, pt)
  expect(rested).toEqual({ choices: [] })
  expect(await torrentSources(film, { ...pt, refresh: true })).toEqual({
    choices: [],
  })
  // The throttled addon rests a minute instead of being asked again.
  expect(asked.some((a) => a.startsWith('torrentio'))).toBe(false)
  forgetAddonAnswers()
  stub({
    torrentio: () => new Response(null, { status: 503 }),
    mediafusion: () => Promise.reject(new TypeError('offline')) as never,
  })
  expect(await torrentSources(film, pt)).toEqual({
    error: 'addon_unavailable',
  })
})

test('Two addons listing one torrent make one source, with the higher seed count and both names', async () => {
  const hash = 'a'.repeat(40)
  stub({
    torrentio: () =>
      Response.json({
        streams: [
          { name: 'Torrentio\n1080p', title: 'X\n👤 3', infoHash: hash },
        ],
      }),
    brazuca: () =>
      Response.json({
        streams: [
          {
            name: 'Brazuca\n1080p',
            title: 'X Dublado\n👤 40',
            infoHash: hash.toUpperCase(),
          },
        ],
      }),
  })
  const found = await torrentSources(film, pt, [
    stremioAddon('torrentio', 'https://torrentio.test/'),
    stremioAddon('brazuca', 'https://brazuca.test/'),
  ])
  expect(found).toEqual({
    choices: [
      {
        hash,
        next: 1,
        resolution: 1080,
        seeds: 40,
        audio: ['pt-BR'],
        addons: ['torrentio', 'brazuca'],
        release: 'X',
        trackers: PUBLIC_TRACKERS,
        filename: undefined,
        index: undefined,
      },
    ],
  })
})

test('An episode asks the series path of every addon', async () => {
  const asked = stub()
  await torrentSources(
    { film: 'tt9050701', season: 1, episode: 2, from: 0 },
    pt,
  )
  expect(asked.sort()).toEqual([
    'brazuca.test/stream/series/tt9050701:1:2.json',
    'mediafusion.test/public/stream/series/tt9050701:1:2.json',
    'torrentio.test/stream/series/tt9050701:1:2.json',
  ])
})

test('Each torrent keeps the public trackers its addons listed, merged across addons', async () => {
  const hash = 'b'.repeat(40)
  const opentrackr = 'udp://tracker.opentrackr.org:1337/announce'
  stub({
    torrentio: () =>
      Response.json({
        streams: [
          {
            name: 'Torrentio\n1080p',
            title: 'X',
            infoHash: hash,
            fileIdx: 2,
            sources: [
              'tracker:' + opentrackr,
              'tracker:udp://127.0.0.1:6969/announce',
              'tracker:http://192.168.0.2/announce',
              'tracker:http://user:secret@tracker.example.org/announce',
              'dht:' + hash,
            ],
          },
        ],
      }),
    brazuca: () =>
      Response.json({
        streams: [
          {
            name: 'Brazuca\n1080p',
            title: 'X',
            infoHash: hash,
            sources: [
              'tracker:' + opentrackr,
              'tracker:udp://93.158.213.92:1337/announce',
            ],
          },
        ],
      }),
  })
  const found = await torrentSources(film, { ...pt, torrents: true }, [
    stremioAddon('torrentio', 'https://torrentio.test/'),
    stremioAddon('brazuca', 'https://brazuca.test/'),
  ])
  expect(found.choices?.[0]).toMatchObject({
    hash,
    index: 2,
    trackers: [
      opentrackr,
      'udp://93.158.213.92:1337/announce',
      ...PUBLIC_TRACKERS.slice(1),
    ],
  })
})

test("A browser's secure WebSocket trackers and HTTPS web seeds stay apart from the native trackers, public only (#2573)", async () => {
  const hash = 'c'.repeat(40)
  const opentrackr = 'udp://tracker.opentrackr.org:1337/announce'
  const webtorrent = 'wss://tracker.webtorrent.dev/'
  const seed = 'https://seed.example.org/files/'
  stub({
    torrentio: () =>
      Response.json({
        streams: [
          {
            name: 'Torrentio\n1080p',
            title: 'X',
            infoHash: hash,
            sources: [
              'tracker:' + opentrackr,
              'tracker:' + webtorrent,
              'tracker:ws://tracker.example.org/',
              'tracker:wss://192.168.0.2/',
              'tracker:wss://user:secret@tracker.example.org/',
              'webseed:' + seed,
              'webseed:http://seed.example.org/',
              'webseed:https://10.0.0.1/',
              'dht:' + hash,
            ],
          },
        ],
      }),
    brazuca: () =>
      Response.json({
        streams: [
          {
            name: 'Brazuca\n1080p',
            title: 'X',
            infoHash: hash,
            sources: ['tracker:wss://tracker.openwebtorrent.com/'],
          },
        ],
      }),
  })
  const found = await torrentSources(film, { ...pt, torrents: true }, [
    stremioAddon('torrentio', 'https://torrentio.test/'),
    stremioAddon('brazuca', 'https://brazuca.test/'),
  ])
  expect(found.choices?.[0]).toMatchObject({
    hash,
    trackers: PUBLIC_TRACKERS,
    webTrackers: [webtorrent, 'wss://tracker.openwebtorrent.com/'],
    webSeeds: [seed],
  })
})

/** Real-Debrid as `stub` answers it, but the torrents of `dead` are dead and,
 * with `down`, any call after the list fails as an outage. */
function failing(dead: (hash: string) => boolean, down = false) {
  const asked = stub()
  const base = globalThis.fetch
  const ids = new Map<string, string>()
  const passes = (url: URL) =>
    url.host !== 'api.real-debrid.com' || url.pathname.endsWith('/torrents')
  function added(init: RequestInit) {
    const magnet = (init.body as URLSearchParams).get('magnet') ?? ''
    asked.push(magnet)
    const id = 'RD' + String(ids.size + 2)
    ids.set(id, magnet.slice('magnet:?xt=urn:btih:'.length))
    return Response.json({ id })
  }
  function job(input: string, init: RequestInit, url: URL) {
    const id = url.pathname.split('/').at(-1) ?? ''
    const info = url.pathname.includes('/info/')
    if (info && dead(ids.get(id) ?? ''))
      return Response.json({ status: 'dead' })
    return base(input.replace('/' + id, '/RD1'), init)
  }
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    if (passes(url)) return base(input, init)
    if (down) return new Response(null, { status: 503 })
    if (url.pathname.endsWith('/addMagnet')) return added(init)
    return job(input, init, url)
  })
  return asked
}
const magnets = (asked: string[]) =>
  asked.filter((a) => a.startsWith('magnet:'))

test('A dead torrent gives way to the next compatible source, and the answer says how many were skipped', async () => {
  const plain = await order({ ...pt, cap: 1080 })
  const bad = new Set(plain.slice(0, 1).map((c) => c.hash))
  const asked = failing((hash) => bad.has(hash))
  const resolved = await resolveAddon(
    film,
    'dead-key',
    { ...pt, cap: 1080 },
    allow,
  )
  expect(resolved).toMatchObject({
    url: 'https://cdn.example/film.mkv',
    next: 2,
    skipped: 1,
  })
  expect(magnets(asked)).toHaveLength(2)
})

test('Out of sources to try on its own, the play stops with how many it tried', async () => {
  const asked = failing(() => true)
  const resolved = await resolveAddon(
    film,
    'all-dead-key',
    { ...pt, cap: 1080 },
    allow,
  )
  expect(resolved).toEqual({ error: 'no_source', tried: 2 })
  expect(magnets(asked)).toHaveLength(2)
})

test('A provider outage is not asked again with the next source', async () => {
  const asked = failing(() => false, true)
  const resolved = await resolveAddon(
    film,
    'down-key',
    { ...pt, cap: 1080 },
    allow,
  )
  expect(resolved).toEqual({
    error: 'provider_unavailable',
    diagnostic: 'add/rejected',
    upstreamStatus: 503,
    tried: undefined,
    failure: 'account_down',
  })
  expect(magnets(asked)).toHaveLength(0)
})

test('Concurrent plays share only the listing and a failed lookup can be retried', async () => {
  const streams = vi
    .fn<() => Promise<never[]>>()
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValue([])
  const from = [{ name: 'fixture', streams }]
  const read = () => torrentSources(film, pt, from)
  const results = await Promise.all([read(), read()])
  expect(results).toEqual([
    { error: 'provider_unavailable' },
    { error: 'provider_unavailable' },
  ])
  expect(streams).toHaveBeenCalledTimes(1)
  expect(await read()).toEqual({ choices: [] })
  expect(streams).toHaveBeenCalledTimes(2)
})

test.each([false, true])(
  'duplicate audio hints retain their listing and uncertainty (reversed %s)',
  async (reverse) => {
    const answer = (title: string) => () =>
      Response.json({
        streams: [{ title, infoHash: 'a'.repeat(40), fileIdx: 0 }],
      })
    stub({
      torrentio: answer('Japanese'),
      brazuca: answer('Dublado'),
      mediafusion: answer('Dual'),
    })
    const addons = [
      stremioAddon('torrentio', 'https://torrentio.test/'),
      stremioAddon('brazuca', 'https://brazuca.test/'),
      stremioAddon('mediafusion', 'https://mediafusion.test/'),
    ]
    const { streams } = await discoverUntil(
      film,
      new AbortController().signal,
      reverse ? addons.reverse() : addons,
    )
    expect(streams).toHaveLength(1)
    expect(streams[0]).toMatchObject({
      audio: ['ja', 'pt-BR'],
      ambiguousAudio: true,
      assumedEnglish: true,
      audioClaims: expect.arrayContaining([
        { addons: ['torrentio'], audio: ['ja'] },
        { addons: ['brazuca'], audio: ['pt-BR'] },
        {
          addons: ['mediafusion'],
          audio: [],
          ambiguousAudio: true,
          assumedEnglish: true,
        },
      ]),
    })
  },
)

test('untagged duplicates count for English ranking but only named audio informs playback', async () => {
  const pair = (titles: string[]) => () =>
    Response.json({
      streams: titles.map((title, i) => ({
        title,
        infoHash: String(i + 1).repeat(40),
        name: i === 0 ? '1080p' : '720p',
      })),
    })
  stub({
    torrentio: pair(['Dublado', 'Dublado', 'Dublado', 'Dublado']),
    brazuca: pair(['Dublado', 'Unknown', 'English', 'Dual']),
  })
  const result = await torrentSources(film, { language: 'en' }, [
    stremioAddon('torrentio', 'https://torrentio.test/'),
    stremioAddon('brazuca', 'https://brazuca.test/'),
  ])
  expect(
    result.choices?.map((s) => [s.hash[0], s.audio, s.ambiguousAudio]),
  ).toEqual([
    ['2', ['pt-BR'], undefined],
    ['3', ['en', 'pt-BR'], undefined],
    ['4', ['pt-BR'], true],
    ['1', ['pt-BR'], undefined],
  ])
})

test.each([24, 28, 29, 30, 35])(
  'file rejection %i gives way to one other authorized candidate',
  async (code) => {
    const asked = stub()
    const base = globalThis.fetch
    let rejected = false
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
      if (!rejected && input.endsWith('/addMagnet')) {
        rejected = true
        return Response.json(
          {
            error_code: code,
            error: 'private',
            download: 'https://private.example',
          },
          { status: 400 },
        )
      }
      return base(input, init)
    })
    const result = await resolveAddon(film, 'file-' + code, pt, allow)
    expect(result).toMatchObject({
      next: 2,
      skipped: 1,
      url: 'https://cdn.example/film.mkv',
    })
    expect(result).toMatchObject({
      rejectedFiles: [expect.stringMatching(/^[a-f0-9]{64}$/)],
    })
    expect(magnets(asked)).toHaveLength(1)
  },
)

test.each([
  [400, 25, 'provider_unavailable', 25, 'account_down'],
  [400, -1, 'provider_unavailable', -1, 'account_down'],
  [400, '24', 'provider_unavailable', undefined, 'account_down'],
  [400, 24.1, 'provider_unavailable', undefined, 'account_down'],
  [400, 38, 'provider_unavailable', undefined, 'account_down'],
  [401, 24, 'invalid_key', 24, 'account_refused'],
  // Of the file, by its code: the key may work.
  [403, 35, 'provider_denied', 35, undefined],
] as const)(
  'HTTP %i with provider code %s stops at the first candidate',
  async (status, error_code, error, upstreamCode, failure) => {
    stub()
    const base = globalThis.fetch
    let calls = 0
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
      if (!input.endsWith('/addMagnet')) return base(input, init)
      calls++
      return Response.json({ error_code, error: 'private' }, { status })
    })
    expect(await resolveAddon(film, 'refusal', pt, allow)).toEqual({
      error,
      diagnostic: 'add/rejected',
      upstreamStatus: status,
      upstreamCode,
      failure,
    })
    expect(calls).toBe(1)
  },
)

test('two candidates pointing to a refused link exhaust the bound without sending it twice', async () => {
  const asked = stub()
  const base = globalThis.fetch
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  let calls = 0
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    if (!input.endsWith('/unrestrict/link')) return base(input, init)
    calls++
    return Response.json(
      { error_code: 35, error: 'private', download: 'https://private.example' },
      { status: 400 },
    )
  })
  expect(await resolveAddon(film, 'duplicate-link', pt, allow)).toEqual({
    error: 'file_restricted',
    tried: 2,
  })
  expect(magnets(asked)).toHaveLength(2)
  expect(calls).toBe(1)
  expect(warn.mock.calls).toEqual([
    ['Discovery failed', 'addon_unavailable'],
    ['Finder resolver no_source', 'link/rejected', 400, 35],
  ])
})

test('a file that failed during playback cannot reopen through another torrent', async () => {
  const asked = stub()
  const options = { ...pt, step: true, failedFiles: new Set<string>() }
  const first = await resolveAddon(film, 'duplicate', options, allow)
  if (first instanceof Response || !first.linkId || !first.fileId)
    throw new Error('missing identity')
  expect(first.linkId).toMatch(/^[a-f0-9]{64}$/)
  options.failedFiles.add(first.fileId)
  const next = await resolveAddon(
    film,
    'duplicate',
    { ...options, links: [first.linkId] },
    allow,
  )
  expect(next).toMatchObject({
    advance: { reason: 'no_source', remaining: first.remaining! - 1 },
  })
  expect(
    asked.filter((path) => path.endsWith('/unrestrict/link')),
  ).toHaveLength(1)
})

test('a stepped resolver opens one candidate per request and reaches the third file', async () => {
  stub()
  const base = globalThis.fetch
  let calls = 0
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    if (input.endsWith('/addMagnet') && ++calls < 3)
      return Response.json({ error_code: 35 }, { status: 400 })
    return base(input, init)
  })
  const options = {
    ...pt,
    step: true,
    failedFiles: new Set<string>(),
    play: 'reaches-third',
  }
  for (const n of [1, 2]) {
    const result = await resolveAddon(film, 'step', options, allow)
    expect(calls).toBe(n)
    if (result instanceof Response || !result.advance)
      throw new Error('missing continuation')
    expect(result.advance.reason).toBe('file_restricted')
    options.failedFiles.add(result.advance.fileId)
  }
  expect(await resolveAddon(film, 'step', options, allow)).toMatchObject({
    next: 3,
  })
  expect(calls).toBe(3)
})

test('a cancelled play never adds a magnet after the access check', async () => {
  const asked = stub()
  const controller = new AbortController()
  await resolveAddon(
    film,
    'cancel',
    { ...pt, step: true, signal: controller.signal },
    async () => {
      controller.abort()
      return null
    },
  )
  expect(magnets(asked)).toEqual([])
})

test.each([429, 451])(
  'account listing HTTP %i stops before the first download',
  async (status) => {
    const asked = stub()
    const base = globalThis.fetch
    vi.stubGlobal('fetch', async (input: string, init: RequestInit) =>
      input.includes('/torrents?')
        ? new Response(null, { status })
        : base(input, init),
    )
    expect(
      await resolveAddon(film, 'listing', { ...pt, step: true }, allow),
    ).toMatchObject({ error: 'provider_unavailable', upstreamStatus: status })
    expect(magnets(asked)).toEqual([])
  },
)

function heldDownloads(...letters: string[]) {
  const hashes = letters.map((c) => c.repeat(40))
  const addon = {
    name: 'held',
    streams: async () =>
      hashes.map((hash) => ({ hash, audio: [], addons: ['held'] })),
  }
  const listing = () =>
    Response.json(
      hashes.map((hash, i) => ({ hash, id: 'held' + i, status: 'downloaded' })),
    )
  return { addon, listing }
}

test('recovery inspects two downloaded torrents, refills a dead backup and opens only the preferred file', async () => {
  const { addon, listing } = heldDownloads('a', 'b', 'c')
  const preferred = Promise.withResolvers<Response>()
  const refill = Promise.withResolvers<void>()
  const paths: string[] = []
  const info = () =>
    Response.json({
      status: 'downloaded',
      files: [{ id: 1, path: 'a.mp4', selected: 1 }],
      links: ['https://real-debrid.com/d/selected'],
    })
  vi.stubGlobal('fetch', async (input: string) => {
    const path = new URL(input).pathname.split('/').at(-1)!
    paths.push(path)
    if (path === 'torrents') return listing()
    if (path === 'held0') return preferred.promise
    if (path === 'held1') return Response.json({ status: 'dead' })
    if (path === 'held2') {
      refill.resolve()
      return info()
    }
    if (path === 'link')
      return Response.json({ download: 'https://cdn.example/play' })
    return new Response(null, { status: 500 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const play = resolveAddon(
    film,
    'held',
    { ...pt, step: true, failedFiles: new Set(['previous']) },
    allow,
    [addon],
  )
  await refill.promise
  await vi.advanceTimersByTimeAsync(6000)
  expect(paths).toEqual(['torrents', 'held0', 'held1', 'held2'])
  preferred.resolve(info())
  expect(await play).toMatchObject({
    next: 1,
    remaining: 1,
    rejectedFiles: [expect.any(String)],
  })
  expect(paths).toEqual(['torrents', 'held0', 'held1', 'held2', 'link'])
})

test.each([0, 1])(
  'a dead file and a restricted file preserve the restricted identity when reply %i arrives first',
  async (first) => {
    const { addon, listing } = heldDownloads('a', 'b')
    const replies = [
      Promise.withResolvers<Response>(),
      Promise.withResolvers<Response>(),
    ]
    const failures = new Map<string, string>()
    const recordedFailure = Promise.withResolvers<void>()
    const record = failures.set.bind(failures)
    vi.spyOn(failures, 'set').mockImplementation((id, reason) => {
      recordedFailure.resolve()
      return record(id, reason)
    })
    vi.stubGlobal('fetch', async (input: string) => {
      const path = new URL(input).pathname.split('/').at(-1)!
      if (path === 'torrents') return listing()
      return replies[path === 'held0' ? 0 : 1]!.promise
    })
    onTestFinished(() => {
      vi.unstubAllGlobals()
    })
    const play = resolveAddon(
      film,
      'held',
      { ...pt, step: true, failedFiles: new Set(['previous']), failures },
      allow,
      [addon],
    )
    const answers = [
      Response.json({ status: 'dead' }),
      new Response(null, { status: 451 }),
    ]
    replies[first]!.resolve(answers[first]!)
    await recordedFailure.promise
    replies[1 - first]!.resolve(answers[1 - first]!)
    const result = await play
    expect(result).toMatchObject({
      advance: { next: 2, reason: 'file_restricted', remaining: 0 },
    })
    if (result instanceof Response || !result.advance)
      throw new Error('missing continuation')
    expect(failures.has(result.advance.fileId)).toBe(false)
    expect([...failures.values()]).toEqual(['no_source'])
  },
)

// Sustainable quality in the requested language (#2575).
type Listed = { name: string; title: string; file: string }
const hashOf = (i: number) => String(i + 1).repeat(40)
/** The order a browser on a Casa with Real-Debrid gets for these streams,
 * by file name. */
async function ranking(
  streams: Listed[],
  options: Parameters<typeof refreshAddon>[2],
  held: string[] = [],
) {
  stub(
    {
      torrentio: () =>
        Response.json({
          streams: streams.map(({ name, title, file }, i) => ({
            name,
            title,
            infoHash: hashOf(i),
            behaviorHints: { filename: file },
          })),
        }),
      mediafusion: () => Response.json({ streams: [] }),
    },
    held,
  )
  const listed = await refreshAddon(film, 'quality-key', options)
  if (!listed.choices) throw new Error(JSON.stringify(listed))
  return listed.choices.map((c) => c.filename)
}

test('German 720p comes before English 1080p when German is selected', async () => {
  const order = await ranking(
    [
      { name: '1080p', title: 'Film 🇬🇧 👤 90', file: 'en-1080.mp4' },
      { name: '720p', title: 'Film 🇩🇪 👤 3', file: 'de-720.mp4' },
    ],
    { ...pt, requestedAudio: 'de', browser: true },
  )
  expect(order).toEqual(['de-720.mp4', 'en-1080.mp4'])
})

test('a release marked in a language of its own never passes for English, and one that states English leads one that states nothing (#3245)', async () => {
  const order = await ranking(
    [
      { name: '1080p', title: 'Film 🇸🇦 👤 500', file: 'arabic.mkv' },
      { name: '1080p', title: 'Film Subs 👤 59', file: 'unsaid.mkv' },
      { name: '1080p', title: 'Film 🇬🇧 👤 0', file: 'unshared.mkv' },
      { name: '1080p', title: 'Film 🇬🇧 / 🇷🇺 👤 37', file: 'english.mkv' },
      { name: '1080p', title: 'Film 🇬🇧 🇸🇦 Sub (Ara) 👤 9', file: 'subs.mkv' },
    ],
    { ...pt, requestedAudio: 'en' },
  )
  expect(order).toEqual([
    'english.mkv',
    'subs.mkv',
    'unsaid.mkv',
    'unshared.mkv',
    'arabic.mkv',
  ])
})

const untagged = [
  { name: '720p', title: 'Film 🇩🇪 👤 90', file: 'de-720.mkv' },
  { name: '2160p', title: 'Film 🇬🇧 👤 90', file: 'en-2160.mkv' },
  { name: '1080p', title: 'Film 👤 90', file: 'unsaid-1080.mkv' },
  { name: '1080p', title: 'Film 🇩🇪 👤 9', file: 'de-1080.mkv' },
  { name: '2160p', title: 'Film 👤 90', file: 'unsaid-2160.mkv' },
  { name: '2160p', title: 'Film 🇩🇪 👤 9', file: 'de-2160.mkv' },
]

test('on a title that is not in English, a release that names no language comes after the ones in hers of the same height, and before the lower ones (#3778)', async () => {
  const german = { language: 'de', original: ['de'] }
  const unsaidByHeight = [
    'de-2160.mkv',
    'unsaid-2160.mkv',
    'de-1080.mkv',
    'unsaid-1080.mkv',
    'de-720.mkv',
    'en-2160.mkv',
  ]
  expect(await ranking(untagged, german)).toEqual(unsaidByHeight)
  // The language she picked, too.
  expect(
    await ranking(untagged, {
      ...german,
      language: 'en',
      requestedAudio: 'de',
    }),
  ).toEqual(unsaidByHeight)
})

test('an unstated file the debrid holds goes ahead of a lower one it holds in her language, and not of one in it of its height or above, held or not (#3778)', async () => {
  const heldHere = (...names: string[]) =>
    untagged.flatMap(({ file }, i) => (names.includes(file) ? [hashOf(i)] : []))
  const without = (name: string) =>
    untagged.map((one) =>
      one.file === name ? { ...one, title: 'Film 🇬🇧 👤 9' } : one,
    )
  // It opens a 4K by itself.
  const page = {
    browser: true,
    capabilities: {
      video: ['H.264'],
      audio: ['AAC'],
      nativeContainers: ['mkv'],
      repackage: ['mkv'],
    },
  }
  for (const device of [{}, page]) {
    const german = { language: 'de', original: ['de'], ...device }
    const both = heldHere('unsaid-2160.mkv', 'de-1080.mkv')
    forgetAddonAnswers()
    const lower = await ranking(without('de-2160.mkv'), german, both)
    expect(lower.slice(0, 2)).toEqual(['unsaid-2160.mkv', 'de-1080.mkv'])
    // The 4K in her language is not held: only the held one in it leads.
    forgetAddonAnswers()
    const same = await ranking(untagged, german, both)
    expect(same.slice(0, 3)).toEqual([
      'de-1080.mkv',
      'de-2160.mkv',
      'unsaid-2160.mkv',
    ])
    const lone = await ranking(untagged, german, heldHere('unsaid-2160.mkv'))
    expect(lone.slice(0, 2)).toEqual(['de-2160.mkv', 'unsaid-2160.mkv'])
  }
})

test('an unstated release waits behind every file in her language when nobody can read it first (#3778)', async () => {
  const list = async (more: object) => {
    const streams = untagged.map(({ name, title, file }, i) => ({
      name,
      title,
      infoHash: hashOf(i),
      behaviorHints: { filename: file },
    }))
    stub({ torrentio: () => Response.json({ streams }) })
    const { choices = [] } = await torrentSources(
      film,
      { language: 'de', original: ['de'], torrents: true, ...more },
      [stremioAddon('torrentio', 'https://torrentio.test/')],
    )
    return choices.map((c) => [c.filename, c.audio.join()])
  }
  const told = [
    ['de-2160.mkv', 'de'],
    ['de-1080.mkv', 'de'],
    ['de-720.mkv', 'de'],
  ]
  expect(await list({})).toEqual([
    ...told,
    ['en-2160.mkv', 'en'],
    ['unsaid-2160.mkv', ''],
    ['unsaid-1080.mkv', ''],
  ])
})

test('a quality kept from another play takes an unstated release of that height before a lower one in her language (#3778)', async () => {
  const kept = { language: 'de', original: ['de'], exactQuality: 2160 }
  expect(await ranking(untagged.slice(0, 5), kept)).toEqual([
    'unsaid-2160.mkv',
    'de-1080.mkv',
    'unsaid-1080.mkv',
    'de-720.mkv',
    'en-2160.mkv',
  ])
})

test('a release that names no language is still English where the title is, where nobody knows, and where English is asked for (#3778)', async () => {
  const plays = [
    { language: 'de', original: ['en'] },
    { language: 'de', original: ['de', 'en'] },
    { language: 'de', original: [] },
    { language: 'de', original: ['mul'] },
    { language: 'de' },
    { language: 'en', original: ['de'] },
    { language: 'de', requestedAudio: 'en', original: ['de'] },
  ]
  for (const play of plays) {
    const streams = untagged.map(({ name, title }, i) => ({
      name,
      title,
      infoHash: hashOf(i),
    }))
    stub({ torrentio: () => Response.json({ streams }) })
    const { choices = [] } = await torrentSources(film, play, [
      stremioAddon('torrentio', 'https://torrentio.test/'),
    ])
    const unsaid = choices.find(({ hash }) => hash === hashOf(4))
    expect([play, unsaid]).toMatchObject([
      play,
      { audio: ['en'], ambiguousAudio: true, assumedAudio: true },
    ])
  }
})

const dolby = [
  { name: '1080p', title: 'Film 🇩🇪 DD5.1 👤 40', file: 'de-1080-ac3.mkv' },
  { name: '720p', title: 'Film 🇩🇪 AAC 👤 40', file: 'de-720.mp4' },
  { name: '1080p', title: 'Film 🇩🇪 DTS-HD MA 👤 80', file: 'de-1080-dts.mkv' },
]

test('A film still in cinemas: a fake leaves the list, and a camera recording waits behind any other copy in the language (#3598)', async () => {
  const listed = [
    ['CAM\n', 'Quermesse 2026 1080p x264 👤 900', 'Quermesse.2026.1080p.mkv'],
    [
      '1080p\n',
      'Quermesse.2026.1080p.WEB.h264-FALSO 👤 800',
      'readme/readme.mkv',
    ],
    ['1080p\n', 'Quermesse 2026 1080p TELESYNC 👤 700', 'Quermesse.mkv'],
    ['1080p\n', 'Quermesse.2026.1080p.CAM 👤 600', 'Quermesse.ts'],
    ['720p\n', 'Quermesse 2026 720p WEB 👤 5', 'Quermesse.2026.720p.ts'],
    ['1080p\n', 'Quermesse 2026 1080p WEB Dublado 👤 4', 'Quermesse.dub.mkv'],
    ['1080p\n', 'Cam 2018 1080p WEB 👤 3', 'Cam.2018.1080p.WEB.mkv'],
  ]
  const streams = listed.map(([name, title, filename], i) => ({
    name,
    title,
    infoHash: String(i + 1).repeat(40),
    behaviorHints: { filename },
  }))
  stub({ torrentio: () => Response.json({ streams }) })
  const { choices } = await torrentSources(film, { language: 'en' }, [
    stremioAddon('torrentio', 'https://torrentio.test/'),
  ])
  expect(choices?.map(({ hash }) => Number(hash[0]))).toEqual([
    7, 5, 1, 3, 4, 6,
  ])
})

test('A browser that converts the audio and repackages MKV takes 1080p over direct 720p; one it cannot convert stays behind', async () => {
  const converting = await ranking(dolby, {
    ...pt,
    requestedAudio: 'de',
    browser: true,
    capabilities: { repackage: ['mkv'], convertAudio: ['AC-3'] },
  })
  expect(converting).toEqual([
    'de-1080-ac3.mkv',
    'de-720.mp4',
    'de-1080-dts.mkv',
  ])
  // An older browser says nothing it can do: the MP4 plays as it is.
  const older = await ranking(dolby, {
    ...pt,
    requestedAudio: 'de',
    browser: true,
  })
  expect(older[0]).toBe('de-720.mp4')
})

test('At equal quality, the file that plays as it is beats one the browser must convert, whatever the seeds', async () => {
  const order = await ranking(
    [
      { name: '1080p', title: 'Film 🇩🇪 DD5.1 👤 500', file: 'de-ac3.mkv' },
      { name: '1080p', title: 'Film 🇩🇪 AAC 👤 2', file: 'de-aac.mp4' },
    ],
    {
      ...pt,
      requestedAudio: 'de',
      browser: true,
      capabilities: { repackage: ['mkv'], convertAudio: ['AC-3'] },
    },
  )
  expect(order).toEqual(['de-aac.mp4', 'de-ac3.mkv'])
})

test('The language she stopped waiting for ranks behind every other (#2703)', async () => {
  const files = [
    { name: '2160p', title: 'Film 🇩🇪 👤 90', file: 'de-2160.mp4' },
    { name: '720p', title: 'Film 🇪🇸 👤 3', file: 'es-720.mp4' },
    { name: '1080p', title: 'Film 🇬🇧 👤 3', file: 'en-1080.mp4' },
  ]
  const wanted = { ...pt, language: ['de'], browser: true }
  expect(await ranking(files, wanted)).toEqual([
    'de-2160.mp4',
    'en-1080.mp4',
    'es-720.mp4',
  ])
  expect(await ranking(files, { ...wanted, avoidAudio: 'de' })).toEqual([
    'en-1080.mp4',
    'es-720.mp4',
    'de-2160.mp4',
  ])
})

/** What the device observed of the i-th stream of `ranking`. */
const observedAt = (
  seen: Record<number, { throughput?: number; peers?: number }>,
) =>
  new Map(
    Object.entries(seen).map(([i, value]) => [
      playbackFile({ hash: hashOf(Number(i)) }),
      value,
    ]),
  )
const german = { ...pt, requestedAudio: 'de', browser: true }

test('A browser prefers a received 720p torrent over an unobserved 1080p torrent', async () => {
  const streams = [
    { name: '720p', title: 'Film 🇩🇪', file: 'ready.mp4' },
    { name: '1080p', title: 'Film 🇩🇪', file: 'unknown.mp4' },
  ]
  const observed = observedAt({ 0: { throughput: 1_000_000, peers: 3 } })
  expect(await ranking(streams, { ...german, observed })).toEqual([
    'ready.mp4',
    'unknown.mp4',
  ])
})

test('Peers the device reached and the throughput it saw come before the seeds an addon advertises', async () => {
  const streams = [
    { name: '1080p', title: 'Film 🇩🇪 👤 900', file: 'no-peers.mp4' },
    { name: '1080p', title: 'Film 🇩🇪 👤 4', file: 'few-seeds.mp4' },
    { name: '1080p', title: 'Film 🇩🇪 👤 50', file: 'unknown.mp4' },
  ]
  // Without anything observed, the seeds decide.
  expect(await ranking(streams, german)).toEqual([
    'no-peers.mp4',
    'unknown.mp4',
    'few-seeds.mp4',
  ])
  const observed = observedAt({
    0: { peers: 0 },
    1: { peers: 3, throughput: 900_000 },
  })
  expect(await ranking(streams, { ...german, observed })).toEqual([
    'few-seeds.mp4',
    'unknown.mp4',
    'no-peers.mp4',
  ])
})

test('What the device saw beats what Real-Debrid already holds; the cache only breaks a tie (#2567)', async () => {
  const streams = [
    { name: '1080p', title: 'Film 🇩🇪 👤 90', file: 'held.mp4' },
    { name: '1080p', title: 'Film 🇩🇪 👤 10', file: 'faster.mp4' },
  ]
  const held = [hashOf(0)]
  const faster = observedAt({
    0: { throughput: 700_000, peers: 4 },
    1: { throughput: 1_500_000, peers: 4 },
  })
  expect(await ranking(streams, { ...german, observed: faster }, held)).toEqual(
    ['faster.mp4', 'held.mp4'],
  )
  // The same seen of both: the cache breaks the tie, before the seeds.
  const even = observedAt({
    0: { throughput: 900_000, peers: 4 },
    1: { throughput: 900_000, peers: 4 },
  })
  expect(
    await ranking(streams, { ...german, observed: even }, [hashOf(1)]),
  ).toEqual(['faster.mp4', 'held.mp4'])
})

// What starts soon comes first (#3240).
const heights = [
  { name: '2160p', title: 'Film 🇩🇪 👤 900', file: 'de-2160.mkv' },
  { name: '720p', title: 'Film 🇩🇪 👤 500', file: 'de-720.mkv' },
  { name: '1080p', title: 'Film 🇩🇪 👤 90', file: 'de-1080.mkv' },
  { name: '1080p', title: 'Film 🇬🇧 👤 900', file: 'en-1080.mkv' },
]
/** The app beside Real-Debrid: it plays any torrent itself (#2578). */
const app = { ...pt, requestedAudio: 'de', independent: () => true }

test('original dialogue ranks native UHD, uncertain UHD, ready HD and upscale in that order', async () => {
  const releases = [
    { ...heights[0]!, file: 'Film.2160p.AI.Upscaled.mkv' },
    heights[2]!,
    heights[0]!,
    { ...heights[0]!, file: 'Film.Native.4K.mkv' },
    { ...heights[3]!, name: '2160p', file: 'Dub.Native.4K.mkv' },
  ]
  const original = { ...app, original: ['de'], verifyOriginal: true }
  expect(await ranking(releases, original, [hashOf(1)])).toEqual([
    'Film.Native.4K.mkv',
    'de-2160.mkv',
    'de-1080.mkv',
    'Film.2160p.AI.Upscaled.mkv',
    'Dub.Native.4K.mkv',
  ])
  expect(await ranking(releases, { ...original, cap: 1080 })).toEqual([
    'de-1080.mkv',
  ])
  forgetAddonAnswers()
  const limited = { ...original, capabilities: { tenBits: [] } }
  const hevc = { ...releases[3]!, title: heights[0]!.title + ' x265 HDR10' }
  expect((await ranking([hevc, heights[2]!], limited))[0]).toBe('de-1080.mkv')
})

test('a native release claim breaks a UHD tie without requiring original-only audio', async () => {
  const native = { ...heights[0]!, file: 'Film.4K.Native.mkv' }
  const unclear = { ...heights[0]!, file: 'Film.Non-Native.4K.mkv' }
  expect(await ranking([heights[0]!, unclear, native], app)).toEqual([
    'Film.4K.Native.mkv',
    'de-2160.mkv',
    'Film.Non-Native.4K.mkv',
  ])
})

test('A file Real-Debrid holds from 1080p up comes before a 4K torrent, and below it does not pass a 1080p one', async () => {
  const highest = ['de-2160.mkv', 'de-1080.mkv', 'de-720.mkv', 'en-1080.mkv']
  expect(await ranking(heights, app)).toEqual(highest)
  expect(await ranking(heights, app, [hashOf(2)])).toEqual([
    'de-1080.mkv',
    'de-2160.mkv',
    'de-720.mkv',
    'en-1080.mkv',
  ])
  expect(await ranking(heights, app, [hashOf(1)])).toEqual(highest)
  // Neither one in another language nor one the device does not decode.
  expect(await ranking(heights, app, [hashOf(3)])).toEqual(highest)
  const hevc = { ...heights[2]!, title: 'Film 🇩🇪 x265 👤 90' }
  const decodes = { ...app, capabilities: { video: ['H.264'] } }
  expect((await ranking([heights[0]!, hevc], decodes, [hashOf(1)]))[0]).toBe(
    'de-2160.mkv',
  )
  // Any language but the one she gave up is wanted.
  const gaveUp = { ...pt, language: 'en', avoidAudio: 'en' }
  expect((await ranking(heights, gaveUp, [hashOf(2)]))[0]).toBe('de-1080.mkv')
})

test('automatic ranking follows the output without hiding manual choices', async () => {
  for (const device of ['phone', 'tv', 'tablet', 'desktop'] as const) {
    const small = { ...app, device, outputResolution: 720 }
    expect(await ranking(heights, small)).toEqual([
      'de-720.mkv',
      'de-1080.mkv',
      'de-2160.mkv',
      'en-1080.mkv',
    ])
    expect((await ranking(heights, { ...small, pickedQuality: true }))[0]).toBe(
      'de-2160.mkv',
    )
  }
})

test('A phone with 4K allowed gets 4K before 1080p and 720p without pickedQuality, like TV, tablet and desktop (#3735)', async () => {
  for (const device of ['phone', 'tv', 'tablet', 'desktop', undefined] as const)
    expect((await ranking(heights, { ...app, device }))[0]).toBe('de-2160.mkv')
  const phone = { ...app, device: 'phone' as const }
  expect(await ranking(heights, phone)).toEqual([
    'de-2160.mkv',
    'de-1080.mkv',
    'de-720.mkv',
    'en-1080.mkv',
  ])
  // On a phone browser as well, 4K leads when allowed.
  const phoneBrowser = {
    ...pt,
    requestedAudio: 'de',
    browser: true,
    device: 'phone' as const,
    capabilities: { repackage: ['mkv'] },
  }
  expect(await ranking(heights, phoneBrowser)).toEqual([
    'de-2160.mkv',
    'de-1080.mkv',
    'de-720.mkv',
    'en-1080.mkv',
  ])
  // When both 4K and 1080p are held in Real-Debrid, 4K leads on a phone too.
  expect((await ranking(heights, phone, [hashOf(0)]))[0]).toBe('de-2160.mkv')
  expect((await ranking(heights, phone, [hashOf(0), hashOf(2)]))[0]).toBe(
    'de-2160.mkv',
  )
  // Sources above the configured cap remain excluded.
  expect(await ranking(heights, { ...phone, cap: 1080 })).toEqual([
    'de-1080.mkv',
    'de-720.mkv',
    'en-1080.mkv',
  ])
  expect(await ranking(heights, { ...phone, cap: 720 })).toEqual(['de-720.mkv'])
})

test('A quality above 1080p she picked in the player comes first, whatever starts sooner', async () => {
  const picked = { ...app, device: 'phone' as const, pickedQuality: true }
  expect((await ranking(heights, picked, [hashOf(2)]))[0]).toBe('de-2160.mkv')
})

test('In a browser, a held 720p never outranks 1080p or 4K, and a held 1080p yields to pickedQuality (#3735)', async () => {
  const browser = {
    ...pt,
    requestedAudio: 'de',
    browser: true,
    capabilities: { repackage: ['mkv'] },
  }
  const withTwo720s = [
    ...heights,
    { name: '720p', title: 'Film 🇩🇪 👤 5', file: 'de-720-low.mkv' },
  ]
  // Held 720p does not beat 1080p or 4K (whether pickedQuality is set or not),
  // and only breaks ties within 720p.
  expect(await ranking(withTwo720s, browser, [hashOf(4)])).toEqual([
    'de-2160.mkv',
    'de-1080.mkv',
    'de-720-low.mkv',
    'de-720.mkv',
    'en-1080.mkv',
  ])
  expect(
    await ranking(withTwo720s, { ...browser, pickedQuality: true }, [
      hashOf(4),
    ]),
  ).toEqual([
    'de-2160.mkv',
    'de-1080.mkv',
    'de-720-low.mkv',
    'de-720.mkv',
    'en-1080.mkv',
  ])
  // Held 1080p leads uncached 4K when !pickedQuality, and yields when pickedQuality is true.
  forgetAddonAnswers()
  expect(await ranking(heights, browser, [hashOf(2)])).toEqual([
    'de-1080.mkv',
    'de-2160.mkv',
    'de-720.mkv',
    'en-1080.mkv',
  ])
  expect(
    await ranking(heights, { ...browser, pickedQuality: true }, [hashOf(2)]),
  ).toEqual(['de-2160.mkv', 'de-1080.mkv', 'de-720.mkv', 'en-1080.mkv'])
})

test('In a browser, avoidAudio prevents a held file in the avoided language from being boosted (#3735)', async () => {
  const avoidFiles = [
    { name: '2160p', title: 'Film 🇩🇪 👤 90', file: 'de-2160.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 👤 10', file: 'de-1080.mkv' },
    { name: '2160p', title: 'Film 🇬🇧 👤 90', file: 'en-2160.mkv' },
    { name: '1080p', title: 'Film 🇬🇧 👤 10', file: 'en-1080.mkv' },
  ]
  const avoidingDe = {
    ...pt,
    language: 'de',
    avoidAudio: 'de',
    browser: true,
    capabilities: { repackage: ['mkv'] },
  }
  // Held German 1080p is NOT boosted over German 4K or English files.
  expect(await ranking(avoidFiles, avoidingDe, [hashOf(1)])).toEqual([
    'en-2160.mkv',
    'en-1080.mkv',
    'de-2160.mkv',
    'de-1080.mkv',
  ])
  // Held English 1080p (not avoided) leads uncached English 4K when !pickedQuality.
  expect(await ranking(avoidFiles, avoidingDe, [hashOf(3)])).toEqual([
    'en-1080.mkv',
    'en-2160.mkv',
    'de-2160.mkv',
    'de-1080.mkv',
  ])
})

// Her exact quality leads, then the next ones down, then what is above it
// (#3652).
const everyHeight = [
  { name: '4k', title: 'Film 2160p 🇩🇪 👤 900', file: 'de-2160.mkv' },
  { name: '1080p', title: 'Film 🇩🇪 👤 90', file: 'de-1080.mkv' },
  { name: '1080p', title: 'Film 🇬🇧 👤 900', file: 'en-1080.mkv' },
  { name: '720p', title: 'Film 🇩🇪 👤 50', file: 'de-720.mkv' },
  { name: '720p', title: 'Film 🇬🇧 👤 500', file: 'en-720.mkv' },
  { name: '480p', title: 'Film 🇩🇪 👤 5', file: 'de-480.mkv' },
]

test('The exact quality she picks leads in her language, then the next one down, then the higher ones, and only then another language', async () => {
  const picked = { ...app, exactQuality: 1080, anyAudio: true }
  const expected = [
    'de-1080.mkv',
    'de-720.mkv',
    'de-480.mkv',
    'de-2160.mkv',
    'en-1080.mkv',
    'en-720.mkv',
  ]
  expect(await ranking(everyHeight, picked)).toEqual(expected)
  // Neither what the debrid holds nor a phone's taste for 1080p passes it.
  expect(await ranking(everyHeight, picked, [hashOf(0)])).toEqual(expected)
  const phone = { ...picked, device: 'phone' as const, exactQuality: 720 }
  expect(await ranking(everyHeight, phone, [hashOf(1)])).toEqual([
    'de-720.mkv',
    'de-480.mkv',
    'de-1080.mkv',
    'de-2160.mkv',
    'en-720.mkv',
    'en-1080.mkv',
  ])
  // Never above her ceiling.
  expect(
    await ranking(everyHeight, { ...picked, exactQuality: 720, cap: 720 }),
  ).toEqual(['de-720.mkv', 'de-480.mkv', 'en-720.mkv'])
})

// "Sempre priorize o áudio" (#4669): the preferred language is spent before
// another has its turn, and each goes down before it goes up.
test('A quality she picked goes down and then up in her language, and then the same way in another one', async () => {
  const heights = { '4k': '2160p', '1080p': '', '720p': '', '480p': '' }
  const every = [
    ['🇬🇧', 'en'],
    ['🇩🇪', 'de'],
  ].flatMap(([flag, code]) =>
    Object.entries(heights).map(([name, says]) => ({
      name,
      title: `Film ${says} ${flag} 👤 9`,
      file: `${code}-${name}.mkv`,
    })),
  )
  const pick = { ...app, exactQuality: 720, anyAudio: true, marksAudio: true }
  const inEach = (heights: string[]) =>
    ['de', 'en'].flatMap((code) => heights.map((h) => `${code}-${h}.mkv`))
  const order = inEach(['720p', '480p', '1080p', '4k'])
  expect(await ranking(every, pick)).toEqual(order)
  // What the debrid holds of the other language does not pass it.
  expect(await ranking(every, pick, [hashOf(2)])).toEqual(order)
  expect(await ranking(every, { ...pick, cap: 1080 })).toEqual(
    inEach(['720p', '480p', '1080p']),
  )
  // And the other way round once English is asked for.
  expect(await ranking(every, { ...pick, requestedAudio: 'en' })).toEqual([
    ...order.slice(4),
    ...order.slice(0, 4),
  ])
})

// An app from before #4669 picks a row marked "só em inglês" and names no
// language: what it says is the height.
test('A quality that is only in another language leads for an app that cannot say which, and not for one that can', async () => {
  const only = everyHeight.filter(({ file }) => file !== 'de-1080.mkv')
  const picked = { ...app, exactQuality: 1080, anyAudio: true }
  const hers = ['de-720.mkv', 'de-480.mkv', 'de-2160.mkv']
  expect(await ranking(only, picked)).toEqual([
    'en-1080.mkv',
    ...hers,
    'en-720.mkv',
  ])
  expect(await ranking(only, { ...picked, marksAudio: true })).toEqual([
    ...hers,
    'en-1080.mkv',
    'en-720.mkv',
  ])
})

// Of two copies of the quality she picked, the one the browser opens by itself
// goes first (#4772), and neither passes a lower one.
test('Two copies of a picked quality: the direct one before the converted one, both before any other height', async () => {
  const copies = [
    { name: '720p', title: 'Film x265 AAC 🇩🇪 👤 900', file: 'converted.mp4' },
    { name: '720p', title: 'Film x264 AAC 🇩🇪 👤 9', file: 'direct.mp4' },
    { name: '1080p', title: 'Film x264 AAC 🇩🇪 👤 99', file: 'above.mp4' },
    { name: '480p', title: 'Film x264 AAC 🇩🇪 👤 99', file: 'below.mp4' },
  ]
  const asked = {
    ...pt,
    language: 'de',
    browser: true,
    exactQuality: 720,
    capabilities: {
      video: ['H.264'],
      audio: [],
      nativeContainers: ['mp4'],
      convertLinks: true,
      skipUnplayable: true as const,
    },
  }
  const every = [0, 1, 2, 3].map(hashOf)
  for (const anyAudio of [true, undefined])
    expect(await ranking(copies, { ...asked, anyAudio }, every)).toEqual([
      'direct.mp4',
      'converted.mp4',
      'below.mp4',
      'above.mp4',
    ])
})

// With nothing left at her pick or below it, the nearest above plays (#4669).
test('Above her quality the nearest one comes first, picked for this play or kept from another', async () => {
  const above = [
    { name: '4k', title: 'Film 2160p 🇩🇪 👤 900', file: 'de-2160.mkv' },
    { name: '1080p', title: 'Film 🇬🇧 👤 900', file: 'en-1080.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 👤 9', file: 'de-1080.mkv' },
    { name: '480p', title: 'Film 🇩🇪 👤 5', file: 'de-480.mkv' },
  ]
  const kept = { ...app, exactQuality: 720 }
  const picked = { ...kept, anyAudio: true }
  const nearest = ['de-480.mkv', 'de-1080.mkv', 'de-2160.mkv', 'en-1080.mkv']
  expect(await ranking(above, picked)).toEqual(nearest)
  // The one the debrid holds does not pass it.
  expect(await ranking(above, picked, [hashOf(0)])).toEqual(nearest)
  expect(await ranking(above, { ...picked, cap: 1080 })).toEqual([
    'de-480.mkv',
    'de-1080.mkv',
    'en-1080.mkv',
  ])
  expect(await ranking(above, kept)).toEqual(nearest)
})

test('A file the device cannot play says so, once it told what it plays', async () => {
  const hevc = { name: '4k', title: 'Film 🇩🇪 👤 9', file: 'Film.x265.mkv' }
  await ranking([hevc, everyHeight[1]!], app)
  const unplayable = async (options: Parameters<typeof refreshAddon>[2]) => {
    const { choices } = await refreshAddon(film, 'quality-key', options)
    return choices?.filter((c) => c.unplayable).map((c) => c.filename)
  }
  expect(await unplayable(app)).toEqual([])
  const decodes = { ...app, capabilities: { video: ['H.264'] } }
  expect(await unplayable(decodes)).toEqual([hevc.file])
})

test('A device that says what it decodes in 10 bits gets last what is known to need more, and what nobody is sure of in its place (#5014)', async () => {
  const deep = [
    { name: '2160p', title: 'Film 🇩🇪 x265 HDR10 👤 9', file: 'hdr.mkv' },
    { name: '2160p', title: 'Film 🇩🇪 DoVi 👤 8', file: 'dolby.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 x265 10bit 👤 9', file: 'main10.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 x264 Hi10P 👤 8', file: 'hi10.mkv' },
  ]
  const sure = [
    { name: '1080p', title: 'Film 🇩🇪 x265 👤 7', file: 'unsaid.mkv' },
    // H.264 has no HDR: the name is wrong somewhere.
    { name: '1080p', title: 'Film 🇩🇪 x264 HDR 👤 6', file: 'mislabelled.mkv' },
    { name: '720p', title: 'Film 🇬🇧 x264 👤 9', file: 'english.mkv' },
  ]
  const says = (tenBits?: string[]) => ({
    ...app,
    capabilities: { video: ['H.264', 'HEVC'], tenBits },
  })
  const names = (files: typeof deep) => files.map(({ file }) => file)
  const all = [...deep, ...sure]
  const before = await ranking(all, says())
  expect(before).toEqual(names(all))
  expect(await ranking(all, says(['H.264', 'HEVC', 'DV']))).toEqual(before)
  expect(await ranking(all, says([]))).toEqual(names([...sure, ...deep]))
  // Most devices: only H.264 in 10 bits is beyond them.
  const hi10 = 'hi10.mkv'
  expect(await ranking(all, says(['HEVC']))).toEqual([
    ...before.filter((file) => file !== hi10),
    hi10,
  ])
})

test('A capability this server does not know is left out, and the others hold (#5014)', () => {
  expect(
    capabilitiesOf({ video: ['HEVC'], tenBits: ['HEVC'], later: { a: 1 } }),
  ).toEqual({ video: ['HEVC'], tenBits: ['HEVC'] })
  expect(capabilitiesOf({ video: ['HEVC'], tenBits: 'HEVC' })).toBeUndefined()
})

test('An app that knows only the ceiling gets the order it always got', async () => {
  const underFullHd = [
    'de-1080.mkv',
    'de-720.mkv',
    'de-480.mkv',
    'en-1080.mkv',
    'en-720.mkv',
  ]
  expect(await ranking(everyHeight, { ...app, cap: 1080 })).toEqual(underFullHd)
  const to4K = { ...app, cap: 2160, device: 'phone' as const }
  expect(await ranking(everyHeight, to4K, [hashOf(3)])).toEqual([
    'de-2160.mkv',
    ...underFullHd,
  ])
  expect(
    await ranking(everyHeight, { ...to4K, pickedQuality: true }, [hashOf(1)]),
  ).toEqual(['de-2160.mkv', ...underFullHd])
})

test('Among higher ones a quality takes the nearest first, in her language before another, however she came to ask', async () => {
  const above = [
    { name: '720p', title: 'Film 🇩🇪 👤 9', file: 'de-720.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 👤 9', file: 'de-1080.mkv' },
    { name: '4k', title: 'Film 2160p 🇩🇪 👤 9', file: 'de-2160.mkv' },
    { name: '480p', title: 'Film 🇬🇧 👤 9', file: 'en-480.mkv' },
  ]
  const kept = { ...app, exactQuality: 480 }
  const picked = { ...kept, anyAudio: true, marksAudio: true }
  for (const asked of [kept, picked])
    expect(await ranking(above, asked)).toEqual([
      'de-720.mkv',
      'de-1080.mkv',
      'de-2160.mkv',
      'en-480.mkv',
    ])
})

test('A quality kept from another play gives way to her language: it goes down before it plays another one', async () => {
  const kept = { ...app, exactQuality: 1080 }
  expect(await ranking(everyHeight, kept)).toEqual([
    'de-1080.mkv',
    'de-720.mkv',
    'de-480.mkv',
    'de-2160.mkv',
    'en-1080.mkv',
    'en-720.mkv',
  ])
})

test('Inside the exact quality the order is the usual one, and a file the device does not decode is no source of it', async () => {
  const streams = [
    { name: '1080p', title: 'Film 🇩🇪 x265 👤 900', file: 'hevc.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 x264 👤 90', file: 'shared.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 x264 👤 9', file: 'held.mkv' },
    { name: '720p', title: 'Film 🇩🇪 x264 👤 9', file: 'lower.mkv' },
  ]
  const picked = {
    ...app,
    exactQuality: 1080,
    anyAudio: true,
    capabilities: { video: ['H.264'] },
  }
  expect(await ranking(streams, picked, [hashOf(2)])).toEqual([
    'held.mkv',
    'shared.mkv',
    'lower.mkv',
    'hevc.mkv',
  ])
})

test('A 1080p the device cannot sustain gives way to 720p; a faster file wins a tie', async () => {
  const streams = [
    { name: '1080p', title: 'Film 🇩🇪 👤 300', file: 'slow-1080.mp4' },
    { name: '720p', title: 'Film 🇩🇪 👤 90', file: 'slower-720.mp4' },
    { name: '720p', title: 'Film 🇩🇪 👤 10', file: 'faster-720.mp4' },
  ]
  const observed = observedAt({
    0: { throughput: 200_000, peers: 8 },
    1: { throughput: 400_000 },
    2: { throughput: 1_000_000 },
  })
  expect(await ranking(streams, { ...german, observed })).toEqual([
    'faster-720.mp4',
    'slower-720.mp4',
    'slow-1080.mp4',
  ])
})

test('A browser that cannot decode HEVC ranks it behind; one that decodes Dolby audio plays it as it is', async () => {
  const streams = [
    { name: '1080p', title: 'Film 🇩🇪 x265 AAC 👤 90', file: 'hevc.mp4' },
    { name: '1080p', title: 'Film 🇩🇪 x264 DD5.1 👤 9', file: 'ac3.mp4' },
    { name: '720p', title: 'Film 🇩🇪 x264 AAC 👤 9', file: 'avc-720.mp4' },
  ]
  const phone = await ranking(streams, {
    ...german,
    capabilities: { video: ['H.264'] },
  })
  // Neither 1080p plays on it: HEVC it cannot decode, AC-3 it cannot convert.
  expect(phone[0]).toBe('avc-720.mp4')
  const desktop = await ranking(streams, {
    ...german,
    capabilities: { video: ['H.264', 'HEVC'], audio: ['AC-3'] },
  })
  expect(desktop).toEqual(['hevc.mp4', 'ac3.mp4', 'avc-720.mp4'])
})

test('A page that converts takes German Dolby in an MKV ahead of English, behind a German file it plays as it is, and never a video it cannot decode (#2764)', async () => {
  const streams = [
    { name: '1080p', title: 'Film 🇬🇧 x264 AAC 👤 90', file: 'english.mp4' },
    { name: '1080p', title: 'Film 🇩🇪 x265 AAC 👤 80', file: 'hevc.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 x264 DD+5.1 👤 70', file: 'dolby.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 x264 AAC 👤 1', file: 'plain.mp4' },
  ]
  const page = {
    ...pt,
    browser: true,
    requestedAudio: 'de',
    capabilities: {
      video: ['H.264'],
      repackage: ['mkv'],
      convertAudio: ['AC-3', 'E-AC-3'],
    },
  }
  expect(await ranking(streams, page)).toEqual([
    'plain.mp4',
    'dolby.mkv',
    'english.mp4',
    'hevc.mkv',
  ])
})

test('A page that converts HEVC takes a German file in it, behind one it plays as it is, and never HDR or 2160p (#2878)', async () => {
  const streams = [
    { name: '1080p', title: 'Film 🇬🇧 x264 AAC 👤 90', file: 'english.mp4' },
    { name: '1080p', title: 'Film 🇩🇪 x265 AAC 👤 80', file: 'hevc.mkv' },
    { name: '4k', title: 'Film 2160p 🇩🇪 x265 AAC 👤 70', file: 'uhd.mkv' },
    { name: '1080p', title: 'Film HDR10 🇩🇪 x265 👤 60', file: 'hdr.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 x264 AAC 👤 1', file: 'plain.mp4' },
  ]
  const page = {
    ...pt,
    browser: true,
    requestedAudio: 'de',
    capabilities: {
      video: ['H.264'],
      repackage: ['mkv'],
      convertVideo: ['HEVC'],
    },
  }
  expect((await ranking(streams, page)).slice(0, 3)).toEqual([
    'plain.mp4',
    'hevc.mkv',
    'english.mp4',
  ])
  const { choices } = await refreshAddon(film, 'quality-key', page)
  const hevc = choices?.find((c) => c.filename === 'hevc.mkv')
  expect(hevc && playsAsItIs(hevc, page.capabilities)).toBe(false)
})

test('A page that converts HDR takes a German file in HDR10, and never one that names only Dolby Vision or runs in 2160p (#3138)', async () => {
  const streams = [
    { name: '1080p', title: 'Film 🇬🇧 x264 AAC 👤 90', file: 'english.mp4' },
    { name: '4k', title: 'Film 2160p HDR10 🇩🇪 x265 👤 80', file: 'uhd.mkv' },
    { name: '1080p', title: 'Film DV 🇩🇪 x265 AAC 👤 70', file: 'dv.mkv' },
    { name: '1080p', title: 'Film DV HDR10 🇩🇪 x265 👤 60', file: 'hdr.mkv' },
  ]
  const page = {
    ...pt,
    browser: true,
    requestedAudio: 'de',
    capabilities: {
      video: ['H.264'],
      repackage: ['mkv'],
      convertVideo: ['HEVC', 'HDR'],
    },
  }
  expect((await ranking(streams, page)).slice(0, 2)).toEqual([
    'hdr.mkv',
    'english.mp4',
  ])
})

/** German releases that name only Dolby Vision, beside an English one. */
const dolbyVision = [
  { name: '1080p', title: 'Film 🇬🇧 x264 AAC 👤 90', file: 'english.mp4' },
  { name: '1080p', title: 'Film DV 🇩🇪 x265 AAC 👤 70', file: 'dv.mkv' },
  { name: '4k', title: 'Film 2160p DV 🇩🇪 x265 👤 60', file: 'uhd.mkv' },
]

const askingGerman = (capabilities: Capabilities) => ({
  ...pt,
  browser: true,
  requestedAudio: 'de',
  capabilities: { repackage: ['mkv'], ...capabilities },
})

test('A release that names only Dolby Vision plays for a page that says it shows it, up to 1080p, with its own HEVC decoder or without (#3160)', async () => {
  for (const capabilities of [
    { video: ['H.264'], convertVideo: ['HEVC', 'HDR', 'DV'] },
    { video: ['H.264', 'HEVC'], convertVideo: ['HDR', 'DV'] },
  ])
    expect(await ranking(dolbyVision, askingGerman(capabilities))).toEqual([
      'dv.mkv',
      'english.mp4',
      'uhd.mkv',
    ])
})

test('A browser that decodes HEVC takes a release that names only Dolby Vision, a link too, just when it decodes that (#3160)', async () => {
  const decoding = {
    video: ['H.264', 'HEVC'],
    convertVideo: ['HDR'],
    convertLinks: true,
  }
  const page = askingGerman(decoding)
  // The Motor's remux changes no colours either.
  for (const options of [page, { ...page, remux: true }])
    expect((await ranking(dolbyVision, options))[0]).toBe('english.mp4')
  const own = { ...decoding, video: ['H.264', 'HEVC', 'DV'] }
  expect(await ranking(dolbyVision, askingGerman(own))).toEqual([
    'uhd.mkv',
    'dv.mkv',
    'english.mp4',
  ])
})

test('The page reads an MP4 that names Dolby Vision before the browser plays it (#3160)', async () => {
  const video = ['H.264', 'HEVC']
  stub({
    torrentio: () =>
      Response.json({
        streams: [
          {
            name: '1080p',
            title: 'Film DV HDR10 x265 AAC',
            infoHash: hashOf(1),
            behaviorHints: { filename: 'dv.mp4' },
          },
        ],
      }),
    mediafusion: () => Response.json({ streams: [] }),
  })
  const { choices } = await refreshAddon(
    film,
    'quality-key',
    askingGerman({ video }),
  )
  expect(playsAsItIs(choices![0]!, { video })).toBe(false)
  expect(playsAsItIs(choices![0]!, { video: [...video, 'DV'] })).toBe(true)
})

test('A page that plays the converted version takes a German link in any codec ahead of English, behind one it plays as it is (#2879)', async () => {
  const streams = [
    { name: '1080p', title: 'Film 🇬🇧 x264 AAC 👤 90', file: 'english.mp4' },
    { name: '1080p', title: 'Film HDR10 🇩🇪 x265 DTS 👤 60', file: 'dts.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 x264 AAC 👤 1', file: 'plain.mp4' },
  ]
  const page = {
    ...pt,
    browser: true,
    requestedAudio: 'de',
    capabilities: { video: ['H.264'], convertLinks: true },
  }
  expect(await ranking(streams, page)).toEqual([
    'plain.mp4',
    'dts.mkv',
    'english.mp4',
  ])
})

/** A German title on the site: a 4K file and a 1080p one that only the
 * converter opens, one with two languages, and two the browser opens alone. */
const converterFiles = [
  { name: '4K', title: 'Film 🇩🇪 x265 DTS 👤 90', file: 'uhd.mkv' },
  { name: '1080p', title: 'Film 🇩🇪 x265 DTS 👤 60', file: 'dts.mkv' },
  { name: '1080p', title: 'Film 🇩🇪 / 🇬🇧 x264 AAC 👤 50', file: 'two.mp4' },
  { name: '1080p', title: 'Film 🇩🇪 x264 AAC 👤 1', file: 'plain.mp4' },
  { name: '720p', title: 'Film 🇩🇪 x264 AAC 👤 1', file: 'small.mp4' },
  { name: '1080p', title: 'Film 🇬🇧 x264 AAC 👤 99', file: 'english.mp4' },
]
const converterPage = {
  ...pt,
  browser: true,
  requestedAudio: 'de',
  capabilities: { video: ['H.264'], convertLinks: true },
}

test('At equal quality a page prefers direct, then repackaging, then transcoding (#5608)', async () => {
  const files = [
    { name: '1080p', title: 'Film German x265 AAC ?? 99', file: 'video.mp4' },
    { name: '1080p', title: 'Film German x264 DTS ?? 60', file: 'audio.mkv' },
    { name: '1080p', title: 'Film German x264 AAC ?? 9', file: 'copy.mkv' },
    { name: '1080p', title: 'Film German x264 AAC ?? 1', file: 'plain.mp4' },
  ]
  const page = {
    ...german,
    capabilities: {
      video: ['H.264'],
      convertVideo: ['HEVC'],
      convertAudio: ['DTS'],
      repackage: ['mkv'],
      extension: true,
      skipUnplayable: true as const,
    },
  }
  expect(await ranking(files, page)).toEqual([
    'plain.mp4',
    'copy.mkv',
    'video.mp4',
    'audio.mkv',
  ])
})

test('The Motor keeps conversion for unsupported audio behind a container copy (#5608)', async () => {
  const files = [
    { name: '1080p', title: 'Film German x264 DTS ?? 99', file: 'audio.mkv' },
    { name: '1080p', title: 'Film German x264 AAC ?? 9', file: 'copy.mkv' },
    { name: '1080p', title: 'Film German x264 AAC ?? 1', file: 'plain.mp4' },
  ]
  const motor = {
    ...pt,
    requestedAudio: 'de',
    motor: true,
    remux: true,
    capabilities: { video: ['H.264'], skipUnplayable: true as const },
  }
  expect(await ranking(files, motor)).toEqual([
    'plain.mp4',
    'copy.mkv',
    'audio.mkv',
  ])
})

test('A browser needing the converter to select a track prefers a single original track (#5608)', async () => {
  const page = {
    ...converterPage,
    capabilities: {
      ...converterPage.capabilities,
      skipUnplayable: true as const,
    },
  }
  const files = converterFiles.slice(1, 4)
  for (const converterDown of [false, true])
    expect(await ranking(files, { ...page, converterDown })).toEqual([
      'plain.mp4',
      'two.mp4',
      'dts.mkv',
    ])
})

test('With the converter down, what the browser opens alone leads, and what needs it stays, last of its language (#4917)', async () => {
  expect(await ranking(converterFiles, converterPage)).toEqual([
    'uhd.mkv',
    'two.mp4',
    'plain.mp4',
    'dts.mkv',
    'small.mp4',
    'english.mp4',
  ])
  expect(
    await ranking(converterFiles, { ...converterPage, converterDown: true }),
  ).toEqual([
    'plain.mp4',
    'small.mp4',
    // The browser opens it, in a language nobody knows.
    'two.mp4',
    'uhd.mkv',
    'dts.mkv',
    'english.mp4',
  ])
})

test('A file the converter failed goes last of its language, and one the browser opens is not moved (#4918)', async () => {
  const failed = (...names: string[]) => ({
    ...converterPage,
    converterFailed: ({ filename = '' }: { filename?: string }) =>
      names.includes(filename),
  })
  const order = await ranking(converterFiles, converterPage)
  expect(await ranking(converterFiles, failed('uhd.mkv'))).toEqual([
    'two.mp4',
    'plain.mp4',
    'dts.mkv',
    'small.mp4',
    'uhd.mkv',
    'english.mp4',
  ])
  expect(await ranking(converterFiles, failed('plain.mp4'))).toEqual(order)
  expect(
    await ranking(converterFiles, { ...failed('uhd.mkv'), motor: true }),
  ).toEqual(await ranking(converterFiles, { ...converterPage, motor: true }))
})

test('With the converter down, a quality picked by hand still leads (#4917)', async () => {
  const down = { ...converterPage, converterDown: true }
  expect(
    (await ranking(converterFiles, { ...down, exactQuality: 2160 }))[0],
  ).toBe('uhd.mkv')
  // Among files of the height she picked, the one that opens alone.
  const picked = await ranking(converterFiles, { ...down, exactQuality: 1080 })
  expect(picked.slice(0, 3)).toEqual(['plain.mp4', 'two.mp4', 'dts.mkv'])
  expect(
    (await ranking(converterFiles, { ...down, pickedQuality: true }))[0],
  ).toBe('uhd.mkv')
})

test('Who does not use the converter keeps the order while it is down (#4917)', async () => {
  const { capabilities } = converterPage
  const others = {
    motor: { motor: true, remux: true },
    remux: { remux: true },
    extension: { capabilities: { ...capabilities, extension: true } },
    app: { browser: false, capabilities: { video: ['H.264', 'HEVC'] } },
  }
  for (const [name, does] of Object.entries(others)) {
    const asked = { ...converterPage, ...does }
    expect([
      name,
      await ranking(converterFiles, { ...asked, converterDown: true }),
    ]).toEqual([name, await ranking(converterFiles, asked)])
  }
})

test('Cast prefers a direct file even with a healthy converter, respecting quality and voice (#5496)', async () => {
  const cast = {
    ...pt,
    requestedAudio: 'de',
    browser: true,
    capabilities: {
      video: ['H.264'],
      convertLinks: true,
      skipUnplayable: true as const,
      cast: true as const,
    },
  }
  const files = [
    { name: '1080p', title: 'Film 🇩🇪 x265 DTS 👤 60', file: 'dts.mkv' },
    { name: '720p', title: 'Film 🇩🇪 x264 AAC 2.0 👤 1', file: 'small.mp4' },
  ]
  expect(await ranking(files, cast)).toEqual(['small.mp4', 'dts.mkv'])
  expect(await ranking(files, { ...cast, pickedQuality: true })).toEqual([
    'dts.mkv',
    'small.mp4',
  ])
  forgetAddonAnswers()
  const english = { ...files[1]!, title: 'Film 🇬🇧 x264 AAC 2.0 👤 1' }
  expect(await ranking([files[0]!, english], cast)).toEqual([
    'dts.mkv',
    'small.mp4',
  ])
  forgetAddonAnswers()
  expect(await ranking(files, { ...cast, converterDown: true })).toEqual([
    'small.mp4',
    'dts.mkv',
  ])
})

test('Beside the Motor, a link plays whatever its container, and a torrent only as the page opens it (#2763)', async () => {
  const streams = [
    { name: '1080p', title: 'Film 🇩🇪 x264 DTS 👤 50', file: 'dts.mkv' },
    { name: '720p', title: 'Film 🇩🇪 x264 AAC 👤 9', file: 'avc.mp4' },
  ]
  const motor = {
    ...pt,
    requestedAudio: 'de',
    motor: true,
    torrents: true,
    independent: () => true,
    capabilities: { video: ['H.264'] },
  }
  const remuxing = { ...motor, remux: true }
  expect(await ranking(streams, remuxing)).toEqual(['dts.mkv', 'avc.mp4'])
  const { choices } = await refreshAddon(film, 'quality-key', remuxing)
  // The link goes through the remux; the MP4 plays from its peers.
  expect(choices?.map((c) => c.route)).toEqual([undefined, 'torrent'])
  // Without ffmpeg beside it, the file the page opens leads.
  expect(await ranking(streams, motor)).toEqual(['avc.mp4', 'dts.mkv'])
})

test('The Android player ranks by the codecs it decodes, never by the container (#2664)', async () => {
  const streams = [
    { name: '1080p', title: 'Film 🇩🇪 x265 AAC 👤 90', file: 'hevc.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 x264 DTS 👤 50', file: 'dts.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 x264 DD5.1 👤 20', file: 'ac3.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 x264 AAC 👤 9', file: 'avc.mkv' },
  ]
  const native = { ...pt, requestedAudio: 'de' }
  // Without capabilities, every file plays as it is: the seeds decide.
  expect(await ranking(streams, native)).toEqual([
    'hevc.mkv',
    'dts.mkv',
    'ac3.mkv',
    'avc.mkv',
  ])
  // A TV without HEVC and DTS decoders plays the AC-3 and AAC MKVs first.
  const tv = { ...native, capabilities: { video: ['H.264'], audio: ['AC-3'] } }
  expect(await ranking(streams, tv)).toEqual([
    'ac3.mkv',
    'avc.mkv',
    'hevc.mkv',
    'dts.mkv',
  ])
  // Its own torrent engine ranks the same way.
  stub({
    torrentio: () =>
      Response.json({
        streams: streams.map(({ name, title, file }, i) => ({
          name,
          title,
          infoHash: hashOf(i),
          behaviorHints: { filename: file },
        })),
      }),
  })
  const own = await torrentSources(film, { ...tv, torrents: true }, [
    stremioAddon('torrentio', 'https://torrentio.test/'),
  ])
  expect(own.choices?.map((c) => c.filename)).toEqual([
    'ac3.mkv',
    'avc.mkv',
    'hevc.mkv',
    'dts.mkv',
  ])
})

// Anonymous aggregates break the remaining ties (#2576).
/** The order on a Casa with Real-Debrid when Torrentio and Brazuca each list
 * their own streams, by file name. */
async function acrossAddons(
  streams: Partial<Record<'torrentio' | 'brazuca', Listed[]>>,
  options: Parameters<typeof refreshAddon>[2],
) {
  forgetAddonAnswers()
  let hash = 0
  const listing = (listed: Listed[] = []) =>
    Response.json({
      streams: listed.map(({ name, title, file }) => ({
        name,
        title,
        infoHash: hashOf(hash++),
        behaviorHints: { filename: file },
      })),
    })
  stub({
    torrentio: () => listing(streams.torrentio),
    brazuca: () => listing(streams.brazuca),
    mediafusion: () => Response.json({ streams: [] }),
  })
  const listed = await refreshAddon(film, 'history-key', options)
  if (!listed.choices) throw new Error(JSON.stringify(listed))
  return listed.choices.map((c) => c.filename)
}
/** Brazuca's files played 19 times in 20 on phones on mobile data, and
 * Torrentio's 10 in 20. */
function brazucaPlaysBetter() {
  const aggregates = playbackAggregates()
  const context = { device: 'phone', network: 'cellular' } as const
  for (const [provider, played] of [
    ['torrentio', 10],
    ['brazuca', 19],
  ] as const)
    for (let i = 0; i < 20; i++)
      aggregates.record({
        provider,
        route: 'debrid',
        context,
        played: i < played,
        firstFrame: i < played ? 2000 : undefined,
      })
  return (route: 'debrid' | 'torrent') => aggregates.standing(context, route)
}
const twin = (file: string) => ({
  name: '1080p',
  title: 'Film 🇩🇪 👤 40',
  file,
})

test('Between equivalent sources, the provider that played more often on comparable phones comes first, in either listing order', async () => {
  const history = brazucaPlaysBetter()
  const listed = { torrentio: [twin('t.mp4')], brazuca: [twin('b.mp4')] }
  // Without aggregates, the addons' order.
  expect(await acrossAddons(listed, german)).toEqual(['t.mp4', 'b.mp4'])
  expect(await acrossAddons(listed, { ...german, history })).toEqual([
    'b.mp4',
    't.mp4',
  ])
  const reversed = { torrentio: [twin('b.mp4')], brazuca: [twin('t.mp4')] }
  expect(await acrossAddons(reversed, { ...german, history })).toEqual([
    't.mp4',
    'b.mp4',
  ])
})

test('A better history never beats language, what plays on the device, sustainability or quality', async () => {
  const history = brazucaPlaysBetter()
  const brazuca = [
    { name: '1080p', title: 'Film 🇬🇧 👤 900', file: 'english.mp4' },
    { name: '1080p', title: 'Film 🇩🇪 👤 900', file: 'unplayable.mkv' },
    { name: '1080p', title: 'Film 🇩🇪 👤 900', file: 'slow.mp4' },
    { name: '720p', title: 'Film 🇩🇪 👤 900', file: 'lower.mp4' },
  ]
  const slow = observedAt({ 3: { throughput: 100_000 } })
  const order = await acrossAddons(
    { torrentio: [twin('best.mp4')], brazuca },
    { ...german, history, observed: slow },
  )
  expect(order[0]).toBe('best.mp4')
  expect(order.indexOf('lower.mp4')).toBeLessThan(order.indexOf('slow.mp4'))
})

test('Without aggregates, or when reading them fails, ties keep the addons order', async () => {
  const listed = { torrentio: [twin('t.mp4')], brazuca: [twin('b.mp4')] }
  const failing = () => {
    throw new Error('aggregates unavailable')
  }
  expect(await acrossAddons(listed, { ...german, history: failing })).toEqual([
    't.mp4',
    'b.mp4',
  ])
  const sparse = playbackAggregates()
  const context = { device: 'phone', network: 'cellular' } as const
  for (let i = 0; i < 5; i++)
    sparse.record({
      provider: 'brazuca',
      route: 'debrid',
      context,
      played: true,
      firstFrame: 900,
    })
  expect(
    await acrossAddons(listed, {
      ...german,
      history: (route) => sparse.standing(context, route),
    }),
  ).toEqual(['t.mp4', 'b.mp4'])
})

// Independent sources beside the Casa's debrid (#2578).
/** Torrentio and Brazuca on each route: on `better`, Brazuca's and
 * Torrentio's files played 19 times in 20; on the other, 8. */
function routeHistory(better: 'debrid' | 'torrent', only?: 'debrid') {
  const aggregates = playbackAggregates()
  const context = { device: 'phone', network: 'cellular' } as const
  for (const route of ['debrid', 'torrent'] as const) {
    if (only && route !== only) continue
    const played = route === better ? 19 : 8
    for (const provider of ['torrentio', 'brazuca'])
      for (let i = 0; i < 20; i++)
        aggregates.record({
          provider,
          route,
          context,
          played: i < played,
          firstFrame: i < played ? 2000 : undefined,
        })
  }
  return (route: 'debrid' | 'torrent') => aggregates.standing(context, route)
}
/** Each listed file and the route it ranks by. */
async function routes(
  options: Parameters<typeof refreshAddon>[2],
  held: string[] = [],
) {
  forgetAddonAnswers()
  stub(
    {
      torrentio: () =>
        Response.json({
          streams: [twin('t.mp4')].map(({ name, title, file }) => ({
            name,
            title,
            infoHash: hashOf(0),
            behaviorHints: { filename: file },
          })),
        }),
      mediafusion: () => Response.json({ streams: [] }),
    },
    held,
  )
  const listed = await refreshAddon(film, 'route-key', options)
  if (!listed.choices) throw new Error(JSON.stringify(listed))
  return listed.choices.map((c) => [c.filename, c.route ?? 'debrid'])
}

test('A file the device also plays itself goes by the route that played better on comparable devices, and only when both routes have plays (#2578)', async () => {
  const itself = { ...german, independent: () => true }
  // Its own peers played better: the device gets them.
  expect(await routes({ ...itself, history: routeHistory('torrent') })).toEqual(
    [['t.mp4', 'torrent']],
  )
  // The debrid played better, or the device cannot play it itself.
  expect(await routes({ ...itself, history: routeHistory('debrid') })).toEqual([
    ['t.mp4', 'debrid'],
  ])
  expect(await routes({ ...german, history: routeHistory('torrent') })).toEqual(
    [['t.mp4', 'debrid']],
  )
  // A route nobody played is not worse than one with plays, and no route
  // wins a tie by itself (#2567): only what Real-Debrid already holds breaks
  // it; else the device's own peers, which need nothing fetched first.
  const debridOnly = routeHistory('debrid', 'debrid')
  expect(await routes({ ...itself, history: debridOnly })).toEqual([
    ['t.mp4', 'torrent'],
  ])
  expect(await routes(itself)).toEqual([['t.mp4', 'torrent']])
  expect(await routes(itself, [hashOf(0)])).toEqual([['t.mp4', 'debrid']])
})

// At the exact quality she picked, what the debrid holds leads (#4807).
/** The app, where torrents play better than what the debrid opens: a tie-break
 * that came before what is held. */
const torrentsPlayBetter = () => ({
  ...app,
  history: routeHistory('torrent'),
})
const atHeight = (height: number) => [
  { name: `${height}p`, title: 'Film 🇩🇪 👤 900', file: 'shared.mkv' },
  { name: `${height}p`, title: 'Film 🇩🇪 👤 1', file: 'held.mkv' },
]

test.each([360, 480, 576, 720, 1080, 2160])(
  'At the exact %ip she picked or the title keeps, the file the debrid holds leads a torrent with more seeds (#4807)',
  async (exactQuality) => {
    const kept = { ...torrentsPlayBetter(), exactQuality }
    for (const asked of [kept, { ...kept, anyAudio: true }])
      expect(await ranking(atHeight(exactQuality), asked, [hashOf(1)])).toEqual(
        ['held.mkv', 'shared.mkv'],
      )
  },
)

test.each<[string, Partial<Listed>, object]>([
  ['in another language', { title: 'Film 🇬🇧 👤 1' }, {}],
  ['whose listing names no language', { title: 'Film 👤 1' }, {}],
  ['that only says "Multi"', { title: 'Film Multi 👤 1' }, {}],
  ['of another quality', { name: '480p' }, {}],
  [
    'the device does not play',
    { title: 'Film 🇩🇪 x265 👤 1' },
    { capabilities: { video: ['H.264'] } },
  ],
  [
    'the device saw fail to keep up',
    {},
    { observed: observedAt({ 1: { throughput: 100_000 } }) },
  ],
])(
  'At the exact quality she picked, a held file %s does not gain the lead (#4807)',
  async (_, about, more) => {
    const [shared, held] = atHeight(720)
    const picked = { ...torrentsPlayBetter(), exactQuality: 720, ...more }
    const order = await ranking([shared!, { ...held!, ...about }], picked, [
      hashOf(1),
    ])
    expect(order).toEqual(['shared.mkv', 'held.mkv'])
  },
)

test('At the exact quality she picked, a held "Dual" that names her language leads too (#4807)', async () => {
  const [shared, held] = atHeight(720)
  const dual = { ...held!, title: 'Film Dual 🇩🇪 👤 1' }
  const picked = { ...torrentsPlayBetter(), exactQuality: 720 }
  expect(await ranking([shared!, dual], picked, [hashOf(1)])).toEqual([
    'held.mkv',
    'shared.mkv',
  ])
})

test.each([
  ['en', '🇬🇧', ['held.mkv', 'shared.mkv']],
  ['pt-BR', '🇧🇷', ['shared.mkv', 'held.mkv']],
])(
  'At the exact quality she picked, with %s asked for, a held file that names no language passes only for English (#4807)',
  async (requestedAudio, flag, order) => {
    const [shared, held] = atHeight(720)
    const files = [
      { ...shared!, title: `Film ${flag} 👤 900` },
      { ...held!, title: 'Film 👤 1' },
    ]
    const picked = {
      ...torrentsPlayBetter(),
      requestedAudio,
      exactQuality: 720,
    }
    expect(await ranking(files, picked, [hashOf(1)])).toEqual(order)
  },
)

test('Without an exact quality, a held file leads no more than it did (#4807)', async () => {
  const automatic = torrentsPlayBetter()
  const order = ['shared.mkv', 'held.mkv']
  expect(await ranking(atHeight(720), automatic, [hashOf(1)])).toEqual(order)
  const upTo4K = { ...automatic, cap: 2160, pickedQuality: true }
  expect(await ranking(atHeight(2160), upTo4K, [hashOf(1)])).toEqual(order)
})

test('In a browser, the held file of the exact quality leads one the device already received, which leads without it (#4807)', async () => {
  const observed = observedAt({ 0: { throughput: 9_000_000, peers: 9 } })
  const browser = { ...german, capabilities: { repackage: ['mkv'] }, observed }
  const received = ['shared.mkv', 'held.mkv']
  expect(await ranking(atHeight(720), browser, [hashOf(1)])).toEqual(received)
  expect(
    await ranking(atHeight(720), { ...browser, exactQuality: 720 }, [
      hashOf(1),
    ]),
  ).toEqual(received.toReversed())
})

/** Real-Debrid lists one file of `hash` and never finishes fetching it. */
function stillFetching(hash: string) {
  const addon = stremioAddon('torrentio', 'https://torrentio.example/', {})
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    if (url.host === 'torrentio.example')
      return Response.json({
        streams: [{ name: '1080p', infoHash: hash, title: 'Film 🇧🇷' }],
      })
    if (url.pathname.endsWith('/torrents')) return Response.json([])
    if (url.pathname.endsWith('/addMagnet')) return Response.json({ id: 'P1' })
    return Response.json({
      status: 'downloading',
      files: [{ id: 1, path: '/film.mp4', selected: 1 }],
      links: [],
    })
  })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  onTestFinished(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })
  return addon
}

test('While Real-Debrid still fetches a file, a device that plays it itself gets it from its peers; another waits (#2578)', async () => {
  const hash = 'e'.repeat(40)
  const step = { ...pt, step: true, failedFiles: new Set<string>() }
  const play = async (options: Parameters<typeof resolveAddon>[2]) => {
    let settled = false
    const resolved = resolveAddon(film, 'fetching', options, allow, [
      stillFetching(hash),
    ]).finally(() => {
      settled = true
    })
    // The clock moves only once the resolver waits on it between two checks
    // of the job: never ahead of the work in between.
    while (!settled) {
      await vi.waitFor(() => {
        if (!settled && vi.getTimerCount() === 0) throw new Error('working')
      })
      await vi.runOnlyPendingTimersAsync()
    }
    return resolved
  }
  expect(await play({ ...step, independent: () => true })).toMatchObject({
    independent: { hash, next: 1 },
    next: 1,
    remaining: 0,
  })
  expect(await play(step)).toMatchObject({
    advance: { next: 1, reason: 'preparing' },
  })
})

/** Runs the play while its waits pass at once. */
async function withoutWaiting<T>(play: () => Promise<T>) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  let done = false
  const playing = play().finally(() => (done = true))
  while (!done) await vi.advanceTimersByTimeAsync(1000)
  return playing
}

function magnetAnswers(answer: (call: number) => Response | undefined) {
  const asked = stub()
  const base = globalThis.fetch
  let calls = 0
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) =>
    input.endsWith('/addMagnet')
      ? (answer(++calls) ?? base(input, init))
      : base(input, init),
  )
  return { asked, calls: () => calls }
}
const limited = () => Response.json({ error_code: 34 }, { status: 429 })

test('A rate limit waits and opens the same file (#2697)', async () => {
  const { calls } = magnetAnswers((n) => (n < 3 ? limited() : undefined))
  const opened = await withoutWaiting(() =>
    resolveAddon(film, 'limited', pt, allow),
  )
  expect(opened).toMatchObject({ next: 1, skipped: 0 })
  expect(calls()).toBe(3)
})

test('A rate limit that does not pass ends the play as an outage (#2697)', async () => {
  const { calls } = magnetAnswers(limited)
  expect(
    await withoutWaiting(() => resolveAddon(film, 'limited-on', pt, allow)),
  ).toMatchObject({ error: 'provider_unavailable', upstreamStatus: 429 })
  expect(calls()).toBe(4)
})

test('A play cancelled during the wait asks nothing more (#2697)', async () => {
  const controller = new AbortController()
  const { calls } = magnetAnswers(() => {
    controller.abort()
    return limited()
  })
  const options = { ...pt, signal: controller.signal }
  await resolveAddon(film, 'limited-off', options, allow)
  expect(calls()).toBe(1)
})

test('The next play skips a torrent Real-Debrid refused, for that account only (#2697)', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  const { calls } = magnetAnswers((n) =>
    n === 1 ? Response.json({ error_code: 35 }, { status: 451 }) : undefined,
  )
  const step = () => ({ ...pt, step: true, failedFiles: new Set<string>() })
  const first = await resolveAddon(film, 'refused', step(), allow)
  expect(first).toMatchObject({ advance: { reason: 'file_restricted' } })
  const refused = first instanceof Response ? undefined : first.advance?.fileId
  const again = await resolveAddon(film, 'refused', step(), allow)
  expect(again).toMatchObject({ next: 1, url: expect.any(String) })
  expect(again).not.toMatchObject({ fileId: refused })
  expect(calls()).toBe(2)
  expect(await resolveAddon(film, 'another', step(), allow)).toMatchObject({
    next: 1,
    fileId: refused,
  })
  expect(calls()).toBe(3)
})

test('A magnet rejected with file_not_found (add/rejected) is cached per account and skipped on openBeside/openCached until TTL expires (#4049)', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  vi.useFakeTimers({ toFake: ['Date'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const { calls } = magnetAnswers((n) =>
    n === 1 ? Response.json({ error_code: 24 }, { status: 404 }) : undefined,
  )
  const [asked] = (await torrentSources(film, pt)).choices ?? []
  // The device asks for the very file it gets by its own peers.
  const beside = () => ({
    ...pt,
    readyDebrid: true,
    manual: true,
    expectedFile: playbackFile(asked!),
  })
  const first = await resolveAddon(film, 'rejected-404', beside(), allow)
  expect(first).toMatchObject({
    error: 'no_source',
    diagnostic: 'add/rejected',
  })
  expect(calls()).toBe(1)

  // Subsequent openBeside for the same account skips Real-Debrid and keeps no_source.
  const again = await resolveAddon(film, 'rejected-404', beside(), allow)
  expect(again).toMatchObject({
    error: 'no_source',
    diagnostic: 'add/rejected',
  })
  expect(calls()).toBe(1)

  // A different account is not affected by the cached refusal.
  expect(await resolveAddon(film, 'other-404', beside(), allow)).toMatchObject({
    next: 1,
  })
  expect(calls()).toBe(2)

  // After the 6-hour refusal TTL expires, the original account tries again.
  vi.setSystemTime(Date.now() + 6 * 60 * 60_000)
  expect(
    await resolveAddon(film, 'rejected-404', beside(), allow),
  ).toMatchObject({ next: 1 })
  expect(calls()).toBe(3)
})

test('Transient network failures and account-level errors are not cached as file refusals (#4049)', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  vi.useFakeTimers({ toFake: ['Date'] })
  onTestFinished(() => {
    vi.useRealTimers()
  })
  const beside = () => ({ ...pt, readyDebrid: true })

  // Transient network failure (TypeError -> add/transport account_down)
  const net = magnetAnswers((n) => {
    if (n === 1) throw new TypeError('network down')
    return undefined
  })
  expect(
    await resolveAddon(film, 'transient-net', beside(), allow),
  ).toMatchObject({ error: 'provider_unavailable' })
  expect(net.calls()).toBe(1)
  // After the 1-minute key rest (well inside the 6-hour refusal TTL), the hash is retried.
  vi.setSystemTime(Date.now() + 2 * 60_000)
  expect(
    await resolveAddon(film, 'transient-net', beside(), allow),
  ).toMatchObject({ next: 1 })
  expect(net.calls()).toBe(2)

  // Account-level error (HTTP 401 -> account_refused)
  const auth = magnetAnswers((n) =>
    n === 1 ? Response.json({ error_code: 8 }, { status: 401 }) : undefined,
  )
  expect(
    await resolveAddon(film, 'transient-auth', beside(), allow),
  ).toMatchObject({ error: 'invalid_key' })
  expect(auth.calls()).toBe(1)
  // After the 15-minute key rest (well inside the 6-hour refusal TTL), the hash is retried.
  vi.setSystemTime(Date.now() + 16 * 60_000)
  expect(
    await resolveAddon(film, 'transient-auth', beside(), allow),
  ).toMatchObject({ next: 1 })
  expect(auth.calls()).toBe(2)
})

test('An alternative named by its file opens after the ranking moved it (#2696)', async () => {
  const hashes = ['a', 'b', 'c'].map((c) => c.repeat(40))
  const addon = {
    name: 'moved',
    streams: async () =>
      hashes.map((hash) => ({ hash, audio: ['de'], addons: ['moved'] })),
  }
  stub()
  const device = { ...pt, torrents: true, independent: () => true }
  const listed = await torrentSources(film, device, [addon])
  const [dead, second] = listed.choices!
  const expectedFile = playbackFile(second!)
  // No peer answered for the first file: it ranks last, and the rest move up.
  const alternative = {
    ...device,
    manual: true,
    expectedFile,
    failedFiles: new Set([playbackFile(dead!)]),
    observed: new Map([[playbackFile(dead!), { peers: 0 }]]),
  }
  const from = second!.next - 1
  const opened = await resolveAddon(
    { ...film, from },
    'moved',
    alternative,
    allow,
    [addon],
  )
  expect(opened).toMatchObject({ next: 1, independent: { hash: second!.hash } })
  // A file no longer listed is still refused, whatever holds its place.
  expect(
    await resolveAddon(
      { ...film, from },
      'moved',
      { ...alternative, expectedFile: 'f'.repeat(64) },
      allow,
      [addon],
    ),
  ).toMatchObject({ error: 'no_source' })
})

// A true tie is of one language and one height (#4929, #4669).
test('a slow open moves a file of a picked quality behind its twin alone, never behind another language or height', async () => {
  const names = ['1080.German', '1080.English', '720.German', '720.English']
  const streams = names.flatMap((name, at) => {
    const [height, language] = name.split('.')
    return ['1', '2'].map((copy) => ({
      name: `Torrentio ${height}p`,
      title: `Film.2021.${height}p.H264.AAC.${language}.mp4`,
      infoHash: (at * 2 + Number(copy)).toString(16).repeat(40),
      fileIdx: 1,
      behaviorHints: {
        filename: `Film.2021.${height}p.H264.AAC.${language}.mp4`,
      },
      id: `${name}.${copy}`,
    }))
  })
  const idOf = new Map(streams.map(({ infoHash, id }) => [infoHash, id]))
  const files = new Map(
    streams.map(({ infoHash, id }) => [
      id,
      playbackFile({ hash: infoHash, index: 1 }),
    ]),
  )
  async function listed(slow?: string, gone: string[] = []) {
    stub(
      { torrentio: () => Response.json({ streams }) },
      streams.map(({ infoHash }) => infoHash),
    )
    const resolved = await resolveAddon(
      film,
      'fake-key',
      {
        language: 'de',
        browser: true,
        device: 'tv',
        capabilities: {
          video: ['H.264'],
          audio: [],
          nativeContainers: ['mp4'],
          cast: true,
        },
        exactQuality: 1080,
        anyAudio: true,
        marksAudio: true,
        failedFiles: new Set(gone.map((id) => files.get(id)!)),
        observed: slow
          ? new Map([[files.get(slow)!, { opened: 'slow' as const }]])
          : undefined,
      },
      allow,
      [stremioAddon('torrentio', 'https://torrentio.test/')],
    )
    if (resolved instanceof Response || !('url' in resolved))
      throw new Error(JSON.stringify(resolved))
    return {
      order: resolved.choices!.map(({ hash }) => idOf.get(hash)!),
      opens: [...files].find(([, id]) => id === resolved.fileId)?.[0],
    }
  }
  const { order: usual } = await listed()
  expect(usual.map((id) => id.slice(0, -2))).toEqual([
    '1080.German',
    '1080.German',
    '720.German',
    '720.German',
    '1080.English',
    '1080.English',
    '720.English',
    '720.English',
  ])
  for (const [at, slow] of usual.entries()) {
    const { order } = await listed(slow)
    const swapped = [...usual]
    // The second of two is before another quality or language, and stays.
    if (at % 2 === 0) [swapped[at], swapped[at + 1]] = [usual[at + 1]!, slow]
    expect(order).toEqual(swapped)
  }
  // Nor does the twin have another turn for it.
  const [first, twin] = usual as [string, string]
  expect((await listed(first)).opens).toBe(twin)
  expect((await listed(first, [twin])).opens).toBe(first)
  expect((await listed(first, [first, twin])).opens).toBe(usual[2])
})

test.each([
  { ambiguousAudio: true, seasons: [5] },
  { ambiguousAudio: false, seasons: [5, 2] },
])(
  'Mapped playback requests authorization before inspecting a possible original (multi=$ambiguousAudio)',
  async ({ ambiguousAudio, seasons }) => {
    const asked = stub()
    const denied = new Response(null, { status: 403 })
    const lookups: unknown[] = []
    const result = await resolveAddon(
      { film: 'tt7441658', season: 5, episode: 13, from: 0 },
      'fake-key',
      { ...pt, requestedAudio: 'pt-BR' },
      async () => denied,
      [
        {
          name: 'fixture',
          async streams({ season }) {
            lookups.push(season)
            const primary = season === 5
            return [
              {
                hash: (primary ? 'a' : 'b').repeat(40),
                index: 0,
                audio: primary ? ['pt-BR'] : ['ja'],
                ambiguousAudio: primary && ambiguousAudio,
                filename: primary
                  ? 'Black Clover S05E13.mkv'
                  : 'Black Clover 183.mkv',
                addons: ['fixture'],
              },
            ]
          },
        },
      ],
    )
    expect(lookups).toEqual(seasons)
    expect(result).toBe(denied)
    expect(asked.some((path) => path.endsWith('/addMagnet'))).toBe(false)
  },
)

test.each(['link', 'metadata'] as const)(
  'three %s reads keep the second result when the third answers first and the first fails',
  async (kind) => {
    const reads = [0, 1, 2].map(() => Promise.withResolvers<string | null>())
    const search = rankedRecovery(
      [0, 1, 2],
      new AbortController().signal,
      (index) => reads[index]!.promise,
      kind,
      { width: 3 },
    )
    reads[2]!.resolve('third')
    await Promise.resolve()
    reads[0]!.resolve(null)
    await Promise.resolve()
    reads[1]!.resolve('second')
    expect(await search).toEqual({
      candidate: 1,
      result: 'second',
      failed: [0],
    })
  },
)

function readyInventory(firstLanguage = 'por', secondLanguage = 'eng') {
  closeFileTracks()
  onTestFinished(closeFileTracks)
  const letters = ['a', 'b']
  const rd = realDebrid([
    ['a', { language: firstLanguage }],
    ['b', { language: secondLanguage }],
  ])
  for (const letter of letters)
    rd.torrents.set(letter, {
      hash: inventoryHash(letter),
      status: 'downloaded',
      selected: [1],
    })
  const addon = {
    name: 'inventory',
    streams: async () =>
      letters.map((letter) => ({
        hash: inventoryHash(letter),
        index: 0,
        audio: ['en'],
        resolution: 1080,
        addons: ['inventory'],
      })),
  }
  const play = (access: string | string[] = 'inventory') =>
    resolveAddon(
      film,
      access,
      {
        language: 'en',
        original: ['en'],
        pressed: true,
        preparationWidth: 2,
      },
      allow,
      [addon],
    )
  return { rd, play }
}

test('preparation checks actual original dialogue and continues without subtitles', async () => {
  const { rd, play } = readyInventory()
  expect(await play()).toMatchObject({ next: 2 })
  expect(rd.reads).toEqual(['a', 'b'])
  expect(rd.log).not.toContain('torrents/addMagnet')
})

test.each(['a', 'b'] as const)(
  'inventory reads overlap and the first file that is ready (%s) plays',
  async (first) => {
    const { rd, play } = readyInventory('eng')
    const release = {
      a: rd.hold('torrents/info/a'),
      b: rd.hold('torrents/info/b'),
    }
    const playing = play()
    await rd.when(() =>
      ['a', 'b'].every((id) => rd.log.includes('torrents/info/' + id)),
    )
    expect(rd.log).not.toContain('unrestrict/link')
    release[first]()
    await rd.when(() => rd.log.includes('unrestrict/link'))
    release[first === 'a' ? 'b' : 'a']()
    expect(await playing).toMatchObject({ next: first === 'a' ? 1 : 2 })
    // Two open at most: none holds the turn of the other.
    expect(rd.log.filter((path) => path === 'unrestrict/link')).toHaveLength(2)
    expect(rd.reads[0]).toBe(first)
  },
)

test('a definitive inventory refusal never adds the torrent again', async () => {
  const { rd, play } = readyInventory()
  rd.hooks.set('torrents/info/a', () => rejected(451, 35))
  expect(await play(['first-key', 'second-key'])).toMatchObject({ next: 2 })
  expect(rd.log.filter((path) => path === 'torrents/info/a')).toHaveLength(1)
  expect(rd.log).not.toContain('torrents/addMagnet')
})

test('two dubbed copies exhaust preparation without falling back to a dub', async () => {
  const { rd, play } = readyInventory('por', 'por')
  expect(await play('no-original')).toMatchObject({ error: 'no_source' })
  expect(rd.reads).toEqual(['a', 'b'])
})
