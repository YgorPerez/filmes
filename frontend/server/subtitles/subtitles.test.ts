import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  findSubtitles,
  forgetSubtitles,
  madeSubtitleId,
  subtitleFile,
} from './index'
import { resource } from './opensubtitles-v3'
import { forgetSync, servedSubtitle } from './sync'
import { translatedFile } from './translate'
import { toVtt } from './vtt'

const recorded = (name: string) =>
  readFileSync(
    new URL(
      '../../../tests/fixture/gravacoes/legendas/' + name,
      import.meta.url,
    ),
    'utf8',
  )

const HASH = '8e245d9679d31e12'
const film = { imdb: 'tt0816692', hash: HASH, size: 12909756 }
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
            ? 'opensubtitles-v3-movie-tt0816692-hash.json'
            : 'opensubtitles-v3-movie-tt0816692.json',
        ),
      )
    if (url.host === 'subs5.strem.io')
      return new Response(recorded('opensubtitles-1954497730.srt'))
    return new Response(null, { status: 404 })
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return asked
}

test('the addon is asked by the title and, when the device read it, the file', () => {
  expect(resource({ imdb: 'tt0816692' })).toBe('subtitles/movie/tt0816692.json')
  expect(resource(film)).toBe(
    `subtitles/movie/tt0816692/videoHash=${HASH}&videoSize=12909756.json`,
  )
  expect(resource({ imdb: 'tt0903747', season: 2, episode: 3 })).toBe(
    'subtitles/series/tt0903747:2:3.json',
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
  const found = await findSubtitles({ imdb: 'tt0816692' }, 'pt-BR', CASA)
  expect(found.length).toBeGreaterThan(0)
  expect(found.every((s) => s.match === 'imdb')).toBe(true)
})

test('the second Casa to play the file gets the lookup and the file from the cache', async () => {
  const asked = stub()
  const [first] = await findSubtitles(film, 'pt-BR', CASA)
  const vtt = await subtitleFile(first!.id)
  expect(vtt).toMatch(
    /^WEBVTT\n\n00:00:51\.151 --> 00:00:53\.140\n<i>Meu pai era fazendeiro\.<\/i>/,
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
  const folder = mkdtempSync(join(tmpdir(), 'filmes-subtitles-'))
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
    rmSync(folder, { recursive: true, force: true })
  })

  forgetSubtitles(path)
  forgetSync(path)
  expect(await subtitleFile(opensubtitles)).toBeNull()
  expect(await translatedFile(translated(opensubtitles))).toBeNull()
  expect(await servedSubtitle(aligned)).toBeNull()
  expect(await subtitleFile(addon)).toBe('WEBVTT\n\naddon\n')
  expect(await translatedFile(translated(addon))).toBe(
    'WEBVTT\n\naddon traduzida\n',
  )
})
