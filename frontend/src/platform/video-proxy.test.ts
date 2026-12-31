import { createHmac } from 'node:crypto'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { forgetDirectLinks } from '../../server/direct-probe'
import { forgetKeyFailures } from '../../server/key-rests'
import { forgetAddonAnswers } from '../../server/sources'
import {
  casaBrowser,
  pairedDevice,
  saveDebrid,
  tvCasa,
  tvOrigin,
  tvOwner,
} from '../../test/finder'
import { fakeTorBox, type TorBoxFile } from '../../test/torbox'
import { tvPairing, tvRequest } from './households'
import * as owners from './owners'
import { serveVideo } from './video-proxy'

// The Finder's video proxy (#3619): a page reads a TorBox or Direct HTTP file
// through this server when its host lets no page read it.

/** The addresses each name has; any other is public. */
const { names } = vi.hoisted(() => ({ names: new Map<string, string[]>() }))
vi.mock('node:dns/promises', async (original) => ({
  ...(await original<typeof import('node:dns/promises')>()),
  lookup: async (host: string) =>
    (names.get(host) ?? ['93.184.215.14']).map((address) => ({
      address,
      family: address.includes(':') ? 6 : 4,
    })),
}))

const HOUR = 3_600_000
const later = (ms: number) => vi.setSystemTime(Date.now() + ms)

let logged: string[]
beforeEach(() => {
  logged = []
  names.clear()
  forgetDirectLinks()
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
    const leaked = /SECRET|fake-|https?:|\.example|api\/video|Referer/
    if (logged.some((line) => leaked.test(line)))
      throw new Error('an address, a header or a key in the log')
  })
})

type Asked = {
  method: string
  url: string
  headers: Record<string, string>
  signal?: AbortSignal | null
}
type Host = (asked: Asked) => Response | Promise<Response>

const BYTES = 'the bytes of the film'
/** What the host says of the whole file: one of a few bytes is no film (#6083). */
const FILM_SIZE = 3_000_000_000
const movie = '\0\0\0\x10ftypisom0000film'
function media(data: string, etag = '"v1"'): Host {
  return ({ headers }) => {
    const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(headers.range ?? '') ?? []
    const start = Number(from ?? 0)
    const end = Math.min(to ? Number(to) : Infinity, data.length - 1)
    return new Response(data.slice(start, end + 1), {
      status: from ? 206 : 200,
      headers: {
        'content-type': 'application/octet-stream',
        etag,
        ...(from && {
          'content-range': 'bytes ' + start + '-' + end + '/' + data.length,
        }),
      },
    })
  }
}

/** A host of files that answers ranges and says nothing of CORS. */
const host: Host = ({ method, headers }) => {
  const common = {
    'content-type': 'video/x-matroska',
    'accept-ranges': 'bytes',
    'set-cookie': 'host=1',
  }
  const isHead = method === 'HEAD'
  const [, from, to] = /^bytes=(\d+)-(\d*)$/.exec(headers.range ?? '') ?? []
  if (!from) {
    const size = String(isHead ? FILM_SIZE : BYTES.length)
    return new Response(isHead ? null : BYTES.slice(), {
      headers: { ...common, 'content-length': size },
    })
  }
  const end = to ? Number(to) : BYTES.length - 1
  const part = BYTES.slice(Number(from), end + 1)
  return new Response(isHead ? null : part, {
    status: 206,
    headers: {
      ...common,
      'content-length': String(part.length),
      'content-range': `bytes ${from}-${end}/${BYTES.length}`,
    },
  })
}

/** What a page that reads files through the server says of itself. */
const page = {
  browser: true,
  capabilities: {
    video: ['H.264'],
    audio: [],
    repackage: ['mkv'],
    convertAudio: ['E-AC-3'],
    nativeContainers: ['mp4', 'webm'],
    proxy: true,
  },
}
const film = { household: tvCasa, film: 'tt9000102', attendees: ['bruno'] }

type Answer = {
  status: number
  url?: string
  proxy?: string
  remux?: boolean
  headers?: object
  selfSufficient?: boolean
  fileId: string
}
const read = async (reply: Response) =>
  ({ status: reply.status, ...((await reply.json()) as object) }) as Answer

const MKV = 'Filme.1080p.E-AC-3.x264.mkv'
const link = (more: { filename?: string; headers?: object } = {}) => ({
  name: '1080p',
  title: 'Filme Dublado',
  url: 'https://vod.example/SECRET/film',
  behaviorHints: {
    filename: more.filename ?? MKV,
    notWebReady: true,
    ...(more.headers && { proxyHeaders: { request: more.headers } }),
  },
})

/** Bruno's Casa, whose addon lists `streams`, or whose TorBox has `files`.
 * `hooks.host` answers for every file. */
async function casa(
  fixture: Fixture,
  {
    streams = [],
    files,
    configured = [],
  }: {
    configured?: object[]
    streams?: object[]
    files?: [string, TorBoxFile][]
  },
) {
  const { api, engine, deviceToken } = await pairedDevice(fixture)
  if (files) {
    await saveDebrid(engine, 'torbox', 'fake-key-proxy')
    fakeTorBox(files)
  }
  const box = files && globalThis.fetch
  const asked: Asked[] = []
  const hooks = { host }
  vi.stubGlobal(
    'fetch',
    async (input: string | URL, init: RequestInit = {}) => {
      const url = new URL(input)
      if (url.host === 'torrentio.test' && !box)
        return Response.json({ streams })
      if (url.pathname.startsWith('/public/stream/'))
        return Response.json({ streams: configured })
      if (url.host !== 'mediafusion.test' && /\.test$|^api\./.test(url.host)) {
        if (box) return box(input, init)
        throw new TypeError('fetch failed')
      }
      expect(init.redirect).toBe('manual')
      const one = {
        method: init.method ?? 'GET',
        url: url.href,
        headers: Object.fromEntries(new Headers(init.headers)),
        signal: init.signal,
      }
      asked.push(one)
      return hooks.host(one)
    },
  )
  vi.stubEnv('APP_ORIGIN', tvOrigin)
  const signedIn = vi.spyOn(owners, 'currentActor').mockResolvedValue(tvOwner)
  const site = async (body: object = page) =>
    read(
      await tvRequest(
        new Request(`${tvOrigin}/api/tv/resolver`, {
          method: 'POST',
          headers: { origin: tvOrigin },
          body: JSON.stringify({
            ...film,
            step: true,
            failedFiles: [],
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
    )
  return {
    engine,
    hooks,
    asked,
    signedIn,
    site,
    /** The proxy path of what the page plays, and nothing asked so far. */
    opened: async () => {
      const { proxy } = await site()
      expect(proxy).toMatch(/^\/api\/video\/[\w-]{43}$/)
      asked.length = 0
      logged.length = 0
      return proxy!
    },
    deviceToken,
    device: async (body: object = {}) =>
      read(await api('resolver', deviceToken, { ...film, ...body })),
  }
}

const video = (path: string, init: RequestInit = {}) =>
  serveVideo(new Request(tvOrigin + path, init), path.split('/').at(-1)!)
const range = (value: string) => ({ headers: { range: value } })

const privateLink = (more?: Parameters<typeof link>[0]) => ({
  ...link(more),
  url: 'https://mediafusion.test/public/SECRET/film',
})

test.each(['listed', 'redirected'])(
  'a %s private file exposes only a viewer-bound video URL, including for a seek',
  async (mode) => {
    const file = privateLink({
      headers: { Referer: 'https://player.example/SECRET' },
    })
    const start = 'https://vod.example/movie'
    const { site, signedIn, hooks, asked } = await casa(useFixture(), {
      configured: [mode === 'listed' ? file : { ...file, url: start }],
    })
    hooks.host = (req) => (req.url === start ? redirect(file.url) : host(req))
    const played = await site()
    expect(JSON.stringify(played)).not.toMatch(
      /SECRET|mediafusion\.test|vod\.example/,
    )
    expect(played.url).toMatch(
      /^https:\/\/finder\.example\/api\/video\/[\w-]{43}$/,
    )
    const path = new URL(played.url!).pathname
    hooks.host = media(movie)
    const part = await video(path, range('bytes=16-19'))
    expect([part.status, await part.text()]).toEqual([206, 'film'])
    expect(asked.at(-1)?.url).toBe(file.url)
    const referer =
      mode === 'listed' ? 'https://player.example/SECRET' : undefined
    const requests = asked.filter(({ url }) => url === file.url)
    expect(requests.every(({ headers }) => headers.referer === referer)).toBe(
      true,
    )
    expect(part.headers.get('content-range')).toBe('bytes 16-19/20')
    expect(await (await video(path, range('bytes=0-1'))).text()).toBe('\0\0')
    hooks.host = media(movie, '')
    expect(await (await video(path, range('bytes=0-'))).text()).toBe(movie)
    signedIn.mockResolvedValue({ ...tvOwner, person: 'vera' })
    expect((await video(path)).status).toBe(403)
    signedIn.mockResolvedValue(tvOwner)
    later(6 * HOUR)
    expect((await video(path)).status).toBe(404)
  },
)

const transport = ('G' + 'x'.repeat(187)).repeat(3)

test('a private transport stream returns exactly the requested initial bytes', async () => {
  const { site, hooks, asked } = await casa(useFixture(), {
    configured: [privateLink()],
  })
  const path = new URL((await site()).url!).pathname
  hooks.host = media(transport)
  for (const end of [1, 10, 11, 187, 188, 375, 376]) {
    asked.length = 0
    const reply = await video(path, range('bytes=0-' + end))
    expect(reply.status).toBe(206)
    expect(reply.headers.get('content-range')).toBe('bytes 0-' + end + '/564')
    expect(await reply.text()).toBe(transport.slice(0, end + 1))
    expect(asked.slice(1).map((request) => request.headers)).toMatchObject(
      end < 376 ? [{ range: 'bytes=0-376', 'if-match': '"v1"' }] : [],
    )
  }
})

test('a short transport range must match the pinned media prefix', async () => {
  const { site, hooks } = await casa(useFixture(), {
    configured: [privateLink()],
  })
  const path = new URL((await site()).url!).pathname
  const prefixes: Host[] = [
    media(transport, '"v2"'),
    media(transport + 'x'),
    media('#EXTM3U\nSECRET-CHILD'.padEnd(564)),
    () => redirect('https://other.example/SECRET'),
    media(transport.replace('x', 'y')),
  ]
  for (const prefix of prefixes) {
    hooks.host = (req) =>
      req.headers.range === 'bytes=0-11' ? media(transport)(req) : prefix(req)
    const reply = await video(path, range('bytes=0-11'))
    expect([reply.status, await reply.text()]).toEqual([502, ''])
  }
})

test('short identifiable private video ranges need no validator', async () => {
  const { site, hooks } = await casa(useFixture(), {
    configured: [privateLink()],
  })
  const path = new URL((await site()).url!).pathname
  for (const data of [movie, '\x1a\x45\xdf\xa3'.padEnd(20)]) {
    const bytes = Buffer.from(data, 'latin1').subarray(0, 12)
    hooks.host = () =>
      new Response(bytes, {
        status: 206,
        headers: { 'content-range': 'bytes 0-11/20' },
      })
    const reply = await video(path, range('bytes=0-11'))
    expect(reply.status).toBe(206)
    expect(Buffer.from(await reply.arrayBuffer())).toEqual(bytes)
  }
})

test('a private seek requires a media header from the same file and version', async () => {
  const { site, hooks } = await casa(useFixture(), {
    configured: [privateLink()],
  })
  const path = new URL((await site()).url!).pathname
  const playlist = '#EXTM3U\nSECRET-CHILD'
  const cases: Host[] = [
    media(playlist),
    media(movie, ''),
    media(movie, 'W/"v1"'),
    (req) =>
      req.headers.range === 'bytes=8-'
        ? media(playlist)(req)
        : media(movie, '"v2"')(req),
    (req) =>
      req.headers.range === 'bytes=8-'
        ? media(playlist)(req)
        : req.url.includes('mediafusion.test')
          ? redirect('https://other.example/SECRET')
          : media(movie)(req),
  ]
  for (const answer of cases) {
    hooks.host = answer
    const reply = await video(path, range('bytes=8-'))
    expect([reply.status, await reply.text()]).toEqual([502, ''])
  }
})

test('a seek checks the addon policy before following a new redirect with its headers', async () => {
  const { site, hooks, asked } = await casa(useFixture(), {
    configured: [
      privateLink({ headers: { Referer: 'https://player.example/SECRET' } }),
    ],
  })
  const played = await site()
  expect(JSON.stringify(played)).not.toContain('SECRET')
  const path = new URL(played.url!).pathname
  asked.length = 0
  hooks.host = (request) =>
    request.url.includes('mediafusion.test')
      ? redirect('https://other.example/public/SECRET')
      : host(request)
  expect((await video(path, range('bytes=4-8'))).status).toBe(502)
  expect(asked).toHaveLength(1)
  expect(asked[0]!.headers).toMatchObject({
    range: 'bytes=4-8',
    referer: 'https://player.example/SECRET',
  })
})

test('a private redirect cannot give the player a playlist or an upstream address', async () => {
  const { site, hooks } = await casa(useFixture(), {
    configured: [privateLink()],
  })
  const path = new URL((await site()).url!).pathname
  for (const [file, type] of [
    ['film.m3u8', 'application/octet-stream'],
    ['film', 'application/vnd.apple.mpegurl'],
    ['film', 'text/html'],
  ] as const) {
    hooks.host = ({ url }) =>
      url.includes('mediafusion.test')
        ? redirect('https://other.example/SECRET/' + file)
        : new Response('#EXTM3U\nhttps://other.example/SECRET', {
            headers: { 'content-type': type },
          })
    const reply = await video(path)
    expect([
      reply.status,
      await reply.text(),
      reply.headers.get('location'),
    ]).toEqual([502, '', null])
  }
})

test('a disguised playlist cannot leak its child addresses as video bytes', async () => {
  const { site, hooks } = await casa(useFixture(), {
    configured: [privateLink()],
  })
  const path = new URL((await site()).url!).pathname
  hooks.host = () =>
    new Response('#EXTM3U\nhttps://other.example/SECRET', {
      headers: { 'content-type': 'application/octet-stream' },
    })
  expect((await video(path)).status).toBe(502)
})

test('private device reads require that device, on Android or in the TV browser', async () => {
  const { device, deviceToken, signedIn, asked, hooks } = await casa(
    useFixture(),
    { configured: [privateLink({ filename: 'Filme.1080p.AAC.x264.mp4' })] },
  )
  const played = await device({
    torrents: true,
    sources: true,
    pressed: true,
    waits: true,
    step: true,
    failedFiles: [],
    capabilities: { linkHeaders: true },
  })
  expect(JSON.stringify(played)).not.toMatch(
    /SECRET|mediafusion\.test|vod\.example/,
  )
  expect(played).toMatchObject({ status: 200, url: expect.any(String) })
  const path = new URL(played.url!).pathname
  signedIn.mockResolvedValue(null)
  asked.length = 0
  hooks.host = media(movie)
  const phone = (key: string, signedPath = path) =>
    video(path, {
      headers: {
        'x-finder-video': createHmac('sha256', key)
          .update(signedPath)
          .digest('base64'),
      },
    })
  expect((await video(path)).status).toBe(401)
  expect((await phone('other')).status).toBe(403)
  expect((await phone(deviceToken, path + 'other')).status).toBe(403)
  expect(asked).toHaveLength(0)
  expect((await phone(deviceToken)).status).toBe(200)
  expect(
    (await video(path, { headers: { cookie: '__Host-tv=' + deviceToken } }))
      .status,
  ).toBe(200)
  expect(asked[0]!.headers).not.toHaveProperty('x-finder-video')
})

test('a Motor page keeps a private file in the signed-in page reader', async () => {
  const { site, signedIn, hooks } = await casa(useFixture(), {
    configured: [privateLink({ filename: 'Filme.1080p.AAC.x264.mp4' })],
  })
  const played = await site({ ...page, motor: true, remux: true })
  expect(played).toMatchObject({
    status: 200,
    file: played.url,
    container: 'direct',
  })
  hooks.host = media(movie)
  expect(played.remux).toBeUndefined()
  const path = new URL(played.url!).pathname
  expect((await video(path)).status).toBe(200)
  signedIn.mockResolvedValue(null)
  expect((await video(path)).status).toBe(401)
  signedIn.mockResolvedValue({ ...tvOwner, person: 'vera' })
  expect((await video(path)).status).toBe(403)
})

test('a page gets a path of this site for a link it cannot open by itself, and reads its ranges there', async () => {
  const { site, asked } = await casa(useFixture(), { streams: [link()] })
  const played = await site()
  expect(played).toMatchObject({
    status: 200,
    url: 'https://vod.example/SECRET/film',
    // The page reads it, and tries the host first.
    remux: true,
  })
  expect(played.selfSufficient).toBeUndefined()
  expect(played.proxy).toMatch(/^\/api\/video\/[\w-]{43}$/)
  asked.length = 0

  const part = await video(played.proxy!, range('bytes=4-8'))
  expect(part.status).toBe(206)
  expect(await part.text()).toBe('bytes')
  expect(Object.fromEntries(part.headers)).toMatchObject({
    'content-type': 'video/x-matroska',
    'content-length': '5',
    'content-range': `bytes 4-8/${BYTES.length}`,
    'accept-ranges': 'bytes',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  expect(part.headers.get('set-cookie')).toBeNull()

  const whole = await video(played.proxy!)
  expect([whole.status, await whole.text()]).toEqual([200, BYTES])
  const head = await video(played.proxy!, {
    method: 'HEAD',
    ...range('bytes=0-3'),
  })
  expect([head.status, await head.text()]).toEqual([206, ''])
  expect(head.headers.get('content-length')).toBe('4')
  expect(asked.map(({ method, headers }) => [method, headers.range])).toEqual([
    ['GET', 'bytes=4-8'],
    ['GET', undefined],
    ['HEAD', 'bytes=0-3'],
  ])
  // Once a play, whatever it reads.
  expect(logged.filter((line) => /proxy/.test(line))).toEqual([
    'Finder playback reader proxy direct',
  ])
})

test('a page plays what TorBox has through the same path, and only with a page that reads there', async () => {
  const { site, device } = await casa(useFixture(), {
    files: [
      ['a', { cached: true, filename: MKV, name: 'Filme 1080p' }],
      ['b', { cached: true, filename: 'b.720p.AAC.mp4', name: 'Filme 720p' }],
    ],
  })
  const played = await site()
  expect(played).toMatchObject({
    url: 'https://cdn.example/a/film/0',
    remux: true,
  })
  expect(await (await video(played.proxy!)).text()).toBe(BYTES)
  expect(logged).toContain('Finder playback reader proxy torbox')
  // An older page still gets what its browser opens.
  const older = { ...page.capabilities, proxy: undefined }
  expect(await site({ ...page, capabilities: older })).toMatchObject({
    url: 'https://cdn.example/b/film/0',
  })
  expect(await device()).not.toHaveProperty('proxy')
})

test('a file the browser opens by itself plays there, with the path for its other tracks', async () => {
  const { site } = await casa(useFixture(), {
    streams: [
      { ...link(), behaviorHints: { filename: 'Filme.1080p.AAC.x264.mp4' } },
    ],
  })
  const played = await site()
  expect(played).toMatchObject({ selfSufficient: true })
  expect(played.remux).toBeUndefined()
  expect(played.proxy).toBeDefined()
})

test('only whoever opened the video reads it, signed in', async () => {
  const { opened, signedIn, asked } = await casa(useFixture(), {
    streams: [link()],
  })
  const path = await opened()
  const why = () => logged.splice(0)
  expect((await video('/api/video/' + 'A'.repeat(43))).status).toBe(404)
  expect(why()).toEqual(['Finder video proxy refused 404'])
  signedIn.mockResolvedValue(null)
  expect((await video(path)).status).toBe(401)
  expect(why()).toEqual(['Finder video proxy refused 401'])
  signedIn.mockResolvedValue({ ...tvOwner, person: 'vera' })
  const other = await video(path)
  expect(other.status).toBe(403)
  expect(why()).toEqual(['Finder video proxy refused 403'])
  expect(other.headers.get('cache-control')).toBe('no-store')
  expect(asked).toEqual([])
  signedIn.mockResolvedValue(tvOwner)
  expect((await video(path)).status).toBe(200)
})

test("a browser of the Casa reads what it opened with the Casa's cookie, and no Conta does", async () => {
  const { engine } = await casa(useFixture(), { streams: [link()] })
  const { casa: shared, playing, cookie } = await casaBrowser(engine)
  const played = await read(
    await shared('resolver', {
      ...playing,
      ...page,
      step: true,
      failedFiles: [],
      independent: true,
    }),
  )
  expect(played.status).toBe(200)
  const mine = { headers: { cookie } }
  expect((await video(played.proxy!, mine)).status).toBe(200)
  expect((await video(played.proxy!)).status).toBe(401)
  vi.mocked(owners.currentActor).mockResolvedValue(tvOwner)
  expect((await video(played.proxy!)).status).toBe(403)
})

test('a video lasts 6 hours after its last read, and 12 at the most', async () => {
  const { opened } = await casa(useFixture(), { streams: [link()] })
  const status = async (path: string) => (await video(path)).status
  const left = await opened()
  later(6 * HOUR)
  expect(await status(left)).toBe(404)

  const watched = await opened()
  later(5 * HOUR)
  expect(await status(watched)).toBe(200)
  later(5 * HOUR)
  expect(await status(watched)).toBe(200)
  later(2 * HOUR - 1)
  expect(await status(watched)).toBe(200)
  later(1)
  expect(await status(watched)).toBe(404)
})

test('the host gets the headers its addon asks for, and none of what the page sends', async () => {
  const { opened, asked } = await casa(useFixture(), {
    streams: [
      link({
        headers: {
          Referer: 'https://player.example/',
          Origin: 'https://player.example',
          'User-Agent': 'Player/1',
          Cookie: 'SECRET',
        },
      }),
    ],
  })
  const path = await opened()
  await video(path, {
    headers: {
      range: 'bytes=0-1',
      cookie: 'mine=1',
      authorization: 'Bearer mine',
      referer: 'https://finder.example/filme',
      'user-agent': 'Browser/1',
      'x-forwarded-for': '192.0.2.1',
    },
  })
  expect(asked[0]!.headers).toEqual({
    referer: 'https://player.example/',
    origin: 'https://player.example',
    'user-agent': 'Player/1',
    range: 'bytes=0-1',
    'accept-encoding': 'identity',
  })
  await video(path, range('items=0-1, secret'))
  expect(asked[1]!.headers).not.toHaveProperty('range')
})

test('the page is not told the headers of a link', async () => {
  const { site } = await casa(useFixture(), {
    streams: [link({ headers: { Referer: 'https://player.example/' } })],
  })
  const played = await site()
  expect(played).toMatchObject({ status: 200, remux: true })
  expect(played).not.toHaveProperty('headers')
})

const redirect = (location: string) =>
  new Response(null, { status: 302, headers: { location } })

test('each redirect goes to a public address, and there are three at the most', async () => {
  const { opened, hooks, asked } = await casa(useFixture(), {
    streams: [link()],
  })
  const path = await opened()
  const hops = (count: number) => (one: Asked) => {
    const hop = Number(/hop(\d)/.exec(one.url)?.[1] ?? 0)
    return hop < count
      ? redirect(`https://cdn.example/hop${hop + 1}`)
      : host(one)
  }
  hooks.host = hops(3)
  expect(await (await video(path)).text()).toBe(BYTES)
  expect(asked).toHaveLength(4)
  hooks.host = hops(4)
  expect((await video(path)).status).toBe(502)

  names.set('inside.example', ['93.184.215.14', '10.0.0.5'])
  for (const to of [
    'https://127.0.0.1/film',
    'https://[::1]/film',
    'http://cdn.example/film',
    'https://user:SECRET@cdn.example/film',
    'https://inside.example/film',
  ]) {
    asked.length = 0
    hooks.host = () => redirect(to)
    expect((await video(path)).status).toBe(502)
    expect(asked).toHaveLength(1)
  }
  // The name itself may turn to another address after the play.
  names.set('vod.example', ['192.168.0.9'])
  asked.length = 0
  expect((await video(path)).status).toBe(502)
  expect(asked).toEqual([])
  expect(logged).toEqual([
    'Finder playback reader proxy direct',
    'Finder video proxy direct redirects',
    ...Array.from({ length: 6 }, () => 'Finder video proxy direct unsafe'),
  ])
})

test('why the host gave nothing goes to the log, and never which one', async () => {
  const { opened, hooks } = await casa(useFixture(), { streams: [link()] })
  const path = await opened()
  const failed = async (answer: Host) => {
    logged.length = 0
    hooks.host = answer
    const reply = await video(path)
    return [reply.status, await reply.text(), ...logged]
  }
  expect(
    await failed(() => new Response('SECRET page', { status: 403 })),
  ).toEqual([502, '', 'Finder video proxy direct status 403'])
  expect(
    await failed(() => {
      throw new TypeError('https://vod.example', {
        cause: Object.assign(new Error('x'), { code: 'ECONNRESET' }),
      })
    }),
  ).toEqual([502, '', 'Finder video proxy direct unreachable ECONNRESET'])
  // Past the end of the file: the reader learns its size.
  const past = () =>
    new Response(null, {
      status: 416,
      headers: { 'content-range': 'bytes */21' },
    })
  expect(await failed(past)).toEqual([
    416,
    '',
    'Finder video proxy direct status 416',
  ])
})

test('a host that says nothing is given up on, and one that stops in the middle is told in the log', async () => {
  const { opened, hooks } = await casa(useFixture(), { streams: [link()] })
  const path = await opened()
  const clock = vi.spyOn(AbortSignal, 'timeout')
  hooks.host = ({ signal }) =>
    new Promise((_, reject) => {
      signal!.addEventListener('abort', () => reject(signal!.reason as Error))
      expired.abort(new DOMException('late', 'TimeoutError'))
    })
  const expired = new AbortController()
  clock.mockReturnValueOnce(expired.signal)
  expect((await video(path)).status).toBe(504)
  expect(logged).toEqual(['Finder video proxy direct timeout'])

  logged.length = 0
  hooks.host = () =>
    new Response(
      new ReadableStream({
        pull(controller) {
          controller.error(new TypeError('https://vod.example'))
        },
      }),
    )
  await expect((await video(path)).text()).rejects.toThrow(TypeError)
  expect(logged).toEqual([
    'Finder playback reader proxy direct',
    'Finder video proxy direct interrupted TypeError',
  ])
})

test('bytes come from the host as the page takes them, and a page that leaves ends the request', async () => {
  const { opened, hooks } = await casa(useFixture(), { streams: [link()] })
  const path = await opened()
  let sent = 0
  let ended = false
  hooks.host = () =>
    new Response(
      new ReadableStream(
        {
          pull(controller) {
            sent++
            controller.enqueue(new Uint8Array(1024))
          },
          cancel() {
            ended = true
          },
        },
        { highWaterMark: 0 },
      ),
    )
  const body = (await video(path)).body!.getReader()
  await body.read()
  await body.read()
  expect(sent).toBeLessThanOrEqual(3)
  await body.cancel()
  expect(ended).toBe(true)
  expect(logged).toEqual(['Finder playback reader proxy direct'])
})

test('a host cannot give the site a page to run', async () => {
  const { opened, hooks } = await casa(useFixture(), { streams: [link()] })
  const path = await opened()
  hooks.host = () =>
    new Response('<script>', { headers: { 'content-type': 'text/html' } })
  const reply = await video(path)
  expect(reply.headers.get('content-type')).toBe('application/octet-stream')
  expect(reply.headers.get('content-security-policy')).toBe(
    "default-src 'none'; sandbox",
  )
})

test('a range separates proxy work from the wait for upstream headers', async () => {
  const { opened, hooks, signedIn } = await casa(useFixture(), {
    streams: [link()],
  })
  const path = await opened()
  let now = 0
  vi.spyOn(performance, 'now').mockImplementation(() => now)
  signedIn.mockImplementation(async () => {
    now += 300
    return tvOwner
  })
  hooks.host = (asked) => {
    now += 1200
    return host(asked)
  }
  const part = await video(path, range('bytes=4-8'))
  expect(await part.text()).toBe('bytes')
  expect(part.headers.get('server-timing')).toBe(
    'finder-proxy;dur=300, finder-upstream;dur=1200',
  )
})

const master = 'https://mediafusion.test/public/SECRET/master.m3u8'
const playlist = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=800000\nmain.m3u8\n'
const app = {
  torrents: true,
  sources: true,
  pressed: true,
  waits: true,
  step: true,
  failedFiles: [],
  capabilities: { linkHeaders: true },
}
const configuredList = {
  ...link({ filename: 'Filme.1080p.m3u8' }),
  url: master,
}

test('private HLS plays through the paired device only, including nested lists and seeks', async () => {
  const { device, deviceToken, signedIn, asked, hooks } = await casa(
    useFixture(),
    { configured: [configuredList] },
  )
  hooks.host = ({ url, method, headers }) => {
    if (method === 'HEAD') return new Response(null)
    if (url === master) return new Response(playlist)
    if (url.endsWith('/main.m3u8'))
      return new Response(
        '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\nchunk.ts\n',
      )
    return media('segment')({ url, method, headers })
  }
  const played = await device(app)
  expect(played.url).toMatch(
    /^https:\/\/finder\.example\/api\/video\/[\w-]{43}\.m3u8$/,
  )
  expect(JSON.stringify(played)).not.toMatch(
    /SECRET|mediafusion\.test|vod\.example/,
  )
  const root = new URL(played.url!).pathname
  signedIn.mockResolvedValue(null)
  const proof = createHmac('sha256', deviceToken).update(root).digest('base64')
  const get = (path: string, extra = {}) =>
    video(path, { headers: { 'x-finder-video': proof, ...extra } })
  const child = async (path: string) => {
    const reply = await get(path)
    expect(reply.headers.get('cache-control')).toBe('no-store')
    expect(reply.headers.get('content-type')).toContain('mpegurl')
    const text = await reply.text()
    expect(text).not.toMatch(/SECRET|mediafusion|\.ts/)
    return text.trim().split('\n').at(-1)!
  }
  const nested = await child(root)
  const piece = await child(nested)
  expect(await child(nested)).toBe(piece)
  asked.length = 0
  expect((await video(piece)).status).toBe(401)
  expect((await get(piece, { 'x-finder-video': 'other' })).status).toBe(403)
  expect(asked).toHaveLength(0)
  const part = await get(piece, { range: 'bytes=3-5' })
  expect([part.status, await part.text()]).toEqual([206, 'men'])
  expect(asked[0]!.headers).not.toHaveProperty('x-finder-video')
  hooks.host = (req) =>
    media(movie)(
      req.headers['if-match']
        ? req
        : { ...req, headers: { range: 'bytes=3-5' } },
    )
  for (const range of ['bytes=8-10', 'bytes=3-', 'bytes=-3', 'bytes=3-99'])
    expect((await get(piece, { range })).status).toBe(502)
  hooks.host = (req) =>
    media(movie)(
      req.headers.range?.startsWith('bytes=-')
        ? { ...req, headers: { range: 'bytes=17-' } }
        : req,
    )
  for (const range of ['bytes=17-', 'bytes=-3', 'bytes=17-99']) {
    const tail = await get(piece, { range })
    expect([tail.status, await tail.text()]).toEqual([206, 'ilm'])
  }
  later(6 * HOUR)
  expect((await get(piece)).status).toBe(404)
})

test('private HLS strips addon headers across origins and rejects invalid keys and playlists disguised as pieces', async () => {
  const { device, deviceToken, hooks, asked } = await casa(useFixture(), {
    configured: [
      {
        ...configuredList,
        behaviorHints: {
          ...configuredList.behaviorHints,
          proxyHeaders: { request: { Referer: 'https://example.org/' } },
        },
      },
    ],
  })
  const list =
    '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXT-X-KEY:METHOD=AES-128,URI="key"\n#EXT-X-MAP:URI="init"\n#EXTINF:6,\nchunk\n'
  let key = '0123456789abcdef'
  hooks.host = ({ url, method }) => {
    if (method === 'HEAD') return new Response(null)
    if (url === master) return new Response(list)
    if (url.endsWith('/key')) return new Response(key)
    if (url.endsWith('/init'))
      return Response.redirect('https://other.example/init.mp4')
    if (url.endsWith('.mp4')) return new Response(movie)
    return new Response(playlist, {
      headers: { 'content-type': 'application/octet-stream' },
    })
  }
  const root = new URL((await device(app)).url!).pathname
  const headers = {
    'x-finder-video': createHmac('sha256', deviceToken)
      .update(root)
      .digest('base64'),
  }
  const get = (path: string) => video(path, { headers })
  const text = await (await get(root)).text()
  const [secret, init, piece] = text.match(/\/api\/video\/[\w-]+/g)!
  expect(await (await get(secret!)).text()).toBe(key)
  expect(await (await get(init!)).text()).toBe(movie)
  expect(asked.at(-1)!.headers).not.toHaveProperty('referer')
  key = 'invalid'
  expect((await get(secret!)).status).toBe(502)
  expect((await get(piece!)).status).toBe(502)
  hooks.host = media(
    '#EXTM3U\n#EXTINF:6,\nhttps://mediafusion.test/public/SECRET/chunk',
  )
  expect(
    (await video(piece!, { headers: { ...headers, range: 'bytes=16-' } }))
      .status,
  ).toBe(502)
  hooks.host = () => Response.redirect('https://other.example/public/key')
  const before = asked.length
  expect((await get(secret!)).status).toBe(502)
  expect(asked).toHaveLength(before + 1)
})

test('unsafe private HLS references give way to the next direct file', async () => {
  const safe = 'https://other.example/film.mp4'
  const { device, deviceToken, hooks, asked } = await casa(useFixture(), {
    configured: [
      configuredList,
      { ...link({ filename: 'Film.720p.mp4' }), url: safe, name: '720p' },
    ],
  })
  hooks.host = ({ method }) =>
    method === 'HEAD'
      ? new Response(null)
      : new Response(
          playlist.replace(
            'main.m3u8',
            'https://other.example/public/main.m3u8',
          ),
        )
  const fallback = await device(app)
  expect(fallback.url).toMatch(/\/api\/video\/[\w-]{43}$/)
  hooks.host = media(movie)
  const reply = await video(new URL(fallback.url!).pathname, {
    headers: { cookie: '__Host-tv=' + deviceToken },
  })
  expect(asked.at(-1)?.url).toBe(safe)
  expect(await reply.text()).toBe(movie)
  expect(asked.some((one) => one.url === master && one.method === 'GET')).toBe(
    true,
  )
})

test('private HLS stays private after a redirect and cancels the subtitle stream with the reader', async () => {
  const { device, deviceToken, hooks, asked } = await casa(useFixture(), {
    configured: [configuredList],
  })
  const final = 'https://video.example/show/list.m3u8'
  let cancelled = false
  hooks.host = ({ url, method }) => {
    if (url === master) return Response.redirect(final)
    if (method === 'HEAD') return new Response(null)
    if (url === final)
      return new Response(
        playlist
          .replace(
            '#EXT-X-STREAM-INF',
            '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="Português",URI="texts.m3u8"\n#EXT-X-STREAM-INF',
          )
          .replace('800000', '800000,SUBTITLES="subs"'),
      )
    if (url.endsWith('texts.m3u8'))
      return new Response(
        '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\ncues.vtt\n',
      )
    return new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode(
              'WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nOlá',
            ),
          )
        },
        cancel() {
          cancelled = true
        },
      }),
      { headers: { 'content-type': 'text/vtt' } },
    )
  }
  const played = await device(app)
  expect(played.url).toContain('/api/video/')
  const root = new URL(played.url!).pathname
  const get = (path: string) =>
    video(path, { headers: { cookie: '__Host-tv=' + deviceToken } })
  const list = await (await get(root)).text()
  const subtitles = /URI="([^"]+)"/.exec(list)![1]!
  const piece = (await (await get(subtitles)).text()).trim().split('\n').at(-1)!
  const cues = await get(piece)
  expect(asked.at(-1)?.url).toBe('https://video.example/show/cues.vtt')
  expect(cues.headers.get('content-type')).toBe('text/vtt')
  await cues.body!.cancel()
  expect(cancelled).toBe(true)
  let version = '"v1"'
  hooks.host = async (req) => {
    const etag = req.headers['if-match'] ? version : '"v1"'
    const reply = await media('WEBVTT\n\nCues', etag)(req)
    reply.headers.set('content-type', 'text/vtt')
    return reply
  }
  const seek = () =>
    video(piece, {
      headers: { cookie: '__Host-tv=' + deviceToken, range: 'bytes=3-5' },
    })
  const part = await seek()
  expect([part.status, await part.text()]).toEqual([206, 'VTT'])
  expect(part.headers.get('content-type')).toBe('text/vtt')
  version = '"v2"'
  expect((await seek()).status).toBe(502)
})

test('private HLS skips Portuguese commentary for Portuguese dialogue', async () => {
  const next = 'https://mediafusion.test/public/SECRET/next.m3u8'
  const { device, deviceToken, hooks, asked } = await casa(useFixture(), {
    configured: [
      configuredList,
      {
        ...link({ filename: 'Film.720p.m3u8' }),
        url: next,
        name: '720p',
      },
    ],
  })
  hooks.host = ({ method, url }) => {
    if (method === 'HEAD') return new Response(null)
    const name = url === master ? 'Director Commentary' : 'Dialogue'
    return new Response(
      '#EXTM3U\n' +
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="English",LANGUAGE="en",URI="en.m3u8"\n' +
        '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="unused",NAME="Dialogue",LANGUAGE="pt",URI="unused.m3u8"\n' +
        `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="SECRET ${name}",LANGUAGE="pt",URI="pt.m3u8"\n` +
        '#EXT-X-STREAM-INF:BANDWIDTH=800000,AUDIO="a"\nmain.m3u8\n',
    )
  }
  const played = await device({ ...app, requestedAudio: 'pt' })
  expect(
    asked.filter((one) => one.method === 'GET').map((one) => one.url),
  ).toEqual([master, next])
  expect(played.status).toBe(200)
  expect(JSON.stringify(played)).not.toMatch(/SECRET|Commentary|Dialogue/)
  const reply = await video(new URL(played.url!).pathname, {
    headers: { cookie: '__Host-tv=' + deviceToken },
  })
  expect(asked.at(-1)?.url).toBe(next)
  expect(reply.status).toBe(200)
  const text = await reply.text()
  expect(text).toContain('LANGUAGE="pt"')
  expect(text).not.toMatch(/SECRET|Commentary|Dialogue/)
})

test('a private HLS refresh never hands the player an addon address in audio metadata', async () => {
  const { device, deviceToken, hooks } = await casa(useFixture(), {
    configured: [configuredList],
  })
  let body = playlist
  hooks.host = ({ url, method }) =>
    url === master
      ? Response.redirect('https://video.example/list.m3u8')
      : new Response(method === 'HEAD' ? null : body)
  const root = new URL((await device(app)).url!).pathname
  body = playlist
    .replace(
      '#EXT-X-STREAM-INF',
      '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="mediafusion.test/public/SECRET",LANGUAGE="pt-BR",URI="audio.m3u8"\n#EXT-X-STREAM-INF',
    )
    .replace('800000', '800000,AUDIO="a"')
  const reply = await video(root, {
    headers: { cookie: '__Host-tv=' + deviceToken },
  })
  expect(reply.status).toBe(200)
  const text = await reply.text()
  expect(text).not.toMatch(/mediafusion|SECRET|public/)
  expect(text).toContain('LANGUAGE="pt-BR"')
  const audio = /URI="([^"]+)"/.exec(text)![1]!
  body = '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\naudio.aac\n'
  const nested = await video(audio, {
    headers: { cookie: '__Host-tv=' + deviceToken },
  })
  expect(nested.status).toBe(200)
  expect(await nested.text()).not.toContain('audio.aac')
})

test('a shared signed CDN master authorizes its audio group, variants and PT-BR cues under one grant', async () => {
  const cdn = 'https://video.example/show/master.m3u8?ticket=SECRET'
  const { device, deviceToken, hooks, asked } = await casa(useFixture(), {
    configured: [{ ...configuredList, title: 'Filme Japanese', url: cdn }],
  })
  const cue = 'WEBVTT\n\n00:00:01.000 --> 00:00:03.000\nA declaração.\n'
  hooks.host = ({ method, url }) => {
    if (method === 'HEAD') return new Response(null)
    if (url === cdn)
      return new Response(
        [
          '#EXTM3U',
          '#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="a",NAME="SECRET",LANGUAGE="ja",URI="audio.m3u8"',
          '#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="s",NAME="Português",LANGUAGE="pt-BR",URI="subs.m3u8"',
          '#EXT-X-STREAM-INF:BANDWIDTH=800000,AUDIO="a",SUBTITLES="s"',
          'main.m3u8',
          '#EXT-X-STREAM-INF:BANDWIDTH=400000,AUDIO="a",SUBTITLES="s"',
          'low.m3u8',
        ].join('\n') + '\n',
      )
    if (url.endsWith('.m3u8')) {
      const piece = url.endsWith('subs.m3u8') ? 'cue.vtt' : 'segment.ts'
      return new Response(
        '#EXTM3U\n#EXT-X-TARGETDURATION:6\n#EXTINF:6,\n' + piece + '\n',
      )
    }
    if (url.endsWith('.vtt'))
      return new Response(cue, { headers: { 'content-type': 'text/vtt' } })
    return new Response('segment')
  }
  const played = await device({ ...app, requestedAudio: 'ja' })
  expect(JSON.stringify(played)).not.toMatch(/SECRET|video\.example|ticket=/)
  const root = new URL(played.url!).pathname
  expect(root).toMatch(/\.m3u8$/)
  const proof = createHmac('sha256', deviceToken).update(root).digest('base64')
  const readPath = async (path: string) => {
    const result = await video(path, { headers: { 'x-finder-video': proof } })
    expect(result.status).toBe(200)
    const text = await result.text()
    expect(text).not.toMatch(/SECRET|video\.example|ticket=/)
    return text
  }
  const masterText = await readPath(root)
  const paths = masterText.match(/\/api\/video\/[\w-]+\.m3u8/g)!
  expect(paths).toHaveLength(4)
  for (const [index, name] of ['audio', 'subs', 'main', 'low'].entries()) {
    const list = await readPath(paths[index]!)
    expect(asked.at(-1)?.url).toBe(
      'https://video.example/show/' + name + '.m3u8',
    )
    const piece = list.trim().split('\n').at(-1)!
    expect(
      (await video(piece, { headers: { 'x-finder-video': 'other' } })).status,
    ).toBe(403)
    expect(await readPath(piece)).toBe(name === 'subs' ? cue : 'segment')
  }
})
