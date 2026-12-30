// The Finder's video proxy (#3619): a page reads a file through this server
// when the file's own host lets no page read it (CORS), or asks for headers no
// page sends. The page only ever has a random token: the address stays here,
// with the headers its addon asked for, and goes to no log. Nothing is kept of
// the bytes: they go on as the page takes them. A Real-Debrid link starts only
// when `real-debrid-proxy.ts` lets it (#3620).
import { createHmac, randomBytes } from 'node:crypto'
import { isHls } from './direct-http'
import { errorCode } from './error-code'
import { fetchPublic, LinkFailure, linkFailureOf } from './public-fetch'
import { ACTIVE_MS, proxyRefusal, restsAfter } from './real-debrid-proxy'

type Target = {
  /** The Conta or the Casa whose browser opened it. */
  viewer: string
  serverOnly?: boolean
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
  const token = randomBytes(32).toString('base64url')
  const path = '/api/video/' + token
  const viewer =
    typeof target.viewer === 'string' ? target.viewer : target.viewer(path)
  videos.set(token, { ...target, viewer, read: now, ends: now + LONGEST_MS })
  prune(now)
  return path
}

/** A Cast answer (including one prepared ahead) belongs to just that grant. */
export function bindCastVideo(path: string, person: string, grant: string) {
  const token = /^\/api\/video\/([\w-]{43})$/.exec(path)?.[1]
  const video = token && videos.get(token)
  if (video && video.serverOnly && video.viewer === personViewer(person))
    video.viewer = grant
}

/** The video of `token`, unless it is over. */
export function videoOf(token: string) {
  const now = Date.now()
  prune(now)
  return videos.has(token) ? { token, viewer: videos.get(token)!.viewer } : null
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
  atStart: boolean,
  stopped: (error: unknown) => void,
) {
  const from = body.getReader()
  return new ReadableStream<Uint8Array>(
    {
      async pull(to) {
        try {
          const { done, value } = await from.read()
          video.read = Date.now()
          if (done) to.close()
          else {
            // A disguised HLS manifest starts with '#', even if its first
            // chunk contains only that byte. Never inspect mid-file seeks.
            if (atStart && value[0] === 0x23) {
              await from.cancel()
              throw new LinkFailure('unplayable')
            }
            if (value.length) atStart = false
            to.enqueue(value)
          }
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

/** Asks the host, and gives up on one that does not begin to answer. */
async function askHost(
  { url, headers, serverOnly, allowRequest }: Video,
  request: Request,
) {
  const range = request.headers.get('range') ?? ''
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
        ...(/^bytes=(?:\d+-\d*|-\d+)$/.test(range) && { Range: range }),
      },
      signal,
    })
    if (serverOnly && reply.ok) {
      const type = reply.headers.get('content-type')?.toLowerCase() ?? ''
      // A redirect or a GET can disagree with the probe. A manifest would
      // send its signed child URLs to the player.
      if (isHls(final) || /mpegurl|^text\/|dash\+xml|json/.test(type)) {
        await reply.body?.cancel()
        return new LinkFailure('unplayable')
      }
    }
    return reply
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
  const video = touch(token)
  const held = heldBack(video, network)
  if (held) return held
  const { source } = video
  const sent = performance.now()
  const reply = await askHost(video, request)
  const received = performance.now()
  if (reply instanceof LinkFailure) {
    if (!request.signal.aborted) failed(source, reply.kind, reply.detail)
    return nothing(reply.kind === 'timeout' ? 504 : 502)
  }
  const { status, body } = reply
  if (status !== 200 && status !== 206) return refusedBy(video, reply)
  if (!video.started) console.info(`Finder playback reader proxy ${source}`)
  video.started = true
  const atStart =
    video.serverOnly === true &&
    (status === 200 ||
      /^bytes 0-/i.test(reply.headers.get('content-range') ?? ''))
  const bytes =
    body &&
    passedOn(body, video, atStart, (error) => {
      if (!request.signal.aborted)
        failed(
          source,
          'interrupted',
          error instanceof LinkFailure ? error.kind : errorCode(error),
        )
    })
  const headers = answerHeaders(reply)
  // Header latency only. Never consume a byte ahead of downstream demand.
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
