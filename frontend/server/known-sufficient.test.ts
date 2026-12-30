import { join } from 'node:path'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { tempFolder } from '../../packages/engine/test/temp-folder.ts'
import { stremioAddon } from './addons/stremio'
import { closeFileTracks, recordTracks, type FileTracks } from './file-tracks'
import { playbackFile } from './playback-file'
import { resolveAddon, type SourceOptions } from './real-debrid'
import { forgetAddonAnswers, rank } from './sources'

// Where a file known to play by itself goes in the order (#3315), through the
// list a play on the website gets.

type Track = FileTracks['audio'][number]
type Listed = { file: string; title: string; known?: Partial<Known> }
type Known = { audio: Partial<Track>[]; video: FileTracks['video'] }

const hashOf = (index: number) => (index + 1).toString(16).repeat(40)
const track = (language: string, more: Partial<Track> = {}): Track => ({
  language,
  codec: 'aac',
  channels: 2,
  role: 'main',
  default: null,
  ...more,
})
const wide = { codec: 'h264', width: 1280, height: 536 }
const german: Known = { audio: [track('de'), track('en')], video: wide }

const page: SourceOptions = {
  language: 'de',
  browser: true,
  step: true,
  failedFiles: new Set(),
  capabilities: {
    nativeContainers: ['mkv', 'mp4', 'webm'],
    extension: false,
    video: ['H.264'],
    audio: [],
    repackage: ['mkv'],
    convertLinks: true,
  },
}

beforeEach(() => {
  forgetAddonAnswers()
  vi.stubEnv(
    'FILMES_FILE_TRACKS',
    join(tempFolder('known-sufficient'), 'file-tracks.sqlite'),
  )
  onTestFinished(() => {
    closeFileTracks()
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
})

let keys = 0
/** The names of the files in the order the page gets, and what opened. */
async function resolved(
  files: Listed[],
  options: Partial<SourceOptions> = {},
  opens = 0,
) {
  for (const [index, { known }] of files.entries())
    if (known)
      recordTracks(playbackFile({ hash: hashOf(index), index: 0 }), {
        source: 'header',
        ...german,
        ...known,
        audio: (known.audio ?? german.audio).map((t) => track('de', t)),
      })
  vi.stubGlobal('fetch', async (input: string) => {
    const { host, pathname } = new URL(input)
    if (host === 'torrentio.test')
      return Response.json({
        streams: files.map(({ file, title }, index) => ({
          name: /\d+p/.exec(title)?.[0] ?? '',
          title,
          infoHash: hashOf(index),
          fileIdx: 0,
          behaviorHints: { filename: file },
        })),
      })
    if (pathname.endsWith('/torrents')) return Response.json([])
    if (pathname.endsWith('/addMagnet')) return Response.json({ id: 'RD1' })
    if (pathname.endsWith('/info/RD1'))
      return Response.json({
        status: 'downloaded',
        files: [0, 1].map((at) => ({
          id: at + 1,
          path: `/film-${at}.mkv`,
          selected: at === opens ? 1 : 0,
        })),
        links: ['https://real-debrid.com/d/FILM'],
      })
    return Response.json({ download: 'https://cdn.example/film.mkv' })
  })
  const answer = await resolveAddon(
    { film: 'tt9000102', from: 0 },
    `known-sufficient-${++keys}`,
    { ...page, ...options },
    async () => null,
    [stremioAddon('torrentio', 'https://torrentio.test/')],
  )
  if (answer instanceof Response || !answer.choices)
    throw new Error(JSON.stringify(answer))
  return {
    order: answer.choices.map((c) => c.filename),
    alone: 'selfSufficient' in answer ? answer.selfSufficient : undefined,
  }
}

const uhd = { file: 'uhd.mkv', title: 'Film 2160p 🇩🇪 x264 👤 90' }
const full = { file: 'full.mp4', title: 'Film 1080p 🇩🇪 x264 AAC 👤 50' }
const small = { file: 'small.mkv', title: 'Film 720p 🇩🇪 x264 👤 1' }
const today = ['uhd.mkv', 'full.mp4', 'small.mkv']

test('a cached upscale that plays by itself yields to ready HD with confirmed dialogue', () => {
  const file = (index: number, filename: string, resolution: number) => ({
    hash: hashOf(index),
    index: 0,
    addons: ['fake'],
    audio: ['de'],
    filename,
    resolution,
  })
  const upscale = file(0, 'Film.2160p.Upscaled.mkv', 2160)
  const hd = file(1, 'Film.1080p.mp4', 1080)
  recordTracks(playbackFile(upscale), {
    source: 'header',
    audio: [track('de')],
    video: { codec: 'h264', width: 3840, height: 2160 },
  })
  recordTracks(playbackFile(hd), {
    source: 'provider',
    audio: [track('de')],
    video: null,
  })
  const asked = {
    ...page,
    original: ['de'],
    verifyOriginal: true,
    debrid: { converts: true, cachedFirst: true },
    cached: new Set([upscale.hash, hd.hash]),
  }
  expect(rank([upscale, hd], asked)).toMatchObject([
    { hash: hd.hash, heard: ['de'] },
    { hash: upscale.hash, heard: ['de'], selfSufficient: true },
  ])
  const files = [upscale, hd]
  expect(rank(files, { ...asked, exactQuality: 2160 })[0]?.hash).toBe(
    upscale.hash,
  )
  const fetching = { ...asked, cached: new Set([upscale.hash]) }
  expect(rank(files, fetching)[0]?.hash).toBe(upscale.hash)
  const unsupported = { ...hd, codec: 'HEVC' as const, hdr: ['HDR10'] }
  const limited = {
    ...asked,
    capabilities: { ...page.capabilities, tenBits: [] },
  }
  expect(rank([upscale, unsupported], limited)[0]?.hash).toBe(upscale.hash)
  const unknown = { ...upscale, filename: 'Film.2160p.mkv' }
  expect(rank([unknown, hd], asked)[0]?.hash).toBe(unknown.hash)
})

test('a file known to play by itself goes ahead of better pictures in the same language', async () => {
  expect(await resolved([uhd, full, { ...small, known: {} }])).toEqual({
    order: ['small.mkv', 'uhd.mkv', 'full.mp4'],
    alone: true,
  })
})

test('a quality she picked leads it, and between equal pictures it still goes first (#3240)', async () => {
  const picked = { cap: 2160, pickedQuality: true }
  const order = async (files: Listed[]) => {
    forgetAddonAnswers()
    return (await resolved(files, picked)).order
  }
  expect(await order([uhd, full, { ...small, known: {} }])).toEqual(today)
  const best = { file: 'best.mkv', title: 'Film 2160p 🇩🇪 x264 👤 1' }
  expect(await order([uhd, full, { ...best, known: {} }])).toEqual([
    'best.mkv',
    'uhd.mkv',
    'full.mp4',
  ])
  // Nothing at 2160p: the best there is.
  const other = { file: 'other.mp4', title: 'Film 1080p 🇩🇪 x264 AAC 👤 1' }
  expect(await order([full, { ...other, known: {} }, small])).toEqual([
    'other.mp4',
    'full.mp4',
    'small.mkv',
  ])
})

test('with no known file the order is the one it was', async () => {
  expect(await resolved([uhd, full, small])).toEqual({
    order: today,
    alone: undefined,
  })
  // What an older page, which says nothing new, gets.
  const { nativeContainers: _, extension: __, ...older } = page.capabilities!
  const files = [uhd, full, { ...small, known: {} }]
  expect(await resolved(files, { capabilities: older })).toEqual({
    order: today,
    alone: undefined,
  })
})

test.each<[string, Partial<Known>]>([
  ['another language first', { audio: [{ language: 'en' }, {}] }],
  ['no language stated', { audio: [{ language: null }] }],
  ['a commentary first', { audio: [{ role: 'commentary' }, {}] }],
  ['an audio description first', { audio: [{ role: 'description' }, {}] }],
  ['a first track it does not decode', { audio: [{ codec: 'eac3' }] }],
  ['a picture it does not decode', { video: { ...wide, codec: 'hevc' } }],
])('a file with %s keeps its place', async (_, known) => {
  expect(await resolved([uhd, full, { ...small, known }])).toEqual({
    order: today,
    alone: undefined,
  })
})

test('the original language counts as a dubbed one does, and so does one she picked', async () => {
  const files = [uhd, full, { ...small, known: {} }]
  const first = async (options: Partial<SourceOptions>) =>
    (await resolved(files, options)).order[0]
  expect(await first({ language: ['fr', 'de'] })).toBe('small.mkv')
  expect(await first({ language: 'pt-BR', requestedAudio: 'de' })).toBe(
    'small.mkv',
  )
})

test('a proven language counts although no name says it', async () => {
  const unnamed = { file: 'unnamed.mkv', title: 'Film 720p x264 👤 1' }
  expect(await resolved([uhd, { ...unnamed, known: {} }])).toEqual({
    order: ['unnamed.mkv', 'uhd.mkv'],
    alone: true,
  })
})

test('her quality limit still leaves it out', async () => {
  const files = [{ ...uhd, known: {} }, full]
  expect((await resolved(files, { cap: 1080 })).order).toEqual(['full.mp4'])
})

test('a file that Real-Debrid opens at another place of the torrent is not the known one', async () => {
  // The listing names a file, and the torrent has it second.
  const named = { ...small, file: 'film-1.mkv', known: {} }
  expect((await resolved([named], {}, 1)).alone).toBeUndefined()
})
