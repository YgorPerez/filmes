import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { subtitleTrack } from '@filmes/finder/playback-lifecycle'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  findSubtitles,
  inlineSubtitles,
  selectedOffers,
  forgetHouseholdSubtitles,
  forgetSubtitles,
  madeSubtitleId,
  keepSubtitle,
  subtitleFile,
  translationId,
} from './index'
import {
  inlineFile,
  inlineToken,
  streamOffers,
  streamSubtitles,
} from './inline'
import { resource } from './opensubtitles-v3'
import { forgetSync, servedSubtitle, syncedSubtitles } from './sync'
import { translatedFile } from './translate'
import { toVtt } from './vtt'
import { tempFolder } from '../../../packages/engine/test/temp-folder.ts'

const recorded = (name: string) =>
  readFileSync(
    new URL(
      '../../../tests/fixture/gravacoes/legendas/' + name,
      import.meta.url,
    ),
    'utf8',
  )

const HASH = '8e245d9679d31e12'
const film = { imdb: 'tt0063350', hash: HASH, size: 12909756 }
/** The Casa that asks. */
const CASA = { household: 'casa-do-bruno' }

beforeEach(() => {
  forgetSubtitles()
})

/** The addon answers from its recordings: with the hash, one Portuguese file
 * matched it; a subtitle file answers with the recorded SubRip. */
function stub() {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    asked.push(url.host + url.pathname)
    if (url.host === 'opensubtitles-v3.strem.io')
      return new Response(
        recorded(
          url.pathname.includes('videoHash')
            ? 'opensubtitles-v3-movie-tt0063350-hash.json'
            : 'opensubtitles-v3-movie-tt0063350.json',
        ),
      )
    if (url.host === 'subs5.strem.io')
      return new Response(recorded('opensubtitles-1955000002.srt'))
    return new Response(null, { status: 404 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

test('the addon is asked by the title and, when the device read it, the file', () => {
  expect(resource({ imdb: 'tt0063350' })).toBe('subtitles/movie/tt0063350.json')
  expect(resource(film)).toBe(
    `subtitles/movie/tt0063350/videoHash=${HASH}&videoSize=12909756.json`,
  )
  expect(resource({ imdb: 'tt9050703', season: 2, episode: 3 })).toBe(
    'subtitles/series/tt9050703:2:3.json',
  )
})

test('the file matched by its hash comes first, then by the title, only in the language asked', async () => {
  stub()
  const found = await findSubtitles(film, 'pt-BR', CASA)

  expect(found.map((s) => [s.match, s.language])).toEqual([
    ['hash', 'pt-BR'],
    ['imdb', 'pt-BR'],
    ['imdb', 'pt-BR'],
    ['imdb', 'pt-BR'],
    ['imdb', 'pt-BR'],
  ])
  expect(found[0]!.url).toBe(`/api/legendas/${found[0]!.id}.vtt`)
  expect(await findSubtitles(film, 'en', CASA)).toHaveLength(2)
  expect(await findSubtitles(film, 'ko', CASA)).toEqual([])
})

test('without a hash, every subtitle is by the title', async () => {
  stub()
  const found = await findSubtitles({ imdb: 'tt0063350' }, 'pt-BR', CASA)
  expect(found.length).toBeGreaterThan(0)
  expect(found.every((s) => s.match === 'imdb')).toBe(true)
})

test('the second Casa to play the file gets the lookup and the file from the cache', async () => {
  const asked = stub()
  const [first] = await findSubtitles(film, 'pt-BR', CASA)
  const vtt = await subtitleFile(first!.id)
  expect(vtt).toMatch(
    /^WEBVTT\n\n00:00:51\.151 --> 00:00:53\.140\n<i>O rádio ficou mudo\.<\/i>/,
  )
  const before = asked.length

  const [again] = await findSubtitles(film, 'pt-BR', CASA)
  expect(again).toEqual(first)
  expect(await subtitleFile(again!.id)).toBe(vtt)
  expect(asked).toHaveLength(before)
})

test('a source that fails gives no subtitle, and an unknown file is null', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }))
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  expect(await findSubtitles(film, 'pt-BR', CASA)).toEqual([])
  expect(await subtitleFile('0'.repeat(32))).toBeNull()
  expect(await subtitleFile('../etc/passwd')).toBeNull()
})

test('SubRip becomes WebVTT: dots in the times, no cue numbers, no font tags nor ASS positions', () => {
  const srt =
    '\uFEFF1\r\n00:00:01,5 --> 00:00:02,250\r\n{\\an8}<font color="#fff">Oi & tchau</font>\r\n\r\n2\r\n00:00:03,000 --> 00:00:04,000\r\n\r\n'
  expect(toVtt(srt)).toBe(
    'WEBVTT\n\n00:00:01.500 --> 00:00:02.250\nOi &amp; tchau\n',
  )
  expect(toVtt('WEBVTT\n\n00:01.000 --> 00:02.000\nx\n')).toMatch(/^WEBVTT/)
  expect(toVtt('not a subtitle')).toBeNull()
})

test('ten subtitles per language across matches keep the release and accessibility metadata', async () => {
  const subtitles = Array.from({ length: 14 }, (_, i) => ({
    url: 'https://subs.test/' + i,
    lang: 'pob',
    m: i > 10 ? 'h' : 'i',
    movieReleaseName: 'Film.' + i,
    fpsMilli: i === 11 ? 25000 : 0,
    hearingImpaired: i === 11,
  }))
  vi.stubGlobal('fetch', async () => Response.json({ subtitles }))
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const found = await findSubtitles(film, 'pt-BR', CASA)
  expect(found).toHaveLength(10)
  expect(found[0]).toMatchObject({
    match: 'hash',
    provider: 'OpenSubtitles',
    release: 'Film.11',
    fps: 25,
    hearingImpaired: true,
  })
  expect(found[9]).toMatchObject({ match: 'imdb', release: 'Film.6' })
})

test('a store from before map #2650 drops the OpenSubtitles.com files it kept for every Casa, their translations and their alignments, and keeps the rest', async () => {
  const folder = tempFolder('filmes-subtitles')
  const path = join(folder, 'subtitles.sqlite')
  const opensubtitles = madeSubtitleId('opensubtitles:4600003')
  const addon = madeSubtitleId('https://subs.test/1')
  const translated = (id: string) => madeSubtitleId(`deepl pt-BR ${id}`)
  const aligned = 'a'.repeat(32)
  const before = new DatabaseSync(path)
  before.exec(`
    CREATE TABLE subtitle_files (id TEXT PRIMARY KEY, source TEXT NOT NULL, vtt TEXT) WITHOUT ROWID;
    CREATE TABLE subtitle_syncs (id TEXT PRIMARY KEY, subtitle TEXT NOT NULL, reference TEXT NOT NULL, vtt TEXT) WITHOUT ROWID;
  `)
  const file = before.prepare('INSERT INTO subtitle_files VALUES (?, ?, ?)')
  file.run(opensubtitles, 'opensubtitles:4600003', 'WEBVTT\n\nkept for all\n')
  file.run(translated(opensubtitles), 'deepl', 'WEBVTT\n\ntraduzida\n')
  const legacy = madeSubtitleId('private')
  file.run(legacy, 'inline', 'WEBVTT\n\nprivate\n')
  file.run(addon, 'https://subs.test/1', 'WEBVTT\n\naddon\n')
  file.run(translated(addon), 'deepl', 'WEBVTT\n\naddon traduzida\n')
  before
    .prepare('INSERT INTO subtitle_syncs VALUES (?, ?, ?, ?)')
    .run(aligned, opensubtitles, addon, 'WEBVTT\n\nalinhada\n')
  before.close()
  vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }))
  onTestFinished(() => {
    vi.unstubAllGlobals()
    forgetSubtitles()
    forgetSync()
  })

  forgetSubtitles(path)
  forgetSync(path)
  expect(await subtitleFile(legacy)).toBeNull()
  expect(await subtitleFile(opensubtitles)).toBeNull()
  expect(await translatedFile(translated(opensubtitles))).toBeNull()
  expect(await servedSubtitle(aligned)).toBeNull()
  expect(await subtitleFile(addon)).toBe('WEBVTT\n\naddon\n')
  expect(await translatedFile(translated(addon))).toBe(
    'WEBVTT\n\naddon traduzida\n',
  )
})

/** A store on disk, as production's: the alignments are in the same file. */
function storeOnDisk() {
  const folder = tempFolder('filmes-subtitles')
  const path = join(folder, 'subtitles.sqlite')
  onTestFinished(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    forgetSubtitles()
    forgetSync()
  })
  const open = () => {
    forgetSubtitles(path)
    forgetSync(path)
  }
  open()
  return { path, open }
}

/** OpenSubtitles.com has one pt-BR file by the title, and one English file
 * matched by the hash; v3 has none. */
function openSubtitlesOnly() {
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', 'fake-app-key')
  const listed = (file: number, language: string, matched: boolean) => ({
    attributes: {
      language,
      moviehash_match: matched,
      files: [{ file_id: file, file_name: 'Film' }],
    },
  })
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    if (url.host === 'opensubtitles-v3.strem.io')
      return Response.json({ subtitles: [] })
    if (url.pathname.endsWith('/subtitles'))
      return Response.json({
        data:
          url.searchParams.get('languages') === 'en'
            ? [listed(2, 'en', true)]
            : [listed(1, 'pt-br', false)],
      })
    if (url.pathname.endsWith('/download'))
      return Response.json({ link: 'https://files.test/1' })
    return new Response('1\n00:00:01,000 --> 00:00:02,000\nOi\n')
  })
}

test("a deleted Casa's OpenSubtitles.com copies, and what was made from them, go with it: a new Casa of the same name gets its own", async () => {
  storeOnDisk()
  openSubtitlesOnly()
  const [file] = await findSubtitles(film, 'pt-BR', CASA)
  const [aligned] = await syncedSubtitles(film, [file!], CASA)
  const translation = translationId(file!.id, 'es')
  expect(await servedSubtitle(aligned!.id)).not.toBeNull()
  keepSubtitle(translation, 'deepl', 'WEBVTT\n\ntraducida\n')

  forgetHouseholdSubtitles(CASA.household)
  expect(await servedSubtitle(file!.id)).toBeNull()
  expect(await servedSubtitle(aligned!.id)).toBeNull()
  expect(await translatedFile(translation)).toBeNull()

  const [theirs] = await findSubtitles(film, 'pt-BR', CASA)
  expect(theirs!.id).not.toBe(file!.id)
})

test("the address of a Casa's copy cannot be computed from its slug and the public file id", async () => {
  openSubtitlesOnly()
  onTestFinished(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })
  const [first] = await findSubtitles(film, 'pt-BR', CASA)
  expect((await findSubtitles(film, 'pt-BR', CASA))[0]!.id).toBe(first!.id)
  // The same Casa and file on another server.
  forgetSubtitles()
  const [elsewhere] = await findSubtitles(film, 'pt-BR', CASA)
  expect(elsewhere!.id).not.toBe(first!.id)
})

/** What the image before map #2650 keeps, for every Casa, after a rollback:
 * an OpenSubtitles.com file, its translation, and v3's aligned to it. */
function writeShared(path: string) {
  const shared = madeSubtitleId('opensubtitles:1')
  const db = new DatabaseSync(path)
  const file = db.prepare(
    'INSERT INTO subtitle_files (id, source, vtt) VALUES (?, ?, ?)',
  )
  file.run(shared, 'opensubtitles:1', 'WEBVTT\n\nkept for all\n')
  file.run(translationId(shared, 'pt-BR'), 'deepl', 'WEBVTT\n\ntraduzida\n')
  const aligned = 'b'.repeat(32)
  db.prepare(
    'INSERT INTO subtitle_syncs (id, subtitle, reference, vtt) VALUES (?, ?, ?, ?)',
  ).run(aligned, madeSubtitleId('https://subs.test/1'), shared, 'WEBVTT\n\nx\n')
  db.close()
  return { shared, translation: translationId(shared, 'pt-BR'), aligned }
}

test('the shared OpenSubtitles.com copies a rollback writes go at the next open, and the copies each Casa has stay', async () => {
  const { path, open } = storeOnDisk()
  openSubtitlesOnly()
  const [file] = await findSubtitles(film, 'pt-BR', CASA)
  const [aligned] = await syncedSubtitles(film, [file!], CASA)
  const vtt = await subtitleFile(file!.id)
  const alignedVtt = await servedSubtitle(aligned!.id)
  const old = writeShared(path)
  vi.stubGlobal('fetch', async () => new Response(null, { status: 503 }))

  open()
  expect(await subtitleFile(old.shared)).toBeNull()
  expect(await translatedFile(old.translation)).toBeNull()
  expect(await subtitleFile(file!.id)).toBe(vtt)
  expect(await servedSubtitle(aligned!.id)).toEqual(alignedVtt)
  expect((await findSubtitles(film, 'pt-BR', CASA))[0]!.id).toBe(file!.id)
})

test('what was aligned to a shared OpenSubtitles.com file goes with it', async () => {
  const { path, open } = storeOnDisk()
  const { aligned } = writeShared(path)
  open()
  expect(await servedSubtitle(aligned)).toBeNull()
})

test('Final Declaration keeps canonical and corroborated subtitles apart from the 2018 episode', async () => {
  const asked: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    const path = new URL(input).pathname
    asked.push(path)
    const releases = path.includes(':5:13')
      ? ['Black Clover S05E13', 'Black Clover S03E13', 'Black Clover 2018']
      : [
          'Black Clover S02E13 Final Declaration',
          'Black Clover S02E13 2018',
          'Black Clover S02E13',
          'Black Clover S03E13 183',
          'Black Clover 3x13 Final Declaration',
          'Black Clover S02E13 2018 S03E13',
          undefined,
        ]
    return Response.json({
      subtitles: releases.map((movieReleaseName, i) => ({
        lang: 'pob',
        movieReleaseName,
        url: 'https://subs.test/' + i + path,
      })),
    })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const query = { imdb: 'tt7441658', season: 5, episode: 13 }
  const list = async (season: number, release?: string) =>
    (await findSubtitles({ ...query, season, release }, 'pt-BR', CASA)).map(
      (s) => s.release,
    )
  const both = ['Black Clover S05E13', 'Black Clover S02E13 Final Declaration']
  const conflicts = [
    'Black Clover 3x13 Final Declaration.mkv',
    'Black Clover S03E13 Final Declaration.mkv',
    'Black Clover 2x14 Final Declaration.mkv',
    'Black Clover S02E14 183.mkv',
    'Black Clover S02E13 Final Declaration 2018.mkv',
    'Black Clover 3x13 183',
    'Black Clover S03E13 183',
    'Black Clover S02E13 2018',
  ]
  for (const release of conflicts)
    expect(await list(5, release)).toEqual(['Black Clover S05E13'])
  expect(asked.every((path) => path.includes(':5:13'))).toBe(true)
  asked.length = 0
  expect(await list(5)).toEqual(both)
  expect(asked).toHaveLength(1)
  expect(asked[0]).toContain(':2:13')
  expect(await list(2)).toEqual(['Black Clover S02E13 2018'])
  expect(await list(5)).toEqual(both)
  expect(asked).toHaveLength(2)
  expect(await list(5, 'Black Clover 183.mkv')).toEqual(both)
  expect(await list(5, 'Black Clover 2x13 Final Declaration')).toEqual(both)
  expect(await list(5, 'Black Clover S02E13 183')).toEqual(both)
  const requests = asked.length
  for (const release of conflicts)
    expect(await list(5, release)).toEqual(['Black Clover S05E13'])
  expect(asked).toHaveLength(requests)
})

test('a shared provider URL cannot replace the fallback listing of another episode', async () => {
  vi.stubGlobal('fetch', async () =>
    Response.json({
      subtitles: [{ lang: 'pob', url: 'https://subs.test/shared' }],
    }),
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const first = async (episode: number) => {
    const query = { imdb: 'tt9050703', season: 2, episode }
    return (await findSubtitles(query, 'pt-BR', CASA))[0]!.id
  }
  expect(await first(1)).not.toBe(await first(2))
})

test('inline episode checks use the decoded filename privately before downloading', () => {
  const host = 'https://8.8.8.8/'
  const { inline } = streamOffers(
    [
      { lang: 'pob', url: host + 'Show.S01E03.srt' },
      { lang: 'pob', name: 'S01E02', url: host + 'Show.%5301E03.srt' },
      { lang: 'pob', url: host + 'private.S01E02.srt?token=S01E03' },
    ],
    'Torrentio',
    'https://addon.example/',
  )
  const selected = selectedOffers(
    inline!,
    { imdb: 'tt9050701', season: 1, episode: 2 },
    'pt-BR',
  )
  expect(selected.map((s) => s.source)).toEqual([
    host + 'private.S01E02.srt?token=S01E03',
  ])
  expect(selected[0]?.release).toBeUndefined()
})

test('decoded inline signs yield to full dialogue unless picked explicitly', async () => {
  const host = 'https://8.8.8.8/'
  const { inline } = streamOffers(
    [
      { lang: 'pob', url: host + 'Show.S01E02.%53igns.srt?token=secret' },
      { lang: 'por', name: 'Full', url: host + 'Show.S01E02.srt' },
    ],
    'Torrentio',
    'https://addon.example/',
  )
  vi.stubGlobal(
    'fetch',
    () => new Response('00:00:01,000 --> 00:00:03,000\nHello'),
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const query = { imdb: 'tt9050701', season: 1, episode: 2 }
  const tracks = await inlineSubtitles(
    selectedOffers(inline!, query, 'pt-BR'),
    new AbortController().signal,
    inlineToken(CASA.household, inline),
  )
  const partial = tracks.find((track) => track.language === 'pt-BR')
  const pick = (choice?: typeof partial | null) =>
    subtitleTrack(
      tracks,
      choice,
      'en',
      {
        subtitleLanguage: 'pt-BR',
        subtitleFallbacks: [],
        subtitlesOnlyWhenAudioDiffers: true,
      },
      ({ language, match, release }) => ({
        language,
        origin: match,
        label: release,
      }),
    )
  expect(pick()?.release).toBe('Full')
  expect(partial?.release).toBe('Forced')
  expect(pick(partial)).toBe(partial)
  expect(pick(null)).toBeUndefined()
  expect(JSON.stringify(tracks)).not.toMatch(/8\.8\.8\.8|Show|S01E02|secret/)
})

test('inline tracks need dialogue with a positive duration outside metadata', async () => {
  const files = [
    'WEBVTT\n\nNOTE comment\n00:01.000 --> 00:03.000\nHello',
    '00:00:03,000 --> 00:00:01,000\nHello',
    'WEBVTT\n\n00:01.000 --> 00:01.000\nHello',
    'WEBVTT\n\n00:61.000 --> 01:03.000\nHello',
    'WEBVTT\n\n00:01.000 --> 00:02.000\n<i></i>',
    'WEBVTT\n\nNOTE comment\n\nid\n00:01.000 --> 00:02.000 line:90%\n<i>Hello</i>',
  ]
  const host = 'https://8.8.8.8/'
  const { inline } = streamOffers(
    files.map((_, i) => ({ lang: 'pob', url: host + i, name: 'Track ' + i })),
    'Torrentio',
    'https://addon.example/',
  )
  vi.stubGlobal(
    'fetch',
    (url: string) => new Response(files[Number(url.slice(host.length))]),
  )
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const tracks = await inlineSubtitles(
    selectedOffers(inline!, film, 'pt-BR'),
    new AbortController().signal,
    inlineToken(CASA.household, inline),
  )
  expect(tracks).toHaveLength(1)
  expect(inlineFile(tracks[0]!.id)?.vtt).toContain('<i>Hello</i>')
  expect(tracks[0]?.release).toBeUndefined()
  expect(JSON.stringify(tracks)).not.toContain(host)
})

test('inline requests keep short credentials on the configured origin at every hop', async () => {
  const base = 'https://8.8.8.8/public/xyz'
  const start = base + '/start'
  const clean = base + '/clean'
  const cdn = 'https://1.1.1.1/dialogue'
  const unsafe = cdn + '?key=%78yz'
  const read: string[] = []
  vi.stubGlobal('fetch', (url: string) => {
    read.push(url)
    if (url === start) return Response.redirect(unsafe)
    if (url === unsafe) return Response.redirect(base + '/returned')
    if (url === clean) return Response.redirect(cdn)
    return new Response('00:00:02,250 --> 00:00:04,500\nA declaração.')
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const { inline } = streamOffers(
    [unsafe, start, clean].map((url) => ({ lang: 'pob', url })),
    'Torrentio',
    base,
  )
  const token = inlineToken(CASA.household, inline)
  const tracks = await inlineSubtitles(
    selectedOffers(streamSubtitles(CASA.household, token), film, 'pt-BR'),
    new AbortController().signal,
    token,
  )
  expect(read).toEqual([start, clean, cdn])
  expect(tracks).toMatchObject([{ language: 'pt-BR' }])
  expect(JSON.stringify({ token, tracks })).not.toMatch(
    /xyz|8\.8\.8\.8|1\.1\.1\.1/,
  )
  expect(inlineFile(tracks[0]!.id)?.vtt).toBe(
    'WEBVTT\n\n00:00:02.250 --> 00:00:04.500\nA declaração.\n',
  )
})

test('merged and cached inline offers keep independent redirect policies', async () => {
  const source = 'https://8.8.8.8/start'
  const target = 'https://1.1.1.1/xyz/dialogue'
  const offers = (key: string) =>
    streamOffers(
      [{ lang: 'pob', url: source }],
      'Torrentio',
      'https://8.8.8.8/public/' + key,
    ).inline!
  const read: string[] = []
  vi.stubGlobal('fetch', (url: string) => {
    read.push(url)
    return url === source
      ? Response.redirect(target)
      : new Response('00:00:02,250 --> 00:00:04,500\nA declaração.')
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const list = ['other', 'xyz'].flatMap(offers)
  const token = inlineToken(CASA.household, list)
  const resolve = (...keys: string[]) =>
    inlineSubtitles(
      selectedOffers(keys.flatMap(offers), film, 'pt-BR'),
      new AbortController().signal,
      token,
    )
  expect(await resolve('other')).toHaveLength(1)
  expect(await resolve('xyz')).toEqual([])
  expect(read).toEqual([source, target, source])
  read.length = 0
  expect(await resolve('xyz', 'other')).toHaveLength(1)
  expect(read).toEqual([source])
})

test('configured inline dialogue is resolved only through its handle and served as timed VTT', async () => {
  const base = 'https://8.8.8.8/private-config'
  const source = base + '/Show.S01E02.srt?key=sentinel'
  const read = vi.fn<(url: string, init: RequestInit) => Response>(
    () => new Response('00:00:02,250 --> 00:00:04,500\nA declaração.'),
  )
  vi.stubGlobal('fetch', read)
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const { inline } = streamOffers(
    [
      { lang: 'pob', url: base + '/Show.S01E03.srt' },
      { lang: 'pob', url: 'https://127.0.0.1/private-config' },
      { lang: 'pob', url: source },
    ],
    'Torrentio',
    base,
  )
  const token = inlineToken(CASA.household, inline)
  expect(token).toBeTruthy()
  expect(streamSubtitles(CASA.household, source)).toEqual([])
  const offers = selectedOffers(
    streamSubtitles(CASA.household, token),
    { imdb: 'tt9050701', season: 1, episode: 2 },
    'pt-BR',
  )
  expect(read).not.toHaveBeenCalled()
  const tracks = await inlineSubtitles(
    offers,
    new AbortController().signal,
    token,
  )
  expect(read).toHaveBeenCalledExactlyOnceWith(
    source,
    expect.objectContaining({ redirect: 'manual' }),
  )
  expect(tracks).toMatchObject([{ language: 'pt-BR' }])
  expect(JSON.stringify({ token, tracks })).not.toMatch(
    /private-config|sentinel|8\.8\.8\.8/,
  )
  expect(inlineFile(tracks[0]!.id)?.vtt).toBe(
    'WEBVTT\n\n00:00:02.250 --> 00:00:04.500\nA declaração.\n',
  )
})

test('a shared offer list gets separate handles per household and never revives an expired handle', () => {
  const { inline } = streamOffers(
    [{ lang: 'pob', url: 'https://8.8.8.8/sub.srt' }],
    'Torrentio',
    'https://addon.example/',
  )
  const now = vi.spyOn(Date, 'now').mockReturnValue(0)
  onTestFinished(() => {
    now.mockRestore()
  })
  const first = inlineToken(CASA.household, inline)
  const second = inlineToken('another', inline)
  expect(first).not.toBe(second)
  expect(streamSubtitles('another', first)).toEqual([])
  expect(streamSubtitles('another', second)).toEqual(inline)
  forgetHouseholdSubtitles('another')
  expect(streamSubtitles('another', second)).toEqual([])
  expect(streamSubtitles(CASA.household, first)).toEqual(inline)
  now.mockReturnValue(6 * 60 * 60 * 1000)
  expect(streamSubtitles(CASA.household, first)).toEqual([])
  expect(inlineToken(CASA.household, inline)).not.toBe(first)
  expect(streamSubtitles(CASA.household, first)).toEqual([])
})

test('Catalog evidence on the video cannot identify a different S02E13 subtitle', async () => {
  const release = 'Black Clover S02E13 tt54016008'
  const correct = 'Black Clover S02E13 2026-12-26'
  vi.stubGlobal('fetch', async (input: string) => {
    const mapped = new URL(input).pathname.includes(':2:13')
    const names = [
      'Black Clover S02E13',
      'Black Clover S02E13 2018 E064',
      'Black Clover S02E13 2026-12-28',
      'Black Clover S02E13 tt54016009',
      correct,
    ]
    return Response.json({
      subtitles: mapped
        ? names.map((movieReleaseName, i) => ({
            lang: 'pob',
            movieReleaseName,
            url: 'https://subs.test/catalog/' + i,
          }))
        : [],
    })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  const query = {
    imdb: 'tt7441658',
    season: 5,
    episode: 13,
    release,
    catalogEpisode: { episode: 'tt54016008', airDate: '2026-12-26' },
  }
  const offers = await findSubtitles(query, 'pt-BR', CASA)
  expect(offers.map((offer) => offer.release)).toEqual([correct])
})
