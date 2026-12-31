// A stand-in for Google's OAuth, for the e2e: the app reaches it through
// `GOOGLE_STUB_ORIGIN` (`platform/auth.ts`, honoured only on a local origin).
// Its account chooser is a form where the test types the email; the code it
// gives back only trades for a token with the right PKCE verifier, so the
// e2e also checks the app's S256.
//
//   PORT=4513 node e2e/fake-google.ts
//
// Plain `node`: only syntax it strips.

import { readFileSync } from 'node:fs'
import { createHash, randomBytes } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http'

/** Read once: `finder-fixture.ts` gives `PORT` to the app after this one. */
const PORT = Number(process.env.PORT ?? 4513)
/** Where it listens, when its links name another port (`fixture-ports.ts`). */
const LISTENS_ON = Number(process.env.E2E_GOOGLE_LISTENS_ON ?? PORT)

type Grant = { email: string; challenge: string }

const grants = new Map<string, Grant>()
const tokens = new Map<string, string>()

const escape = (text: string) =>
  text.replace(
    /[&<>"]/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!,
  )

function chooser(params: URLSearchParams) {
  const hidden = ['redirect_uri', 'state', 'code_challenge']
    .map(
      (name) =>
        `<input type="hidden" name="${name}" value="${escape(params.get(name) ?? '')}">`,
    )
    .join('')
  return `<!doctype html><meta charset="utf-8"><title>Google (falso)</title>
<form method="get" action="/choose">${hidden}
<label>E-mail <input name="email" type="email"></label>
<button>Continuar</button></form>`
}

type Reply = { status: number; body: string; type?: string; location?: string }

const json = (status: number, value: unknown): Reply => ({
  status,
  body: JSON.stringify(value),
})
const text = (status: number, body: string): Reply => ({
  status,
  body,
  type: 'text/plain',
})

/** The account chooser, for the app's authorization request. */
function authorize(params: URLSearchParams): Reply {
  const challengeOk = params.get('code_challenge_method') === 'S256'
  const scopeOk = params.get('scope') === 'openid email profile'
  if (!challengeOk || !scopeOk) return text(400, 'bad request')
  return {
    status: 200,
    body: chooser(params),
    type: 'text/html; charset=utf-8',
  }
}

/** The email typed: a code for it, back to the app. */
function choose(params: URLSearchParams): Reply {
  const code = randomBytes(16).toString('hex')
  grants.set(code, {
    email: params.get('email') ?? '',
    challenge: params.get('code_challenge') ?? '',
  })
  const back = new URL(params.get('redirect_uri') ?? '')
  back.searchParams.set('code', code)
  back.searchParams.set('state', params.get('state') ?? '')
  return { status: 303, body: '', location: back.href }
}

/** The code for a token, only with the verifier of its challenge. */
async function token(request: IncomingMessage): Promise<Reply> {
  let body = ''
  for await (const chunk of request) body += String(chunk)
  const form = new URLSearchParams(body)
  const code = form.get('code') ?? ''
  const grant = grants.get(code)
  grants.delete(code)
  const challenge = createHash('sha256')
    .update(form.get('code_verifier') ?? '')
    .digest('base64url')
  if (!grant || grant.challenge !== challenge)
    return json(400, { error: 'invalid_grant' })
  const issued = randomBytes(16).toString('hex')
  tokens.set(issued, grant.email)
  return json(200, { access_token: issued })
}

function userinfo(request: IncomingMessage): Reply {
  const bearer = request.headers.authorization?.replace(/^Bearer /, '') ?? ''
  const email = tokens.get(bearer)
  if (email === undefined) return json(401, {})
  return json(200, { sub: email, email, email_verified: true })
}

/** The OpenSubtitles hash of a clip, as the players compute it: its size
 * and its 64 KiB ends (the whole of a smaller file at each end). */
function clipHash(path: string) {
  const clip = readFileSync(new URL('.' + path, import.meta.url))
  const chunk = Math.min(65536, clip.length)
  let total = BigInt(clip.length)
  for (const end of [clip.subarray(0, chunk), clip.subarray(-chunk)])
    for (let at = 0; at + 8 <= end.length; at += 8)
      total += end.readBigUInt64LE(at)
  return (total & 0xffffffffffffffffn).toString(16).padStart(16, '0')
}

/** Stremio's OpenSubtitles v3 addon (#1942) for one film, Sal e Ferrugem:
 * a Portuguese subtitle matched by the clip's hash, another by the title
 * alone; none for any other title. For the dialogue clips, only one found by the
 * title: its 40 lines, each shown 3 s after it is spoken (dialogue.srt). */
const SUBTITLE_FILES: Record<string, () => string> = {
  dialogue: () =>
    readFileSync(new URL('./dialogue.srt', import.meta.url), 'utf8'),
  hash: () =>
    '1\r\n00:00:00,000 --> 00:00:59,000\r\nLegenda achada pelo arquivo\r\n',
  title: () =>
    '1\r\n00:00:00,000 --> 00:00:59,000\r\nLegenda achada pelo título\r\n',
}

function subtitleFile(path: string): Reply | undefined {
  const file = /^\/opensubtitles-v3\/file\/(hash|title|dialogue)\.srt$/.exec(
    path,
  )?.[1]
  return file
    ? {
        status: 200,
        type: 'text/plain; charset=utf-8',
        body: SUBTITLE_FILES[file]!(),
      }
    : undefined
}

function openSubtitles(path: string): Reply {
  const file = subtitleFile(path)
  if (file) return file
  const hash = /videoHash=([0-9a-f]{16})/.exec(path)?.[1]
  if (!path.includes('/movie/tt9000105')) return json(200, { subtitles: [] })
  const origin = `http://localhost:${PORT}/opensubtitles-v3/file/`
  if (
    ['/dialogue.webm', '/dialogue-surround.mkv'].some(
      (clip) => clipHash(clip) === hash,
    )
  )
    return json(200, {
      subtitles: [
        { id: '3', url: origin + 'dialogue.srt', lang: 'pob', m: 'i' },
      ],
    })
  const matched = ['/fixture.webm', '/fixture-96.webm'].some(
    (clip) => clipHash(clip) === hash,
  )
  const subtitles = [
    {
      id: '2',
      url: origin + 'title.srt',
      movieReleaseName: 'Sal.1080p',
      hearingImpaired: true,
      lang: 'pob',
      m: 'i',
    },
    ...(matched
      ? [{ id: '1', url: origin + 'hash.srt', lang: 'pob', m: 'h' }]
      : []),
  ]
  return json(200, { subtitles })
}

/** Each debrid service's user endpoint (#2134), which takes any key: the
 * account of a Casa whose premium ends on 2027-02-20. */
function debrid(path: string): Reply | null {
  switch (path) {
    case '/debrid/real-debrid/user':
      return json(200, {
        username: 'casa-e2e',
        type: 'premium',
        expiration: '2027-02-20T00:00:00.000Z',
      })
    case '/debrid/torbox/user/me':
      return json(200, {
        success: true,
        data: {
          email: 'casa-e2e',
          plan: 2,
          premium_expires_at: '2027-02-20T00:00:00Z',
        },
      })
    case '/debrid/alldebrid/user':
      return json(200, {
        status: 'success',
        data: {
          user: {
            username: 'casa-e2e',
            isPremium: true,
            premiumUntil: 1803081600,
          },
        },
      })
    case '/debrid/premiumize/account/info':
      return json(200, {
        status: 'success',
        customer_id: 'casa-e2e',
        premium_until: 1803081600,
      })
    default:
      return null
  }
}

async function route(request: IncomingMessage, url: URL): Promise<Reply> {
  if (url.pathname.startsWith('/opensubtitles-v3/'))
    return openSubtitles(decodeURIComponent(url.pathname))
  // The addons of `operations.e2e.ts` (#3606).
  if (url.pathname.startsWith('/addons/'))
    return url.pathname.includes('/lotado/')
      ? text(429, 'too many requests')
      : json(200, { streams: [] })
  const account = debrid(url.pathname)
  if (account) return account
  switch (url.pathname) {
    case '/authorize':
      return authorize(url.searchParams)
    case '/choose':
      return choose(url.searchParams)
    case '/token':
      return request.method === 'POST' ? token(request) : text(404, 'not found')
    case '/userinfo':
      return userinfo(request)
    // DeepL's Free API for a Casa's key (#2133): the e2e key is taken, any
    // other refused, never the network.
    case '/deepl/v2/usage':
      return request.headers.authorization ===
        'DeepL-Auth-Key fake-e2e-deepl-key:fx'
        ? json(200, { character_count: 1234, character_limit: 500000 })
        : json(403, { message: 'Forbidden' })
    case '/':
      return text(200, 'ok')
    // The browser asks for it on the sign-in page; a 404 there showed in
    // the console as if the app had a missing asset (#921).
    case '/favicon.ico':
      return text(204, '')
    default:
      // A push service for the e2e's subscriptions (`localPushEndpoint`):
      // the app's Avisos land here, never on the network.
      return url.pathname.startsWith('/push/') && request.method === 'POST'
        ? text(201, '')
        : text(404, 'not found')
  }
}

/** Where the metadata of each frame of a Dolby Vision clip starts. */
function metadataOf(clip: Buffer) {
  const found: number[] = []
  const start = Buffer.from([0x7c, 0x01, 0x19, 0x08])
  for (let at = clip.indexOf(start); at >= 0; at = clip.indexOf(start, at + 4))
    found.push(at)
  return found
}

/** The clips made of dv5-tracks: the MKV without the record that says what it
 * is, and with one bit of a frame's metadata wrong, the first or one after
 * 5 s; the MP4 with what it says of its tracks further on. */
const DV5: Partial<Record<string, (clip: Buffer) => Buffer | void>> = {
  '/dv5-late.mp4': (clip) => {
    const moov = clip.lastIndexOf('moov') - 4
    const free = Buffer.alloc(400_000)
    free.writeUInt32BE(free.length)
    free.write('free', 4)
    return Buffer.concat([clip.subarray(0, moov), free, clip.subarray(moov)])
  },
  '/dv5-silent.mkv': (clip) => {
    clip.fill(0, clip.indexOf('dvcC'), clip.indexOf('dvcC') + 4)
  },
  '/dv5-broken.mkv': (clip) => {
    clip[metadataOf(clip)[0]! + 40]! ^= 1
  },
  '/dv5-breaks.mkv': (clip) => {
    clip[metadataOf(clip)[125]! + 40]! ^= 1
  },
}

function clipAt(path: string): Buffer {
  const change = DV5[path]
  const file = change ? './dv5-tracks' + path.slice(-4) : '.' + path
  const clip = readFileSync(new URL(file, import.meta.url))
  return change?.(clip) ?? clip
}

/** The most of a slow clip that its start gets at once. */
const BURST = 100_000

/** Sends `bytes` as a connection of `rate` bytes a second does, after the
 * first `burst` of them. */
async function trickle(
  bytes: Buffer,
  rate: number,
  burst: number,
  response: ServerResponse,
) {
  const step = Math.ceil(rate / 10)
  response.write(bytes.subarray(0, burst))
  for (let at = burst; at < bytes.length && !response.destroyed; at += step) {
    response.write(bytes.subarray(at, at + step))
    await sleep(100)
  }
  response.end()
}

/** The first and last byte `range` asks for, of a clip of `length`. */
function asked(range: string | undefined, length: number) {
  const [, from, to] = /^bytes=(\d+)-(\d*)/.exec(range ?? '') ?? []
  return {
    start: Number(from ?? 0),
    end: Math.min(to ? Number(to) : length - 1, length - 1),
  }
}

/** The clip at `path`, as fast as it goes unless the page's address of it has
 * a `rate`. */
function serveClip(
  path: string,
  range: string | undefined,
  response: ServerResponse,
  { cors = true, rate = 0 } = {},
) {
  const clip = clipAt(path)
  const { start, end } = asked(range, clip.length)
  if (range)
    response.setHeader('content-range', `bytes ${start}-${end}/${clip.length}`)
  response.writeHead(range ? 206 : 200, {
    'content-type': path.endsWith('.mp4')
      ? 'video/mp4'
      : path.endsWith('.mkv')
        ? 'video/x-matroska'
        : 'video/webm',
    'accept-ranges': 'bytes',
    'content-length': end + 1 - start,
    // The page reads both ends of the clip for its subtitles' hash (#1942).
    ...(cors && {
      'access-control-allow-origin': '*',
      'access-control-expose-headers': 'content-range',
    }),
  })
  const bytes = clip.subarray(start, end + 1)
  if (rate) return trickle(bytes, rate, start ? 0 : BURST, response)
  response.end(bytes)
}

/** The clips the fake serves by range. 720.mkv muxes fixture.webm with a
 * 440 Hz Opus track for the audio preview; 720-episode.mkv is the same for
 * 4 minutes, which an episode's file needs (#5929).
 * fixture-episode.webm and fixture-96-episode.webm are those clips for as long.
 * The audio-tracks files are H.264 with three AAC tracks (embedded-audio.e2e.ts): English at 440 Hz, German at
 * 880 Hz and a German commentary at 1320 Hz; the reversed file has German at
 * 880 Hz first and English at 440 Hz second. dolby-tracks.mkv runs 45 s:
 * English AAC at 440 Hz, German AC-3 at 880 Hz and a stereo German E-AC-3
 * commentary at 1320 Hz, which this Chrome cannot play as they are.
 * dts-tracks.mkv runs 20 s: English AAC at 440 Hz, German DTS at 880 Hz and a
 * stereo German TrueHD commentary at 1320 Hz, which no browser plays (#3128).
 * hevc-tracks.mkv runs 24 s of 10-bit HEVC with an open GOP every 2 s, as x265
 * releases have, German AAC at 880 Hz first and English at 440 Hz second.
 * hdr-tracks.mkv runs 20 s of HEVC in HDR10 (#3138) and hlg-tracks.mkv 8 s of
 * it in HLG (#3159): two known colors under a box that says the time, with the
 * same two sounds (hdr-clip.ts). hdr-intra.mkv is 36 s of it, every frame a
 * keyframe; hdr-disc.mkv 8 s with German DTS at 880 Hz, English TrueHD at
 * 440 Hz and German AC-3 at 1320 Hz; hdr-long.mkv 80 s with 116 s of German
 * and 40 s of English.
 * mpeg2-tracks.mkv is 2 s of MPEG-2, which no browser decodes, and AAC.
 * The dv files are 6 s in Dolby Vision (#3160), with those two sounds and
 * colors: dv81 and dv84 over a base layer in HDR10 and in HLG, dv5 with none
 * (dovi_tool wrote their metadata, and mkvmerge the files), dv5-tracks.mp4 the
 * same under the name dvh1, and dv7 a disc's, with its enhancement layer
 * (dolby-clip.ts). dv5-mixed.mkv is 4 s made as dv5 (#3161), with open GOPs:
 * its reshaping curves change from frame to frame and its colors do not, so a
 * frame with the metadata of another one has the wrong ones. Its box, and
 * dv5's, moves 96 pixels a second along the bottom. `DV5` has dv5's variants.
 * dialogue.webm runs 2:09 of 40 spoken lines over a music bed, Opus (the
 * subtitle sync by the audio, #2641). dialogue-front.webm is the same with its
 * index first (`ffmpeg -c copy -cues_to_front 1`): with a `rate`, the start of
 * the other waits for its end, where the index is. dialogue-surround.mkv is its
 * first 95 s in AAC 5.1: the lines on the centre alone, and louder copies of
 * them, out of step, on the front pair.
 * converted-eng.mp4 and converted-ger.mp4 are what Real-Debrid's converter
 * makes of a film (#2879): 40 s of H.264 and AAC, a fragment a second, with
 * the English 440 Hz or the German 880 Hz tone. converted-dia.mp4 is the
 * same of the first 95 s of dialogue.webm's sound. `piece` serves them.
 * sustained.mkv is the marked clip of sustained-clip.ts: 60 s, English and
 * German AAC. cast.mp4 is its 48p H.264 copy with English AAC stereo.
 * The other cast-*.mp4 clips are H.264 copies of the corresponding
 * fixture-*.webm with silent AAC stereo for the receiver (#5499).
 * The fixture-wide clips run 60 s of one color at 3840x1600,
 * 1920x800 and 1280x534: what 4K, 1080p and 720p widescreen releases decode
 * (#4605). */
const CLIPS = new Set([
  '/cast.mp4',
  '/cast-96.mp4',
  '/cast-wide-1080.mp4',
  '/cast-wide-720.mp4',
  '/fixture.webm',
  '/fixture-96.webm',
  '/fixture-episode.webm',
  '/fixture-96-episode.webm',
  '/fixture-english-480.webm',
  '/fixture-wide-2160.webm',
  '/fixture-wide-1080.webm',
  '/fixture-wide-720.webm',
  '/long.webm',
  '/720.mkv',
  '/720-episode.mkv',
  '/styled.mkv',
  '/styled-fonts.mkv',
  '/styled-episode.mkv',
  '/audio-tracks.mkv',
  '/audio-tracks-reversed.mkv',
  '/dolby-tracks.mkv',
  '/dts-tracks.mkv',
  '/hevc-tracks.mkv',
  '/hdr-tracks.mkv',
  '/hdr-intra.mkv',
  '/hdr-disc.mkv',
  '/hdr-long.mkv',
  '/hdr-episode.mkv',
  '/hlg-tracks.mkv',
  '/mpeg2-tracks.mkv',
  '/dv5-tracks.mkv',
  '/dv5-tracks.mp4',
  '/dv5-mixed.mkv',
  ...Object.keys(DV5),
  '/dv7-tracks.mkv',
  '/dv81-tracks.mkv',
  '/dv84-tracks.mkv',
  '/dialogue.webm',
  '/dialogue-front.webm',
  '/dialogue-surround.mkv',
  '/sustained.mkv',
])

/** The converter's answer from second `t` on, as Real-Debrid gives it: its
 * clock starts at 0 again, and it ends some seconds later in the middle of a
 * fragment, with nothing to say so. */
function piece(audio: string, t: number) {
  const film = readFileSync(
    new URL(`./converted-${audio.slice(0, 3)}.mp4`, import.meta.url),
  )
  const boxes: { name: string; bytes: Buffer }[] = []
  for (let at = 0; at < film.length;) {
    const size = film.readUInt32BE(at)
    const bytes = Buffer.from(film.subarray(at, at + size))
    boxes.push({ name: bytes.toString('latin1', 4, 8), bytes })
    at += size
  }
  const header = boxes.filter((b) => b.name === 'ftyp' || b.name === 'moov')
  const fragments = boxes
    .filter((b) => b.name === 'moof' || b.name === 'mdat')
    .slice(t * 2, t * 2 + 22)
  const clocks = new Map<number, bigint>()
  for (const { bytes } of fragments.filter((b) => b.name === 'moof'))
    for (
      let at = bytes.indexOf('tfdt'), track = 0;
      at > 0;
      at = bytes.indexOf('tfdt', at + 4), track++
    ) {
      const time = bytes.readBigUInt64BE(at + 8)
      if (!clocks.has(track)) clocks.set(track, time)
      bytes.writeBigUInt64BE(time - clocks.get(track)!, at + 8)
    }
  // Nor does it say that the data is counted from the fragment's start
  // (`default-base-is-moof`, #2936).
  for (const { bytes } of fragments.filter((b) => b.name === 'moof'))
    for (
      let at = bytes.indexOf('tfhd');
      at > 0;
      at = bytes.indexOf('tfhd', at + 4)
    )
      bytes[at + 5]! &= ~0x02
  const whole = Buffer.concat([...header, ...fragments].map((b) => b.bytes))
  return t * 2 + 22 < boxes.length - 2 ? whole.subarray(0, -500) : whole
}

async function handle(request: IncomingMessage, response: ServerResponse) {
  const url = new URL(request.url ?? '/', 'http://localhost')
  if (CLIPS.has(url.pathname))
    return serveClip(url.pathname, request.headers.range, response, {
      rate: Number(url.searchParams.get('rate')),
    })
  const converted =
    /^\/converted\/((?:eng|ger|dia)1)\/none\/aac\/full\.mp4$/.exec(url.pathname)
  if (converted) {
    response.writeHead(200, {
      'content-type': 'video/mp4',
      'access-control-allow-origin': '*',
    })
    return response.end(
      piece(converted[1]!, Number(url.searchParams.get('t') ?? 0)),
    )
  }
  // A Real-Debrid link: the page plays it and cannot read it (#2879). It has
  // the name of a film, or none, which is how the extension's reader asks
  // for it (#3116).
  const link =
    /^\/no-cors\/((?:audio|dolby|dts|dv5|hdr)-tracks|audio-tracks-reversed|hdr-long|dv5-broken)(?:\.mkv|\/[^/]+)$/.exec(
      url.pathname,
    )
  if (link)
    return serveClip(`/${link[1]}.mkv`, request.headers.range, response, {
      cors: false,
    })
  // The same clip from a site that lets the page play it but not read it.
  if (url.pathname === '/no-cors/dialogue.webm')
    return serveClip('/dialogue.webm', request.headers.range, response, {
      cors: false,
    })
  const reply = await route(request, url)
  response.writeHead(reply.status, {
    'content-type': reply.type ?? 'application/json',
    ...(reply.location ? { location: reply.location } : {}),
  })
  response.end(reply.body)
}

export const google = createServer(
  (request, response) => void handle(request, response),
).listen(LISTENS_ON, 'localhost')
