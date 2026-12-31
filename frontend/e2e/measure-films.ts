// The server that measures #5465 on the TCL and the Redmi. Never merged. It is
// the manual fixture (`finder-fixture.ts`): made-up accounts and data in a
// temporary copy, no network, no store of the real site. Here its films are
// long, each with a Portuguese subtitle known to be wrong (`gen.py` in the
// notes of #5457 makes them, MEASURE_MEDIA says where they are).
//
//   node --import ./e2e/measure-films.ts .output/server/index.mjs
//
// At the fake Google's port:
//   /medir                what there is, the login, the bytes sent of each file
//   /medir/nova?caso=A    A becomes a file never seen: its next play is a first
//                         one. Without it, the next play is a second opening.
//   /medir/velocidade?mb=60  that many bytes, for the speed of the device's link
//   /medir/limite?mbps=20  what all films together may take, as a home link; 0 is no limit
//   /medir/zerar          the bytes sent start again from zero
//   /medir/cair?caso=K    that file stops answering in the middle of the film, until
//                         /medir/nova: K has a second file, L, which begins later
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { Transform } from 'node:stream'
import { DatabaseSync } from 'node:sqlite'
import { isMainThread } from 'node:worker_threads'
import './finder-fixture.ts'

const HOUSEHOLD = 'casa-do-bruno'
const MEDIA = process.env.MEASURE_MEDIA!
const LOGIN = { identifier: 'casa-fixture', password: '246810' }
// A browser refuses a file whose name says a sound it does not decode: for the
// page of a TV, the name says what the sound of A is.
const RELEASE = `Film.2024.1080p.AMZN.WEB-DL.${process.env.MEASURE_SOUND ?? 'DDP5.1'}.H.264-GRP`

type Case = {
  film: string
  what: string
  type?: 'mp4'
  peers?: true
  /** The other file of the same title, listed after it. */
  second?: string
}
const CASES: Record<string, Case> = {
  A: { film: 'tt9000101', what: 'text subtitles in the index' },
  B: { film: 'tt9000102', what: 'images only' },
  C: { film: 'tt9000103', what: 'no subtitles, E-AC3' },
  D: { film: 'tt9000104', what: 'no subtitles, TrueHD' },
  E: { film: 'tt9000105', what: 'another cut, text in the index' },
  F: { film: 'tt9000106', what: 'no subtitles, 4K HEVC, E-AC3' },
  G: { film: 'tt9000201', what: 'MP4, text track', type: 'mp4' },
  H: { film: 'tt9000202', what: 'the first head only points to another' },
  I: { film: 'tt9000203', what: 'text subtitles, not in the index' },
  J: { film: 'tt9000302', what: 'as C, with a second one of another cut' },
  K: { film: 'tt9000402', what: 'as A, with a second file', second: 'L' },
  L: { film: 'tt9000402', what: 'the second file of K, without its start' },
  M: {
    film: 'tt9000403',
    what: 'as C, the first subtitle is of another film, the second is its own',
  },
  N: { film: 'tt9000301', what: 'no subtitles, E-AC3, speech too hard to fit' },
  S: {
    film: 'tt9000303',
    what: 'no subtitles, others of its release',
    peers: true,
  },
}
const truth = JSON.parse(readFileSync(join(MEDIA, 'truth.json'), 'utf8')) as {
  minutes: number
  /** By how much the lines of the second file come earlier, in seconds. */
  second?: Record<string, number>
}
/** The films that are shorter than the others, by name, in minutes. */
const SHORTER = join(MEDIA, 'minutes.json')
const shorter: Record<string, number> = existsSync(SHORTER)
  ? (JSON.parse(readFileSync(SHORTER, 'utf8')) as Record<string, number>)
  : {}
const minutesOf = (name: string) => shorter[name] ?? truth.minutes
const fileOf = (name: string) =>
  join(MEDIA, `${name}.${CASES[name]!.type ?? 'mkv'}`)
const there = Object.keys(CASES).filter((name) => existsSync(fileOf(name)))
const caseOf = (film: string) =>
  there.find((name) => CASES[name]!.film === film)

/** Which file each case is now: its number goes in the last bytes, which the
 * film does not use, so its hash, its size and its address are new. */
const nth = new Map<string, number>()
const START = Math.floor(Date.now() / 1000) % 100_000
const numberOf = (name: string) => nth.get(name) ?? START
const addressOf = (name: string) =>
  `/medir-${name}-${numberOf(name)}.${CASES[name]!.type ?? 'mkv'}`
function tailOf(name: string, number: number) {
  // Each is of another length: the app knows a film it kept on its disk by its
  // size too, and played the one from before under the new address.
  const mark = Buffer.alloc(16 + (number % 100))
  mark.writeUInt32LE(number * 100 + name.charCodeAt(0))
  const head = CASES[name]!.type
    ? Buffer.from([0, 0, 0, 8 + mark.length, ...Buffer.from('free')])
    : Buffer.from([0xec, 0x80 | mark.length])
  return Buffer.concat([head, mark])
}

type Sent = {
  bytes: number
  requests: number
  ranges: string[]
  /** The addresses that were asked for: more than the present one is an old file. */
  files: string[]
  /** The bytes of each second, from the first one asked. */
  seconds: Record<string, number>
  /** Each connection as it opened, still open or not: what it asked and what it got in each second. */
  connections: Connection[]
}
type Connection = {
  at: number
  asked: string
  agent: string
  closed?: number
  seconds: Record<string, number>
  /** Of each second, the ms in which the link or the app took no more. */
  full: Record<string, number>
  /** Of each second, the ms in which this server had nothing ready to give. */
  empty: Record<string, number>
}
const sent = new Map<string, Sent>()
/** The files that stopped answering, and what is being sent now. */
const fallen = new Set<string>()
const open = new Map<ServerResponse, string>()
/** Each connection of a film still open, and when it last got a piece. */
const flowing = new Map<ServerResponse, { to: Connection; last: number }>()
/** When this process itself stood still: at, and for how many ms. */
const late: [number, number][] = []
const LOOK = 100
if (isMainThread) {
  let before = performance.now()
  setInterval(() => {
    const now = performance.now()
    const over = now - before - LOOK
    before = now
    if (over > 150 && late.length < 2000)
      late.push([Date.now(), Math.round(over)])
    const second = Math.floor(Date.now() / 1000)
    for (const [response, { to, last }] of flowing) {
      const why = response.writableNeedDrain
        ? to.full
        : now - last > 300
          ? to.empty
          : null
      if (why) why[second] = (why[second] ?? 0) + LOOK
    }
  }, LOOK).unref()
}

/** Bits in a millisecond for all the connections together; 0 is no limit. */
let limit = 0
let free = 0
/** Each piece takes its turn on the one link. A timer here is
 * late by up to 16 ms, and by far more on a busy PC: pieces go 25 ms early at
 * most, and what it loses is made up for, up to half a second. */
const limited = () =>
  new Transform({
    transform(chunk: Buffer, _, done) {
      if (!limit) return done(null, chunk)
      const now = performance.now()
      const from = Math.max(free, now - 500)
      free = from + (chunk.length * 8) / limit
      if (from - now < 25) return done(null, chunk)
      setTimeout(() => done(null, chunk), from - now)
    },
  })

function sendFilm(
  pathname: string,
  {
    headers: { range, 'user-agent': agent = '' },
    method,
    socket,
  }: IncomingMessage,
  response: ServerResponse,
) {
  const [, name = '', number] = /^\/medir-([A-Z])-(\d+)\./.exec(pathname) ?? []
  // The app starts a title from the link it last played, kept for a week, while
  // it lives (kept-links.ts). After /medir/nova the one from before is gone.
  if (
    !there.includes(name) ||
    fallen.has(name) ||
    Number(number) !== numberOf(name)
  )
    return response.writeHead(404).end()
  const path = fileOf(name)
  const tail = tailOf(name, Number(number))
  const film = statSync(path).size
  const size = film + tail.length
  const [, first, last] = /^bytes=(\d*)-(\d*)$/.exec(range ?? '') ?? []
  const start = first ? Number(first) : last ? size - Number(last) : 0
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1
  if (start > end) return response.writeHead(416).end()
  response.writeHead(range ? 206 : 200, {
    'content-type': CASES[name]!.type ? 'video/mp4' : 'video/x-matroska',
    'accept-ranges': 'bytes',
    'content-length': end + 1 - start,
    'access-control-allow-origin': '*',
    'access-control-expose-headers': 'content-range',
    ...(range && { 'content-range': `bytes ${start}-${end}/${size}` }),
  })
  const count = sent.get(name) ?? {
    bytes: 0,
    requests: 0,
    ranges: [],
    files: [],
    seconds: {},
    connections: [],
  }
  sent.set(name, count)
  count.requests++
  if (!count.files.includes(pathname)) count.files.push(pathname)
  // Its own connection, so what is read apart from the film can be told.
  const mine = { at: Date.now(), start, bytes: 0 }
  if (method === 'HEAD') return response.end()
  const connection: Connection = {
    at: mine.at,
    asked: range ?? 'all',
    agent,
    seconds: {},
    full: {},
    empty: {},
  }
  if (count.connections.length < 400) count.connections.push(connection)
  const told = () => {
    connection.closed = Date.now()
    if (count.ranges.length < 400)
      count.ranges.push(`${mine.at} ${mine.start} ${mine.bytes}`)
  }
  response.once('close', told)
  open.set(response, name)
  const flow = { to: connection, last: performance.now() }
  flowing.set(response, flow)
  response.once('close', () => {
    open.delete(response)
    flowing.delete(response)
  })
  // The speed check leaves half-open links on: without this, a film whose reader hung up goes on to nobody, and counts.
  const hungUp = () => response.destroy()
  socket.once('end', hungUp)
  response.once('close', () => socket.off('end', hungUp))
  const add = (chunk: string | Buffer) => {
    count.bytes += chunk.length
    flow.last = performance.now()
    const second = Math.floor(Date.now() / 1000)
    count.seconds[second] = (count.seconds[second] ?? 0) + chunk.length
    connection.seconds[second] =
      (connection.seconds[second] ?? 0) + chunk.length
    mine.bytes += chunk.length
  }
  const rest = () =>
    response.end(tail.subarray(Math.max(0, start - film), end + 1 - film))
  if (start >= film) return rest()
  const file = createReadStream(path, {
    start,
    end: Math.min(end, film - 1),
    ...(limit && { highWaterMark: 16 * 1024 }),
  })
  const body = limit ? file.pipe(limited()) : file
  body.on('data', add)
  body.once('end', () => (end >= film ? rest() : response.end()))
  file.once('error', () => response.destroy())
  response.once('close', () => file.destroy())
  body.pipe(response, { end: false })
}

/** The addon of the subtitles, by the title alone. */
function subtitles(pathname: string) {
  const film = /movie\/(tt\d+)/.exec(pathname)?.[1] ?? ''
  const name = caseOf(film)
  if (!name) return { subtitles: [] }
  const at = `${process.env.GOOGLE_STUB_ORIGIN}/medir/legenda/`
  const one = (id: string, lang: string, movieReleaseName: string) => ({
    id,
    url: `${at}${id}.srt`,
    lang,
    movieReleaseName,
    m: 'i',
  })
  return {
    subtitles: [
      one(`pt-${name}`, 'pob', 'Film.2024.1080p.BluRay.x264-OTHER'),
      ...(existsSync(join(MEDIA, `pt-${name}2.srt`))
        ? [one(`pt-${name}2`, 'pob', 'Film.2024.EXTENDED.1080p.BluRay-CUT')]
        : []),
      ...(CASES[name]!.peers
        ? ['eng', 'spa', 'fre'].map((lang) => one(`S-${lang}`, lang, RELEASE))
        : []),
    ],
  }
}

function tell(response: ServerResponse, what: object) {
  response.setHeader('content-type', 'application/json; charset=utf-8')
  response.end(JSON.stringify(what, null, 1))
}
const state = () => ({
  ready: true,
  minutes: truth.minutes,
  login: LOGIN,
  cases: there.map((name) => ({
    name,
    ...CASES[name],
    minutes: minutesOf(name),
    address: addressOf(name),
    second_less_s: truth.second?.[name],
    size: statSync(fileOf(name)).size + tailOf(name, numberOf(name)).length,
  })),
  sent: Object.fromEntries(sent),
  late,
})

function serve(
  request: IncomingMessage,
  response: ServerResponse,
  others: () => void,
) {
  const { pathname, searchParams } = new URL(request.url!, 'http://localhost')
  if (pathname.startsWith('/medir-'))
    return sendFilm(pathname, request, response)
  if (pathname === '/medir') return tell(response, state())
  if (pathname === '/medir/velocidade') {
    // The device's nc ends its side once it asked, and Node would then end ours.
    Object.assign((request.socket as { server?: object }).server ?? {}, {
      httpAllowHalfOpen: true,
    })
    const piece = randomBytes(10_000)
    let left = 100 * Math.min(Number(searchParams.get('mb')) || 60, 200)
    response.writeHead(200, {
      'content-type': 'application/octet-stream',
      'content-length': left * piece.length,
      connection: 'close',
    })
    const link = limited()
    link.pipe(response)
    response.once('close', () => link.destroy())
    const more = () => {
      while (left > 0 && !link.destroyed) {
        left--
        if (!link.write(piece)) return void link.once('drain', more)
      }
      link.end()
    }
    return more()
  }
  if (pathname === '/medir/limite') {
    limit = Math.max(0, Number(searchParams.get('mbps')) || 0) * 1000
    free = 0
    return tell(response, { mbps: limit / 1000 })
  }
  if (pathname === '/medir/zerar') {
    sent.clear()
    late.length = 0
    return tell(response, state())
  }
  if (pathname === '/medir/nova') {
    const name = searchParams.get('caso') ?? ''
    if (!there.includes(name)) return response.writeHead(404).end()
    nth.set(name, numberOf(name) + 1)
    fallen.delete(name)
    return tell(response, { name, address: addressOf(name) })
  }
  if (pathname === '/medir/cair') {
    const name = searchParams.get('caso') ?? ''
    if (!CASES[name]?.second) return response.writeHead(404).end()
    fallen.add(name)
    for (const [mine, of] of open) if (of === name) mine.destroy()
    return tell(response, { fallen: name, second: CASES[name].second })
  }
  const file = /^\/medir\/legenda\/([\w-]+\.srt)$/.exec(pathname)?.[1]
  if (file) {
    response.setHeader('content-type', 'text/plain; charset=utf-8')
    return response.end(readFileSync(join(MEDIA, file)))
  }
  if (pathname.startsWith('/opensubtitles-v3/'))
    return tell(response, subtitles(decodeURIComponent(pathname)))
  others()
}

// TorBox, which has every film ready, and the addon that lists it.
const hashOf = (link: string) => createHash('md5').update(link).digest('hex')
const known = new Map<string, string>()
const answer = (data: unknown) =>
  Response.json({ success: true, error: null, data })
const rowOf = (hash: string) => ({ id: [...known.keys()].indexOf(hash), hash })
const releaseOf = (name: string) =>
  name === 'L' ? RELEASE.replace('-GRP', '-ALT') : RELEASE
const byId = (id: string | null) => [...known][Number(id)]!
function streams(film: string) {
  const name = caseOf(film)
  if (!name) return []
  const { second } = CASES[name]!
  return [name, ...(second && there.includes(second) ? [second] : [])].map(
    (each) => {
      const nzbUrl = `https://indexer.test/${each}/${numberOf(each)}`
      known.set(hashOf(nzbUrl), each)
      return {
        name: 'Fixture 1080p',
        title: releaseOf(each),
        nzbUrl,
        behaviorHints: {
          filename: `${releaseOf(each)}.${CASES[each]!.type ?? 'mkv'}`,
        },
      }
    },
  )
}
const TORBOX: Record<
  string,
  (asked: URLSearchParams, init?: RequestInit) => Response
> = {
  'usenet/checkcached': (asked) =>
    answer(
      asked
        .get('hash')!
        .split(',')
        .filter((h) => known.has(h))
        .map((hash) => ({ hash })),
    ),
  'usenet/createusenetdownload': (_, init) =>
    answer({
      usenetdownload_id: rowOf(
        hashOf((init!.body as FormData).get('link') as string),
      ).id,
    }),
  'usenet/mylist': () => answer([]),
  'usenet/myitem': (asked) => {
    const [hash, name] = byId(asked.get('id'))
    return answer({
      ...rowOf(hash),
      download_state: 'cached',
      download_present: true,
      download_finished: true,
      files: [
        {
          id: 0,
          name: `${releaseOf(name)}.${CASES[name]!.type ?? 'mkv'}`,
          size:
            statSync(fileOf(name)).size + tailOf(name, numberOf(name)).length,
        },
      ],
    })
  },
  'usenet/requestdl': (asked) =>
    answer(
      process.env.GOOGLE_STUB_ORIGIN +
        addressOf(byId(asked.get('usenet_id'))[1]),
    ),
}
const real = globalThis.fetch
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input))
  if (url.hostname === 'localhost') return real(input, init)
  if (url.hostname === 'addon.test')
    return Response.json({
      streams: streams(/tt\d+/.exec(url.pathname)?.[0] ?? ''),
    })
  if (url.hostname === 'api.torbox.app')
    return (TORBOX[url.pathname.replace('/v1/api/', '')] ?? (() => answer([])))(
      url.searchParams,
      init,
    )
  return new Response(null, { status: 503 })
}
delete process.env.FILMES_PLAYBACK_SOURCES
// The test receiver of the Cast console, which only this PC knows.
if (process.env.MEASURE_CAST)
  process.env.FILMES_CAST_RECEIVER = process.env.MEASURE_CAST
process.env.FILMES_TORRENTIO_URL = 'https://addon.test/'

/** Bruno hears English and reads Portuguese, and every film is as long as its file. */
async function prepareCasa() {
  const {
    acceptPlaybackTerms,
    audioProfileSet,
    DEFAULT_AUDIO_PROFILE,
    PLAYBACK_TERMS,
    makeEngine,
    setHouseholdDebrid,
    setHouseholdLogin,
  } = await import('../../packages/engine/src/index.ts')
  const { signedUp } = await import('../../packages/engine/test/consent.ts')
  const { DATA_REPO_PATH, FILMES_DATABASE } = process.env
  {
    using db = new DatabaseSync(FILMES_DATABASE!)
    db.prepare("UPDATE filmes SET duracao_min = ? WHERE kind = 'film'").run(
      truth.minutes,
    )
    for (const name of Object.keys(shorter))
      db.prepare('UPDATE filmes SET duracao_min = ? WHERE id = ?').run(
        minutesOf(name),
        CASES[name]!.film,
      )
  }
  const engine = makeEngine(
    {
      ...process.env,
      FILMES_DADOS: DATA_REPO_PATH,
      FILMES_BANCO: FILMES_DATABASE,
    },
    { nightly: false },
  )
  const email = 'bruno@example.org'
  const as = { owner: 'bruno' }
  const profile = {
    ...DEFAULT_AUDIO_PROFILE,
    audioLanguages: ['en'],
    maxResolution: 0,
  }
  try {
    for (const { exitCode, output } of [
      await engine.run(signedUp({ sub: email, email, name: null })),
      await engine.run(
        setHouseholdLogin(HOUSEHOLD, LOGIN.identifier, LOGIN.password),
        as,
      ),
      await engine.run(
        setHouseholdDebrid({
          household: HOUSEHOLD,
          service: 'torbox',
          key: randomUUID(),
        }),
        as,
      ),
      await engine.run(audioProfileSet({ person: 'bruno', profile }), as),
      await engine.run(
        acceptPlaybackTerms({
          household: HOUSEHOLD,
          person: 'bruno',
          version: PLAYBACK_TERMS.version,
          token: null,
        }),
        as,
      ),
    ])
      if (exitCode !== 0)
        throw new Error(`the Casa is not ready: ${JSON.stringify(output)}`)
  } finally {
    await engine.dispose()
  }
}

if (isMainThread) {
  await prepareCasa()
  const { google } = await import('./fake-google.ts')
  const listeners = google.listeners('request') as ((
    ...to: [IncomingMessage, ServerResponse]
  ) => void)[]
  google.removeAllListeners('request')
  google.on('request', (request, response) =>
    serve(request, response, () => {
      for (const listen of listeners) listen(request, response)
    }),
  )
  console.log(
    `measure: ${there.join(' ')} of ${truth.minutes} min, login ${LOGIN.identifier} ${LOGIN.password}`,
  )
}
