import { beforeEach, expect, onTestFinished, vi } from 'vite-plus/test'
import { type Fixture } from '../../packages/engine/test/fixture.ts'
import { closeCheckEntries } from '../server/check-entries'
import { forgetDirectLinks } from '../server/direct-probe'
import { closeFileTracks } from '../server/file-tracks'
import { forgetKeyFailures } from '../server/key-rests'
import { forgetAddonAnswers } from '../server/sources'
import { pairedDevice, saveDebrid, tvCasa, tvOrigin, tvOwner } from './finder'
import { audioTrack, matroska, videoTrack } from './matroska'
import { hashOf, realDebrid, type Listed } from './real-debrid'
import { fakeTorBox, type TorBoxFile } from './torbox'
import { tvPairing, tvRequest } from '../src/platform/households'

// Direct HTTP (#3602): an `https://` stream of an addon plays after what the
// Casa's debrid has ready and before the device's own peers, once the server
// asked the link for it.

/** The addresses each name has; any other is public. */
const { names } = vi.hoisted(() => ({ names: new Map<string, string[]>() }))
export { names }
vi.mock('node:dns/promises', async (original) => ({
  ...(await original<typeof import('node:dns/promises')>()),
  lookup: async (host: string) =>
    (names.get(host) ?? ['93.184.215.14']).map((address) => ({
      address,
      family: address.includes(':') ? 6 : 4,
    })),
}))

type Link = {
  url?: string
  name?: string
  title?: string
  filename?: string
  headers?: Record<string, unknown>
  hints?: object
}
export const link = (path: string, more: Link = {}) => ({
  name: more.name ?? '1080p',
  title: more.title ?? 'Filme Dublado',
  url: more.url ?? `https://vod.example/SECRET/${path}`,
  behaviorHints: {
    filename: more.filename,
    ...(more.headers && { proxyHeaders: { request: more.headers } }),
    ...more.hints,
  },
})
export const torrent = (letter: string, name = '1080p') => ({
  name,
  title: 'Filme Dublado 👤 40',
  infoHash: hashOf(letter),
  fileIdx: 0,
  behaviorHints: { filename: letter + '.mkv' },
})
export const at = (path: string) => `https://vod.example/SECRET/${path}`

type Asked = { method: string; url: string; headers: Record<string, string> }
export type Probe = (
  asked: Asked,
  signal: AbortSignal,
) => Response | Promise<Response>
export const video = () =>
  new Response(null, { headers: { 'content-type': 'video/mp4' } })

export type Answer = {
  status: number
  proxy?: string
  /** What the answer says of the search. */
  discovery: { directMs?: number }
  url?: string
  headers?: Record<string, string>
  error?: string
  fileId: string
  next?: number
  torrent?: { infoHash: string }
  rejectedFiles?: string[]
  advance?: { fileId: string }
  failures?: Record<string, string>
  sourceDetails: {
    fileId: string
    next: number
    addons: string[]
    audio: string[]
    audioEvidence?: string
    ambiguousAudio?: boolean
    assumedAudio?: boolean
  }[]
}

export let logged: string[]
beforeEach(() => {
  logged = []
  names.clear()
  forgetDirectLinks()
  // Each simulated account numbers its entries from 1.
  closeCheckEntries()
  closeFileTracks()
  forgetAddonAnswers()
  forgetKeyFailures()
  vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 10, 20, 12) })
  for (const level of ['log', 'info', 'warn', 'error'] as const)
    vi.spyOn(console, level).mockImplementation((...line: unknown[]) => {
      logged.push(line.map(String).join(' '))
    })
  onTestFinished(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    if (logged.some((line) => /SECRET|https?:|vod\.example|\.test/.test(line)))
      throw new Error('an address in the log')
  })
})
export const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

/** What the app says of itself: it sends a link's headers. */
const app = { torrents: true, capabilities: { linkHeaders: true } }
const stepped = {
  pressed: true,
  waits: true,
  step: true,
  failedFiles: [] as string[],
  sources: true,
}

/** Bruno's Casa, where Torrentio lists `streams`, with TorBox when there are
 * `files`, or Real-Debrid when there are `held` ones. MediaFusion lists
 * `theirs`. `probe` answers for the links. */
export async function casa(
  fixture: Fixture,
  streams: object[],
  {
    files,
    held,
    key = 'fake-key-direct',
    theirs = [],
    personal = [],
    probe = video,
  }: {
    files?: [string, TorBoxFile][]
    held?: [string, Listed][]
    key?: string
    theirs?: object[]
    personal?: object[]
    probe?: Probe
  } = {},
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  onTestFinished(() => {
    vi.unstubAllEnvs()
  })
  if (files) {
    await saveDebrid(engine, 'torbox', key)
    fakeTorBox(files)
  }
  if (held) await saveDebrid(engine, 'real-debrid', key)
  const rd = held && realDebrid(held)
  const others = files || held ? globalThis.fetch : undefined
  const asked: Asked[] = []
  const personalLookup = vi.fn<() => Response>(() =>
    Response.json({ streams: personal }),
  )
  const hooks = { probe }
  vi.stubGlobal(
    'fetch',
    async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input)
      if (url.host === 'personal.example' && url.pathname.includes('/stream/'))
        return personalLookup()
      if (url.host === 'torrentio.test') {
        const listed = others
          ? ((await (await others(input, init)).json()) as {
              streams: object[]
            })
          : { streams: [] }
        return Response.json({ streams: [...listed.streams, ...streams] })
      }
      if (url.pathname.startsWith('/public/stream/'))
        return Response.json({ streams: theirs })
      if (/^(?:torrentio|brazuca)\.test$|^api\.|^cdn\./.test(url.host)) {
        if (others) return others(input, init)
        throw new TypeError('fetch failed')
      }
      const one = {
        method: init.method ?? 'GET',
        url: url.href,
        headers: Object.fromEntries(new Headers(init.headers)),
      }
      expect(init.redirect).toBe('manual')
      asked.push(one)
      return hooks.probe(one, init.signal!)
    },
  )
  const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }
  const read = async (reply: Response) =>
    ({
      status: reply.status,
      discovery: JSON.parse(
        reply.headers.get('Finder-Discovery') ?? '{}',
      ) as object,
      ...((await reply.json()) as object),
    }) as Answer
  const deviceResponse = (body: object = {}) =>
    api('resolver', deviceToken, { ...film, ...app, ...stepped, ...body })
  return {
    rd,
    asked,
    hooks,
    personalLookup,
    deviceResponse,
    device: async (body: object = {}) => read(await deviceResponse(body)),
    /** What a Download of the app asks. */
    download: async (body: object = {}) =>
      read(await api('resolver', deviceToken, { ...film, ...body })),
    site: async (body: object = {}) =>
      read(
        await tvRequest(
          new Request(`${tvOrigin}/api/tv/resolver`, {
            method: 'POST',
            headers: { origin: tvOrigin },
            body: JSON.stringify({
              ...film,
              ...stepped,
              browser: true,
              independent: true,
              ...body,
            }),
          }),
          'resolver',
          engine,
          tvPairing(),
          tvOrigin,
          tvOwner,
        ),
      ),
  }
}

export const found = (body: object) => new Response(null, body as ResponseInit)
export const redirect = (location: string) =>
  found({ status: 302, headers: { location } })

export const dubbed = { name: 'Filme Dublado 1080p' }

export const inMkv = (...languages: (string | undefined)[]) =>
  matroska([
    videoTrack('V_MPEG4/ISO/AVC', 1920, 1080),
    ...languages.map((language) => audioTrack({ codec: 'A_AAC', language })),
  ])
/** Answers for MKV files by the end of their path; any other is an MP4. */
export const mkvs =
  (
    files: Record<string, Uint8Array<ArrayBuffer>>,
    type = 'video/x-matroska',
  ): Probe =>
  ({ method, url }) => {
    const bytes = files[url.split('/').at(-1)!]
    if (!bytes) return video()
    const headers = { 'content-type': type }
    if (method === 'HEAD') return new Response(null, { headers })
    return new Response(bytes, {
      status: 206,
      headers: {
        ...headers,
        'content-range': `bytes 0-${bytes.length - 1}/${bytes.length}`,
      },
    })
  }
export const headersRead = (asked: Asked[]) =>
  asked.filter(({ method }) => method === 'GET').map(({ url }) => url)
/** Answers for playlists by the end of their path; any other is an MP4. */
export const playlists =
  (files: Record<string, string>): Probe =>
  ({ method, url }) => {
    const body = files[url.split('/').at(-1)!]
    if (body === undefined) return video()
    return new Response(method === 'HEAD' ? null : body, {
      headers: { 'content-type': 'application/vnd.apple.mpegurl' },
    })
  }

export const reader = {
  video: ['H.264'],
  audio: [],
  nativeContainers: ['mp4', 'webm', 'mkv'],
  repackage: ['mkv'],
}
/** The files the account of `rd` has, ready to open. */
export const holds = (
  { torrents }: ReturnType<typeof realDebrid>,
  letters: string,
) => {
  for (const letter of letters)
    torrents.set('H' + letter, {
      hash: hashOf(letter),
      status: 'downloaded',
      selected: [1],
    })
}
export const opensOf = ({ log }: ReturnType<typeof realDebrid>) =>
  log.filter((path) => path === 'unrestrict/link').length
export const cdn = (letter: string) => `https://cdn.example/${letter}1.mkv`
// The server remembers what an account did with a torrent, so each test has
// torrents of its own.
export const dual = { name: 'Filme Dublado Dual' }

/** A release that names no language, on a film made in Portuguese. */
export const unstated = (language?: string, quality = '2160p'): Listed => ({
  name: 'Filme ' + quality,
  quality,
  language,
})

export const lower: Listed = { name: 'Filme Dublado', quality: '720p' }
