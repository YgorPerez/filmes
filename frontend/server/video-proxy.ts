// The Finder's video proxy (#3619): a page reads a file through this server
// when the file's own host lets no page read it (CORS), or asks for headers no
// page sends. The page only ever has a random token: the address stays here,
// with the headers its addon asked for, and goes to no log. Nothing is kept of
// the bytes: they go on as the page takes them. A Real-Debrid link starts only
// when `real-debrid-proxy.ts` lets it (#3620).
import { createHmac, randomBytes } from 'node:crypto'
import { hlsChild, readManifest } from './hls-relay'
import { isHls } from './direct-http'
import { errorCode } from './error-code'
import {
  fetchPublic,
  headerBytes,
  LinkFailure,
  linkFailureOf,
} from './public-fetch'
import { ACTIVE_MS, proxyRefusal, restsAfter } from './real-debrid-proxy'

type Target = {
  /** The Conta or the Casa whose browser opened it. */
  viewer: string
  serverOnly?: boolean
  hls?: boolean
  allowRequest?: (url: URL) => boolean
  url: string
  /** Only the ones `direct-http.ts` lets through. */
  headers?: Record<string, string>
  /** What the log calls the host by. */
  source: string
  /** The Real-Debrid account whose link it is. */
  account?: string
}

/** Only the proof for this one path is retained, never the pairing token. */
export const deviceVideoViewer = (device: string) => (path: string) =>
  'device:' + createHmac('sha256', device).update(path).digest('base64')

export const personViewer = (person: string) => 'person:' + person
export const householdViewer = (household: string) => 'household:' + household

/** One that `started` gave bytes: while the page reads it, it goes on whoever
 * plays on its key later. */
type Video = Target & { read: number; ends: number; started?: boolean }

/** How long a video lasts with nobody reading it, and at all. */
const IDLE_MS = 6 * 3_600_000
const LONGEST_MS = 12 * 3_600_000
const MOST = 5000
/** How long a host may take to begin its answer. */
const WAIT_MS = 15_000

/** By token, the one read last at the end. They go with the process. */
const videos = new Map<string, Video>()

const over = ({ read, ends }: Video, now: number) =>
  now >= Math.min(read + IDLE_MS, ends)

/** Forgets the ones that are over, and the oldest past `MOST`. */
function prune(now: number) {
  for (const [token, video] of videos)
    if (over(video, now) || videos.size > MOST) videos.delete(token)
}

/** The path of this site where the viewer's browser reads the file. */
export function issueVideo(
  target: Omit<Target, 'viewer'> & {
    viewer: string | ((path: string) => string)
  },
) {
  const now = Date.now()
  const token =
    randomBytes(32).toString('base64url') + (target.hls ? '.m3u8' : '')
  const path = '/api/video/' + token
  const viewer =
    typeof target.viewer === 'string' ? target.viewer : target.viewer(path)
  videos.set(token, { ...target, viewer, read: now, ends: now + LONGEST_MS })
  prune(now)
  return path
}

/** A Cast answer (including one prepared ahead) belongs to just that grant. */
export function bindCastVideo(path: string, person: string, grant: string) {
  const token = /^\/api\/video\/([\w-]{43}(?:\.m3u8)?)$/.exec(path)?.[1]
  const video = token && videos.get(token)
  if (video && video.serverOnly && video.viewer === personViewer(person))
    video.viewer = grant
}

/** The video of `token`, unless it is over. */
export function videoOf(token: string) {
  const now = Date.now()
  prune(now)
  const parent = hlsChild(token)?.parent ?? token
  const video = videos.get(parent)
  return video ? { token, viewer: video.viewer, parent } : null
}

/** One more read of the video: it lasts longer. A Real-Debrid one that nobody
 * read for a while starts again, under the rules of a start. */
function touch(token: string) {
  const video = videos.get(token)!
  const now = Date.now()
  if (video.account !== undefined && now >= video.read + ACTIVE_MS)
    video.started = false
  video.read = now
  videos.delete(token)
  videos.set(token, video)
  return video
}

const failed = (source: string, kind: string, detail?: number | string) =>
  console.warn(
    `Finder video proxy ${source} ${kind}` +
      (detail === undefined ? '' : ` ${detail}`),
  )

/** What the page is told of the file. Its type is never one a browser would
 * run or draw as a page of this site. */
function answerHeaders(reply: Response) {
  const type = reply.headers.get('content-type') ?? ''
  const headers = new Headers({
    'content-type': /^(?:video|audio)\/[\w.+-]+$/.test(type)
      ? type
      : 'application/octet-stream',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
    'cross-origin-resource-policy': 'same-origin',
  })
  for (const name of ['content-length', 'content-range', 'accept-ranges']) {
    const value = reply.headers.get(name)
    if (value !== null) headers.set(name, value)
  }
  return headers
}

/** The bytes as the page takes them, each a read of the `video`, and `stopped`
 * when the host stops in the middle. */
function passedOn(
  body: ReadableStream<Uint8Array>,
  video: Video,
  pending: Uint8Array[],
  stopped: (error: unknown) => void,
) {
  const from = body.getReader()
  return new ReadableStream<Uint8Array>(
    {
      async pull(to) {
        try {
          const first = pending.shift()
          if (first) {
            to.enqueue(first)
            return
          }
          const { done, value } = await from.read()
          video.read = Date.now()
          if (done) to.close()
          else to.enqueue(value)
        } catch (error) {
          stopped(error)
          to.error(error)
        }
      },
      cancel: (reason) => from.cancel(reason),
    },
    { highWaterMark: 0 },
  )
}

/** Enough for three transport stream sync bytes. */
const PREFIX = 377

function mediaHeader(bytes: Uint8Array) {
  const head = Buffer.from(bytes)
  return (
    head.subarray(0, 4).toString('hex') === '1a45dfa3' ||
    (head.length >= 12 &&
      head.readUInt32BE(0) >= 8 &&
      head[0] === 0 &&
      ['ftyp', 'moov', 'mdat', 'wide'].includes(
        head.toString('latin1', 4, 8),
      )) ||
    (head.toString('latin1', 0, 4) === 'RIFF' &&
      head.toString('latin1', 8, 12) === 'AVI ') ||
    (head[0] === 0x47 && head[188] === 0x47 && head[376] === 0x47)
  )
}

/** Read from this very response and replay the chunks under backpressure. */
async function readStart(
  body: ReadableStream<Uint8Array>,
  pending: Uint8Array[],
) {
  const reader = body.getReader()
  let size = 0
  try {
    while (size < PREFIX) {
      const { value, done } = await reader.read()
      if (done) break
      if (!value.length) continue
      pending.push(value)
      size += value.length
      if (size >= 12 && pending[0]![0] !== 0x47) break
    }
    return Buffer.concat(pending, Math.min(size, PREFIX))
  } finally {
    reader.releaseLock()
  }
}

function fileRange(reply: Response, requested: string) {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(
    reply.headers.get('content-range') ?? '',
  )
  if (!match) throw new LinkFailure('unplayable')
  const start = Number(match[1])
  const end = Number(match[2])
  const total = Number(match[3])
  if (!Number.isSafeInteger(total) || start > end || end >= total)
    throw new LinkFailure('unplayable')
  const bounds = /^bytes=(\d*)-(\d*)$/.exec(requested)
  if (!bounds) throw new LinkFailure('unplayable')
  const [, from, to] = bounds
  const first = from ? Number(from) : Math.max(0, total - Number(to))
  const last = from && to ? Math.min(total - 1, Number(to)) : total - 1
  if (start !== first || end !== last) throw new LinkFailure('unplayable')
  return { start, end, total }
}

function checkType(reply: Response, url: URL, hls = false) {
  const type = reply.headers.get('content-type')?.toLowerCase() ?? ''
  const encoding = reply.headers.get('content-encoding') ?? 'identity'
  if (
    isHls(url) ||
    (reply.status === 200 && reply.headers.has('content-range')) ||
    (hls
      ? /mpegurl|html|json|xml|multipart/.test(type)
      : /mpegurl|^text\/|dash\+xml|json|multipart/.test(type)) ||
    encoding.toLowerCase() !== 'identity'
  )
    throw new LinkFailure('unplayable')
}

/** A seek (including a tiny initial range) cannot identify the container.
 * Strong validators are scoped to a resource, so pin the final URL too. */
async function checkSeek(
  reply: Response,
  final: URL,
  total: number,
  video: Video,
  signal: AbortSignal,
  initial?: Buffer,
) {
  const etag = reply.headers.get('etag')
  if (!etag || !/^"[\x21\x23-\x7e\x80-\xff]+"$/.test(etag))
    throw new LinkFailure('unplayable')
  const requested = 'bytes=0-' + (PREFIX - 1)
  const { reply: prefix } = await fetchPublic(final.href, {
    method: 'GET',
    signal,
    allowRequest: (url) =>
      url.href === final.href && (video.allowRequest?.(url) ?? true),
    headers: {
      ...(final.origin === new URL(video.url).origin
        ? video.headers
        : undefined),
      'Accept-Encoding': 'identity',
      'If-Match': etag,
      Range: requested,
    },
  })
  try {
    checkType(prefix, final, video.hls)
    if (prefix.headers.get('etag') !== etag) throw new LinkFailure('unplayable')
    if (prefix.status === 206) {
      if (fileRange(prefix, requested).total !== total)
        throw new LinkFailure('unplayable')
    } else if (
      prefix.status !== 200 ||
      prefix.headers.get('content-length') !== String(total)
    )
      throw new LinkFailure('unplayable')
    const bytes = await headerBytes(prefix, PREFIX)
    if (
      !bytes ||
      bytes.length !== Math.min(total, PREFIX) ||
      (initial && !initial.equals(bytes.subarray(0, initial.length))) ||
      (video.hls ? manifestHeader(bytes) : !mediaHeader(bytes))
    )
      throw new LinkFailure('unplayable')
  } finally {
    await prefix.body?.cancel()
  }
}

async function checkFile(
  reply: Response,
  part: ReturnType<typeof fileRange> | undefined,
  final: URL,
  video: Video,
  signal: AbortSignal,
  pending: Uint8Array[],
) {
  checkType(reply, final)
  if (reply.body) {
    if (part && (part.start > 0 || part.end < 11))
      await checkSeek(reply, final, part.total, video, signal)
    else {
      const head = await readStart(reply.body, pending)
      if (
        part &&
        part.end < PREFIX - 1 &&
        head.length === part.end + 1 &&
        head[0] === 0x47
      )
        await checkSeek(reply, final, part.total, video, signal, head)
      else if (!mediaHeader(head)) throw new LinkFailure('unplayable')
    }
  }
}

const manifestHeader = (bytes: Uint8Array) =>
  /^\s*#EXTM3U/.test(Buffer.from(bytes).toString('utf8'))

/** Encrypted pieces have no media signature. Never pass through a playlist
 * in place of one, and accept only a complete identity key. */
async function checkedPiece(
  reply: Response,
  part: ReturnType<typeof fileRange> | undefined,
  final: URL,
  key: boolean,
  pending: Uint8Array[],
  video: Video,
  signal: AbortSignal,
) {
  checkType(reply, final, true)
  if (!reply.body) return reply
  if (key) {
    const bytes = await headerBytes(reply, 17)
    if (reply.status !== 200 || bytes?.length !== 16)
      throw new LinkFailure('unplayable')
    return new Response(Buffer.from(bytes))
  }
  if (part && (part.start > 0 || part.end < 11)) {
    await checkSeek(reply, final, part.total, video, signal)
    return reply
  }
  const head = await readStart(reply.body, pending)
  if (manifestHeader(head)) throw new LinkFailure('unplayable')
  return reply
}

/** Asks the host, and gives up on one that does not begin to answer. */
async function askHost(video: Video, request: Request, token: string) {
  const { serverOnly, allowRequest } = video
  const child = hlsChild(token)
  const url = child?.url ?? video.url
  const headers =
    !child || new URL(url).origin === new URL(video.url).origin
      ? video.headers
      : undefined
  const playlist = video.hls && (!child || child.kind === 'playlist')
  const range = request.headers.get('range') ?? ''
  const requested =
    !playlist && child?.kind !== 'key' && /^bytes=(?:\d+-\d*|-\d+)$/.test(range)
      ? range
      : ''
  const late = new AbortController()
  const signal = AbortSignal.any([late.signal, request.signal])
  const deadline = AbortSignal.timeout(WAIT_MS)
  let waiting = true
  deadline.addEventListener('abort', () => waiting && late.abort())
  try {
    const { reply, url: final } = await fetchPublic(url, {
      allowRequest,
      method: request.method === 'HEAD' ? 'HEAD' : 'GET',
      headers: {
        ...headers,
        // The sizes it says are of the bytes as they come.
        'Accept-Encoding': 'identity',
        ...(requested && { Range: requested }),
      },
      signal,
    })
    const pending: Uint8Array[] = []
    if (!reply.ok) return { reply, pending }
    try {
      const part =
        reply.status === 206 ? fileRange(reply, requested) : undefined
      if (!serverOnly) return { reply, pending }
      if (playlist) {
        const manifest =
          request.method === 'HEAD'
            ? new Response(null)
            : await readManifest(
                reply,
                final,
                allowRequest,
                child?.parent ?? token,
              )
        return { reply: manifest, pending, playlist: true }
      }
      if (child)
        return {
          reply: await checkedPiece(
            reply,
            part,
            final,
            child.kind === 'key',
            pending,
            video,
            signal,
          ),
          pending,
        }
      await checkFile(reply, part, final, video, signal, pending)
    } catch (error) {
      await reply.body?.cancel()
      throw error
    }
    return { reply, pending }
  } catch (error) {
    return linkFailureOf(error, signal)
  } finally {
    waiting = false
  }
}

const nothing = (status: number, headers?: Headers) =>
  new Response(null, {
    status,
    headers: headers ?? { 'cache-control': 'no-store' },
  })

/** The answer to a page whose video may not start now. */
function heldBack({ account, started, source }: Video, network: string) {
  if (account === undefined || started) return undefined
  const refusal = proxyRefusal(account, network)
  if (!refusal) return undefined
  failed(source, refusal)
  return nothing(refusal === 'resting' ? 503 : 409)
}

/** The host answered with something else than the bytes asked for. */
function refusedBy(video: Video, reply: Response) {
  const { status, body } = reply
  failed(video.source, 'status', status)
  // Nobody reads this body: how it ends says nothing the status did not.
  body?.cancel().catch(() => {})
  if (video.account !== undefined && restsAfter(status)) video.started = false
  // A restriction ends the file. A gateway error would invite a retry.
  if (status === 451) return nothing(status)
  // Past the end of the file: the page learns its size.
  return status === 416 ? nothing(416, answerHeaders(reply)) : nothing(502)
}

/** The video of `token`, from its host, by the range the page asks for from
 * `network`. */
export async function streamVideo(
  token: string,
  request: Request,
  network: string,
  began = performance.now(),
) {
  const video = touch(hlsChild(token)?.parent ?? token)
  const held = heldBack(video, network)
  if (held) return held
  const { source } = video
  const sent = performance.now()
  const result = await askHost(video, request, token)
  const received = performance.now()
  if (result instanceof LinkFailure) {
    if (!request.signal.aborted) failed(source, result.kind, result.detail)
    return nothing(result.kind === 'timeout' ? 504 : 502)
  }
  const { reply, pending } = result
  const { status, body } = reply
  if (status !== 200 && status !== 206) return refusedBy(video, reply)
  if (!video.started) console.info(`Finder playback reader proxy ${source}`)
  video.started = true
  const bytes =
    body &&
    passedOn(body, video, pending, (error) => {
      if (!request.signal.aborted)
        failed(
          source,
          'interrupted',
          error instanceof LinkFailure ? error.kind : errorCode(error),
        )
    })
  const headers = answerHeaders(reply)
  if (result.playlist)
    headers.set('content-type', 'application/vnd.apple.mpegurl')
  if (
    video.hls &&
    /^text\/vtt\b/i.test(reply.headers.get('content-type') ?? '')
  )
    headers.set('content-type', 'text/vtt')
  // Private reads include verification in upstream latency.
  if (request.method === 'GET') {
    const proxy = Math.round(sent - began + (performance.now() - received))
    const upstream = Math.round(received - sent)
    headers.set(
      'Server-Timing',
      `finder-proxy;dur=${proxy}, finder-upstream;dur=${upstream}`,
    )
  }
  return new Response(bytes, { status, headers })
}
