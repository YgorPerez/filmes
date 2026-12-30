import { onTestFinished, vi } from 'vite-plus/test'
import { forgetKeptLists } from '../server/kept-list'
import { forgetAddonAnswers } from '../server/sources'
import type { Preparation } from './preparation'
import { audioTrack, hevcSetup, matroska, videoTrack } from './matroska'

type Torrent = {
  hash: string
  status: string
  /** The ids of the files selected in it. */
  selected: number[]
  /** From 0 to 100, while it downloads. */
  progress?: number
  /** Bytes a second, while it downloads. */
  speed?: number
}
export type Listed = {
  /** The first track's language; none stated without it. */
  language?: string
  videoCodec?: 'V_MPEG4/ISO/AVC' | 'V_MPEGH/ISO/HEVC'
  /** HEVC whose header says so many bits a colour. */
  bits?: 8 | 10
  /** Of a second track, when it has one. */
  second?: string
  filename?: string
  /** Video names in the provider's torrent listing, in file order. */
  filenames?: readonly string[]
  /** The download is an MP4, with no Matroska header to learn from. */
  mp4?: true
  name?: string
  /** 1080p without it. */
  quality?: string
  /** How Real-Debrid takes it. */
  refused?: boolean
  neverReady?: boolean
  /** The addon does not say which file of the torrent it is. */
  unplaced?: true
  /** The torrent has no other video. */
  alone?: true
}

export const hashOf = (letter: string) => letter.repeat(40)
/** The start of a file; `over` is called once it was read. */
function header(
  { language, second, videoCodec, bits }: Listed,
  over: () => void,
) {
  const bytes = matroska([
    bits
      ? videoTrack('V_MPEGH/ISO/HEVC', 1920, 800, hevcSetup(bits))
      : videoTrack(videoCodec ?? 'V_MPEG4/ISO/AVC', 1920, 800),
    audioTrack({ codec: 'A_AAC', language, channels: 2 }),
    ...(second
      ? [audioTrack({ codec: 'A_AAC', language: second, channels: 2 })]
      : []),
  ])
  let sent = false
  const body = new ReadableStream<Uint8Array>(
    {
      pull(stream) {
        if (sent) {
          stream.close()
          over()
        } else stream.enqueue(new Uint8Array(bytes))
        sent = true
      },
      cancel: over,
    },
    { highWaterMark: 0 },
  )
  return new Response(body)
}

export const rejected = (status: number, error_code: number) =>
  Response.json({ error_code }, { status })

/** What Real-Debrid calls each step of a download. */
function stateOf(step: Exclude<Preparation, 'cancelled'>) {
  if (typeof step === 'number')
    return { status: 'downloading', progress: step, speed: 5_000_000 }
  if (step === 'ready') return { status: 'downloaded', progress: 100 }
  if (step === 'queued')
    return { status: 'queued', progress: 0, speed: undefined }
  // One that stopped still says that it is downloading.
  return step === 'stopped'
    ? { status: 'downloading', speed: 0 }
    : { status: 'dead', speed: undefined }
}

/** Real-Debrid, which keeps the account's state, with the files `listed` by the letter of their hash, best first. */
export function realDebrid(listed: [string, Listed][]) {
  const files = Object.fromEntries(listed)
  const torrents = new Map<string, Torrent>()
  const downloads = new Set<string>()
  const log: string[] = []
  const keys = new Set<string>()
  const reads: string[] = []
  /** What a request waits for or gets instead, by its path. */
  const hooks = new Map<
    string,
    () => Promise<Response | void> | Response | void
  >()
  let made = 0
  let opened = 0
  const looks = new Set<() => void>()
  const changed = () => {
    for (const look of looks) look()
  }
  /** Resolves once it holds, looked at with every request and change. */
  const when = (holds: () => boolean) => {
    const { promise, resolve } = Promise.withResolvers<void>()
    const look = () => {
      if (!holds()) return
      looks.delete(look)
      resolve()
    }
    looks.add(look)
    look()
    return promise
  }
  const held = new Set<() => void>()
  /** What a hook waits for; the end of the test releases it too. */
  const gate = () => {
    const { promise, resolve } = Promise.withResolvers<void>()
    held.add(resolve)
    return { promise, release: resolve }
  }
  const rd = {
    when,
    gate,
    /** Holds the answers to `path` until released. */
    hold(path: string) {
      const { promise, release } = gate()
      hooks.set(path, () => promise)
      return release
    },
    releaseAll() {
      for (const release of held) release()
    },
    /** Once no start of a file is being read. */
    readsOver: () => when(() => opened === 0),
    /** The files the addon lists. */
    listed,
    torrents,
    downloads,
    log,
    /** The keys it was asked with. */
    keys,
    /** The files whose start was read. */
    reads,
    hooks,
    /** What every request with a key gets instead. */
    byKey: new Map<string, () => Response>(),
    /** Older downloads of the account, films by their names, newest first. */
    films: [] as string[],
    /** What the converter answers for a download; film without it. */
    converter: undefined as
      | ((download: string) => Promise<Response> | Response)
      | undefined,
    /** What a play opened is a film of the account's list too. */
    listsOpened: false,
    /** It says how it converts the files a play opened too. */
    converts: false,
    /** The downloads the converter was asked for a piece of. */
    pieces: [] as string[],
    /** The waits after each request too many. */
    waits: [] as number[],
    /** Adding a torrent it has answers the entry it has. */
    reuses: false,
    /** How many other torrents the account has, listed after the known ones. */
    others: 0,
    /** A torrent or a link has the same id each time, deleted or not. */
    repeats: false,
    /** Moves the download of a torrent on, wherever the account has it. */
    prepares(letter: string, step: Preparation) {
      files[letter]!.neverReady = step !== 'ready'
      for (const [id, torrent] of torrents) {
        if (letterOf(torrent.hash) !== letter) continue
        if (step === 'cancelled') torrents.delete(id)
        else Object.assign(torrent, stateOf(step))
      }
    },
  }
  const letterOf = (hash: string) => hash[0]!
  const add = (hash: string) => {
    if (files[letterOf(hash)]?.refused) return rejected(451, 35)
    const had = [...torrents].find(([, t]) => t.hash === hash)
    if (rd.reuses && had) return Response.json({ id: had[0] })
    const id = rd.repeats ? `T${letterOf(hash)}` : `T${++made}`
    torrents.set(id, { hash, status: 'waiting_files_selection', selected: [] })
    return Response.json({ id })
  }
  const info = (id: string) => {
    const torrent = torrents.get(id)
    if (!torrent) return rejected(404, 7)
    const { hash, status, selected, progress, speed } = torrent
    const letter = letterOf(hash)
    return Response.json({
      hash,
      status,
      progress,
      speed,
      files: (files[letter]?.alone ? [1] : [1, 2]).map((file) => ({
        id: file,
        path:
          '/' +
          (files[letter]?.filenames?.[file - 1] ?? `${letter}${file}.mkv`),
        selected: selected.includes(file) ? 1 : 0,
      })),
      links: selected.map(
        (file) => `https://real-debrid.com/d/${letter}${file}`,
      ),
    })
  }
  const select = (id: string, file: string) => {
    const torrent = torrents.get(id)!
    const { neverReady } = files[letterOf(torrent.hash)]!
    torrent.selected = [Number(file)]
    torrent.status = neverReady ? 'downloading' : 'downloaded'
    return new Response(null, { status: 204 })
  }
  const unrestrict = (link: string) => {
    const name = link.split('/').at(-1)!
    const id = `DOWNLOAD${rd.repeats ? name : ++made}`
    downloads.add(id)
    const extension = files[name[0]!]?.mp4 ? 'mp4' : 'mkv'
    return Response.json({
      id,
      download: `https://cdn.example/${name}.${extension}`,
    })
  }
  const remove = (from: { delete: (id: string) => boolean }, id: string) =>
    from.delete(id) ? new Response(null, { status: 204 }) : rejected(404, 7)
  const lists: Record<string, (asked: URLSearchParams) => Response> = {
    user: () => Response.json({ type: 'premium' }),
    torrents: (asked) => {
      const known = [...torrents].map(([id, { hash, status }]) => ({
        id,
        hash,
        status,
      }))
      const others = Array.from({ length: rd.others }, (_, i) => ({
        id: `OTHER${i}`,
        hash: i.toString(16).padStart(40, '0'),
        status: 'downloaded',
      }))
      const limit = Number(asked.get('limit') ?? 100)
      const from = (Number(asked.get('page') ?? 1) - 1) * limit
      return Response.json([...others, ...known].slice(from, from + limit))
    },
    downloads: () =>
      downloads.size || rd.films.length
        ? Response.json([
            ...[...downloads].map((id) =>
              rd.listsOpened
                ? { id, filename: `Aberto.${id}.mkv`, mimeType: 'video/mkv' }
                : { id },
            ),
            ...rd.films.map((filename, at) => ({
              id: `OLDFILM${at}`,
              filename,
              mimeType: 'video/x-matroska',
              download: `https://cdn.example/${filename}`,
            })),
          ])
        : new Response(null, { status: 204 }),
  }
  type Action = (id: string, body: URLSearchParams) => Response
  const actions: Record<string, Action> = {
    'torrents/addMagnet': (_, body) => add(body.get('magnet')!.slice(-40)),
    'torrents/info': info,
    'torrents/selectFiles': (id, body) => select(id, body.get('files')!),
    'unrestrict/link': (_, body) => unrestrict(body.get('link')!),
    'torrents/delete': (id) => remove(torrents, id),
    'downloads/delete': (id) => remove(downloads, id),
    'streaming/mediaInfos': (id) => {
      // Without it, it lists no tracks of the files a play opens.
      if (!rd.converts && !id.startsWith('OLDFILM'))
        throw new TypeError('fetch failed')
      return Response.json({
        modelUrl: `https://1.stream.real-debrid.com/t/${id}/{audio}/{subtitles}/{audioCodec}/{quality}.{format}`,
        duration: 60,
        details: {
          video: { und1: { codec: 'h264' } },
          audio: { ger1: { lang_iso: 'ger', codec: 'aac', channels: 2 } },
        },
      })
    },
  }
  const answer = (
    path: string,
    body: URLSearchParams,
    asked: URLSearchParams,
  ) => {
    const [kind, action, id = ''] = path.split('/')
    return lists[path]?.(asked) ?? actions[`${kind}/${action}`]!(id, body)
  }
  const cdn = async (letter: string) => {
    reads.push(letter)
    opened++
    changed()
    const instead = await hooks.get('read')?.()
    if (instead || files[letter]?.mp4) {
      opened--
      changed()
      return instead ?? new Response('....ftyp')
    }
    return header(files[letter] ?? {}, () => {
      opened--
      changed()
    })
  }
  const listing = () =>
    Response.json({
      streams: rd.listed.map(
        ([letter, { name, filename, quality = '1080p', unplaced }]) => ({
          name: `Torrentio ${quality}`,
          title: name ?? 'Filme Dublado 1080p',
          infoHash: hashOf(letter),
          ...(!unplaced && { fileIdx: 0 }),
          behaviorHints: { filename: filename ?? `${letter}1.mkv` },
        }),
      ),
    })
  forgetAddonAnswers()
  forgetKeptLists()
  // The pause between two looks at a torrent passes at once, and so do the
  // waits after a request too many.
  const wait = setTimeout
  vi.stubGlobal('setTimeout', (then: () => void, ms?: number) => {
    const limited = ms !== undefined && [1000, 2000, 4000].includes(ms)
    if (limited) rd.waits.push(ms)
    return wait(then, limited || ms === 500 ? 0 : ms)
  })
  /** The converter's answer for a piece of the film. */
  const piece = (download: string) => {
    rd.pieces.push(download)
    changed()
    return rd.converter?.(download) ?? new Response('....ftyp....moof....')
  }
  /** The API's answer, or what the test has in its place. */
  const api = async (
    path: string,
    init: RequestInit,
    search: URLSearchParams,
  ) => {
    if (path !== 'user') log.push(path)
    const bearer = new Headers(init.headers).get('authorization')
    const key = String(bearer).replace('Bearer ', '')
    keys.add(key)
    changed()
    const instead = (await hooks.get(path)?.()) ?? rd.byKey.get(key)?.()
    init.signal?.throwIfAborted()
    const reply =
      instead ?? answer(path, new URLSearchParams(init.body as string), search)
    changed()
    return reply
  }
  vi.stubGlobal('fetch', async (input: string, init: RequestInit) => {
    const url = new URL(input)
    if (url.host === 'torrentio.test') return listing()
    if (url.host === 'cdn.example') return cdn(url.pathname[1]!)
    if (url.host === '1.stream.real-debrid.com')
      return piece(url.pathname.split('/')[2]!)
    if (url.host !== 'api.real-debrid.com')
      return new Response(null, { status: 503 })
    return api(url.pathname.replace('/rest/1.0/', ''), init, url.searchParams)
  })
  onTestFinished(() => {
    vi.unstubAllGlobals()
  })
  return rd
}
