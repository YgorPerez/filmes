import { outsideLog } from '../../test/outside-log'
import { readFileSync } from 'node:fs'
import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import {
  findSubtitles,
  forgetHouseholdSubtitles,
  moreLanguages,
  forgetSubtitles,
  subtitleFile,
  type LoginReader,
} from './index'
import { Route } from '../../src/routes/api/legendas/$file'
import { openSubtitlesStatus } from './opensubtitles-com'
import { forgetSync, syncedSubtitles } from './sync'
import { zipSubtitles } from './zip'

// The sources after Stremio's OpenSubtitles v3 (#1956), from recorded
// answers: v3 has only English for these titles, so pt-BR goes on to
// OpenSubtitles.com, then Subdl, then SubSource.

const recorded = (name: string) =>
  readFileSync(
    new URL(
      '../../../tests/fixture/gravacoes/legendas/' + name,
      import.meta.url,
    ),
  )
const answer = (name: string, status = 200) =>
  new Response(recorded(name), { status })

const NOSFERATU = { imdb: 'tt0013442', hash: '0123456789abcdef', size: 1000 }
const THE_GENERAL = { imdb: 'tt0017925' }
const ESTACAO_NORTE = { imdb: 'tt9050703', season: 2, episode: 3 }
const A = 'casa-a'
const B = 'casa-b'
const LOGIN = { username: 'casa-do-bruno', password: 'fake-password' }
type Get = (args: {
  params: { file: string }
  request: Request
}) => Promise<Response>
/** What a player gets from the subtitle's address, and whether a cache may
 * keep it for good. */
async function get(id: string) {
  const { GET } = (
    Route.options as unknown as { server: { handlers: { GET: Get } } }
  ).server.handlers
  const reply = await GET({
    params: { file: id + '.vtt' },
    request: new Request(`https://finder.example/api/legendas/${id}.vtt`),
  })
  const cache = reply.headers.get('cache-control') ?? ''
  return { vtt: await reply.text(), forGood: cache.includes('immutable') }
}
const checkLogin = async (login: typeof LOGIN) =>
  (await openSubtitlesStatus(login, new AbortController().signal)).state

beforeEach(() => {
  forgetSubtitles()
  forgetSync()
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', 'fake-app-key')
  vi.stubEnv('FILMES_SUBDL_CHAVE', 'fake-subdl-key')
  vi.stubEnv('FILMES_SUBSOURCE_CHAVE', 'fake-subsource-key')
  onTestFinished(() => {
    vi.unstubAllEnvs()
    vi.unstubAllGlobals()
  })
})

type Asked = { url: URL; init?: RequestInit }

const byImdb =
  (param: string, imdb: string, found: string, none: string) => (url: URL) =>
    url.searchParams.get(param) === imdb ? found : none

const OPENSUBTITLES: Record<string, string> = {
  login: 'opensubtitles-com-login.json',
  download: 'opensubtitles-com-download.json',
  user: 'opensubtitles-com-user-info.json',
}
const SUBSOURCE: Record<string, string> = {
  search: 'subsource-search-tt9050703-season-2.json',
  subtitles: 'subsource-subtitles-98765.json',
}
const last = (url: URL) => url.pathname.split('/').at(-1) ?? ''

/** The recording each host answers with. */
const ROUTES: Record<string, (url: URL) => string> = {
  'opensubtitles-v3.strem.io': () => 'opensubtitles-v3-english-only.json',
  'api.opensubtitles.com': (url) =>
    OPENSUBTITLES[last(url)] ??
    byImdb(
      'imdb_id',
      '13442',
      'opensubtitles-com-subtitles-tt0013442.json',
      'opensubtitles-com-subtitles-empty.json',
    )(url),
  'www.opensubtitles.com': () => 'opensubtitles-com-4600003.srt',
  'api.subdl.com': byImdb(
    'imdb_id',
    'tt0017925',
    'subdl-movie-tt0017925.json',
    'subdl-empty.json',
  ),
  'dl.subdl.com': () => 'subdl-3000002-3100002.zip',
  'api.subsource.net': (url) => SUBSOURCE[last(url)] ?? 'subsource-555002.zip',
}

/** Every source answers from its recordings. */
function stub(override?: (url: URL) => Response | undefined) {
  const asked: Asked[] = []
  vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
    const url = new URL(input)
    asked.push({ url, init })
    const route = ROUTES[url.host]
    return (
      override?.(url) ??
      (route ? answer(route(url)) : new Response(null, { status: 404 }))
    )
  })
  return asked
}

const hosts = (asked: Asked[]) => asked.map((a) => a.url.host)

test('with no pt-BR on v3, OpenSubtitles.com answers: the file matched by its hash first, then pt-BR before pt', async () => {
  const asked = stub()
  const found = await findSubtitles(NOSFERATU, 'pt-BR', { household: A })
  expect(found[0]).toMatchObject({
    provider: 'OpenSubtitles',
    release: 'Nosferatu.1922.1080p.BluRay.x264',
    fps: 23.976,
    hearingImpaired: false,
  })

  expect(found.map((s) => [s.match, s.language])).toEqual([
    ['hash', 'pt-BR'],
    ['imdb', 'pt-BR'],
    ['imdb', 'pt'],
  ])
  expect(hosts(asked)).toEqual([
    'opensubtitles-v3.strem.io',
    'api.opensubtitles.com',
  ])
  const search = asked[1]!.url
  expect(search.search).toBe(
    '?imdb_id=13442&languages=pt-br%2Cpt-pt&moviehash=0123456789abcdef',
  )
  expect(new Headers(asked[1]!.init?.headers).get('api-key')).toBe(
    'fake-app-key',
  )
})

test.each([404, 200])(
  'an unusable v3 file (%i) falls through to Brazilian Subdl dialogue',
  async (status) => {
    const lines = outsideLog()
    const asked = stub((url) => {
      if (url.host === 'opensubtitles-v3.strem.io')
        return Response.json({
          subtitles: [{ lang: 'pob', url: 'https://example.org/broken' }],
        })
      if (url.host === 'example.org') return new Response('private', { status })
      return undefined
    })
    const [first] = await findSubtitles(THE_GENERAL, 'pt-BR', { household: A })
    expect(hosts(asked)).toEqual(['opensubtitles-v3.strem.io'])
    expect(await get(first!.id)).toEqual({ vtt: FROM_SUBDL, forGood: false })
    expect(hosts(asked)).not.toContain('api.subsource.net')
    expect(lines()).toEqual([
      'outside: v3 subtitle file: ' +
        (status === 404 ? 'status 404' : 'malformed'),
    ])
  },
)

test('signs alone on v3 and OpenSubtitles.com do not hide full Brazilian dialogue', async () => {
  stub((url) => {
    if (url.host === 'opensubtitles-v3.strem.io')
      return Response.json({
        subtitles: [
          {
            lang: 'pob',
            movieReleaseName: 'Signs & Songs',
            url: 'https://example.org/signs',
          },
        ],
      })
    if (url.host === 'api.opensubtitles.com')
      return Response.json({
        data: [
          {
            attributes: {
              language: 'pt-br',
              release: 'Forced',
              files: [{ file_id: 1 }],
            },
          },
        ],
      })
    return undefined
  })
  const [full] = await findSubtitles(THE_GENERAL, 'pt-BR', { household: A })
  expect(full?.provider).toBe('Subdl')
})

test('the ten-file cap keeps complete Brazilian dialogue ahead of generic and signs hash hits', async () => {
  stub((url) =>
    url.host === 'opensubtitles-v3.strem.io'
      ? Response.json({
          subtitles: [
            ...Array.from({ length: 10 }, (_, i) => ({
              lang: 'por',
              m: 'h',
              url: 'https://example.org/' + i,
            })),
            {
              lang: 'pob',
              m: 'h',
              movieReleaseName: 'Signs',
              url: 'https://example.org/signs',
            },
            {
              lang: 'pob',
              movieReleaseName: 'Full',
              url: 'https://example.org/full',
            },
          ],
        })
      : undefined,
  )
  const found = await findSubtitles(NOSFERATU, 'pt-BR', { household: A })
  expect(found).toHaveLength(10)
  expect(found[0]).toMatchObject({ language: 'pt-BR', release: 'Full' })
  expect(found[1]?.language).toBe('pt')
})

test('a failed full track cannot silently turn into signs before the next dialogue track', async () => {
  vi.stubEnv('FILMES_SUBDL_CHAVE', '')
  vi.stubEnv('FILMES_SUBSOURCE_CHAVE', '')
  const asked = stub((url) => {
    if (url.host === 'opensubtitles-v3.strem.io')
      return Response.json({
        subtitles: [
          { lang: 'pob', url: 'https://example.org/broken' },
          { lang: 'pob', url: 'https://example.org/full' },
        ],
      })
    if (url.host === 'api.opensubtitles.com' && last(url) === 'subtitles')
      return Response.json({
        data: [
          {
            attributes: {
              language: 'pt-br',
              release: 'Signs',
              files: [{ file_id: 1 }],
            },
          },
        ],
      })
    if (last(url) === 'full') return new Response(FROM_SUBDL)
    return undefined
  })
  const [broken, full] = await findSubtitles(THE_GENERAL, 'pt-BR', {
    household: A,
  })
  expect((await get(broken!.id)).vtt).toBe('Not found')
  expect(openSubtitlesDownloads(asked)).toHaveLength(0)
  expect((await get(full!.id)).vtt).toBe(FROM_SUBDL)
})

test('successful v3 downloads remain shared even with private fallback enabled', async () => {
  const asked = stub((url) => {
    if (url.host === 'opensubtitles-v3.strem.io')
      return Response.json({
        subtitles: [{ lang: 'pob', url: 'https://example.org/shared' }],
      })
    if (url.host === 'example.org') return new Response(FROM_SUBDL)
    return undefined
  })
  for (const household of [A, B]) {
    const [first] = await findSubtitles(THE_GENERAL, 'pt-BR', { household })
    expect(await get(first!.id)).toEqual({ vtt: FROM_SUBDL, forGood: true })
  }
  expect(hosts(asked)).toEqual(['opensubtitles-v3.strem.io', 'example.org'])
})

test('a broken v3 address can spend only its own Casa login and never caches a private stand-in', async () => {
  const login = vi.fn<LoginReader>(async () => LOGIN)
  const other = vi.fn<LoginReader>(async () => null)
  const asked = stub((url) =>
    url.host === 'opensubtitles-v3.strem.io'
      ? Response.json({
          subtitles: [{ lang: 'pob', url: 'https://example.org/broken' }],
        })
      : undefined,
  )
  const [own] = await findSubtitles(NOSFERATU, 'pt-BR', { household: A, login })
  const [theirs] = await findSubtitles(NOSFERATU, 'pt-BR', {
    household: B,
    login: other,
  })
  expect(own!.id).not.toBe(theirs!.id)
  expect(await get(own!.id)).toMatchObject({
    forGood: false,
    vtt: expect.stringContaining('O conde'),
  })
  expect(login).toHaveBeenCalledOnce()
  expect(other).not.toHaveBeenCalled()
  expect(await get(theirs!.id)).toMatchObject({
    forGood: false,
    vtt: expect.stringContaining('O conde'),
  })
  expect(
    openSubtitlesDownloads(asked).map(({ init }) =>
      new Headers(init?.headers).has('authorization'),
    ),
  ).toEqual([true, false])
})

test('empty WebVTT and duplicate offers consume one attempt before trying another provider', async () => {
  const broken = { lang: 'pob', url: 'https://example.org/broken' }
  const asked = stub((url) => {
    if (url.host === 'opensubtitles-v3.strem.io')
      return Response.json({ subtitles: [broken, broken] })
    if (url.host === 'example.org') return new Response('WEBVTT\n\nno cues')
    return undefined
  })
  const found = await findSubtitles(THE_GENERAL, 'pt-BR', { household: A })
  expect(found).toHaveLength(1)
  expect(await get(found[0]!.id)).toEqual({ vtt: FROM_SUBDL, forGood: false })
  expect(hosts(asked).filter((host) => host === 'example.org')).toHaveLength(1)
})

test('generic Portuguese on v3 still lets the player fetch Brazilian cues from Subdl', async () => {
  const asked = stub((url) =>
    url.host === 'opensubtitles-v3.strem.io'
      ? Response.json({
          subtitles: [{ lang: 'por', url: 'https://example.org/generic' }],
        })
      : undefined,
  )
  const found = await findSubtitles(THE_GENERAL, 'pt-BR', { household: A })
  expect(found[0]).toMatchObject({ provider: 'Subdl', language: 'pt-BR' })
  expect((await get(found[0]!.id)).vtt).toContain(
    '00:00:10.000 --> 00:00:12.000',
  )
  expect(hosts(asked)).not.toContain('api.subsource.net')
})

test('a timeout and absent credentials leave playback without captions until a key becomes available', async () => {
  const lines = outsideLog()
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', '')
  vi.stubEnv('FILMES_SUBDL_CHAVE', '')
  vi.stubEnv('FILMES_SUBSOURCE_CHAVE', '')
  const asked = stub((url) => {
    if (url.host === 'opensubtitles-v3.strem.io')
      throw new DOMException('private', 'TimeoutError')
    return undefined
  })
  expect(await findSubtitles(THE_GENERAL, 'pt-BR', { household: A })).toEqual(
    [],
  )
  expect(hosts(asked)).toEqual(['opensubtitles-v3.strem.io'])
  expect(lines()).toEqual(['outside: v3 subtitles: timeout'])
  vi.stubEnv('FILMES_SUBDL_CHAVE', 'new-key')
  expect(
    (await findSubtitles(THE_GENERAL, 'pt-BR', { household: A }))[0]?.language,
  ).toBe('pt-BR')
})

test('a quota refusal skips generic SubDL for a Brazilian SubSource stand-in', async () => {
  stub((url) => {
    if (url.host === 'api.opensubtitles.com')
      return last(url) === 'download'
        ? answer('opensubtitles-com-download-quota.json', 406)
        : answer('opensubtitles-com-subtitles-tt0013442.json')
    if (url.host === 'api.subdl.com')
      return Response.json({
        subtitles: [{ language: 'PT', url: '/subtitle/3000001.zip' }],
      })
    return undefined
  })
  const [first] = await findSubtitles(ESTACAO_NORTE, 'pt-BR', { household: A })
  expect((await get(first!.id)).vtt).toContain('00:00:05.000')
})

test('a provider refusal is logged safely and retried instead of caching an empty answer', async () => {
  const lines = outsideLog()
  vi.stubEnv('FILMES_SUBSOURCE_CHAVE', '')
  let refused = true
  stub((url) =>
    url.host === 'api.subdl.com' && refused
      ? Response.json({ status: false, error: 'private' })
      : undefined,
  )
  expect(await findSubtitles(THE_GENERAL, 'pt-BR', { household: A })).toEqual(
    [],
  )
  expect(lines()).toEqual(['outside: subdl subtitles: refused'])
  refused = false
  expect(
    (await findSubtitles(THE_GENERAL, 'pt-BR', { household: A }))[0]?.language,
  ).toBe('pt-BR')
})

test('a cached miss still reaches a newly enabled provider and expires before a positive hit', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  onTestFinished(() => void vi.useRealTimers())
  vi.stubEnv('FILMES_SUBDL_CHAVE', '')
  vi.stubEnv('FILMES_SUBSOURCE_CHAVE', '')
  let available = false
  const asked = stub((url) =>
    available && url.host === 'api.opensubtitles.com'
      ? answer('opensubtitles-com-subtitles-tt0013442.json')
      : undefined,
  )
  const search = () => findSubtitles(THE_GENERAL, 'pt-BR', { household: A })
  expect(await search()).toEqual([])
  vi.stubEnv('FILMES_SUBDL_CHAVE', 'new-key')
  expect((await search())[0]?.provider).toBe('Subdl')
  expect(hosts(asked)).toEqual([
    'opensubtitles-v3.strem.io',
    'api.opensubtitles.com',
    'api.subdl.com',
  ])
  available = true
  vi.setSystemTime(Date.now() + 6 * 60_000)
  expect((await search())[0]?.provider).toBe('OpenSubtitles')
})

test('an unsuccessful SubSource response leaves the player with the generic fallback and a safe reason', async () => {
  const lines = outsideLog()
  stub((url) => {
    if (url.host === 'opensubtitles-v3.strem.io')
      return Response.json({
        subtitles: [{ lang: 'por', url: 'https://example.org/generic' }],
      })
    if (url.host === 'api.subsource.net')
      return Response.json({ success: false, message: 'private' })
    return undefined
  })
  const found = await findSubtitles(ESTACAO_NORTE, 'pt-BR', { household: A })
  expect(found.map((offer) => offer.language)).toEqual(['pt'])
  expect(lines()).toEqual(['outside: subsource subtitles: refused'])
})

test('a language v3 has is not asked anywhere else', async () => {
  const asked = stub()
  expect(await findSubtitles(NOSFERATU, 'en', { household: A })).toHaveLength(1)
  expect(hosts(asked)).toEqual(['opensubtitles-v3.strem.io'])
})

test('the Casa login pays the OpenSubtitles.com download, and the same Casa gets its copy without downloading again', async () => {
  const asked = stub()
  const login = vi.fn<LoginReader>(async () => LOGIN)
  const [first] = await findSubtitles(NOSFERATU, 'pt-BR', {
    household: A,
    login,
  })

  const vtt = await subtitleFile(first!.id)
  expect(vtt).toBe(
    'WEBVTT\n\n00:01:02.000 --> 00:01:04.500\nO conde não bebe vinho à toa.\n',
  )
  const logIn = asked.find((a) => a.url.pathname.endsWith('/login'))!
  expect(JSON.parse(logIn.init?.body as string)).toEqual(LOGIN)
  const download = asked.find((a) => a.url.pathname.endsWith('/download'))!
  expect(JSON.parse(download.init?.body as string)).toEqual({
    file_id: 4600003,
  })
  expect(new Headers(download.init?.headers).get('authorization')).toBe(
    'Bearer fake-recorded-token',
  )

  const before = asked.length
  const [again] = await findSubtitles(NOSFERATU, 'pt-BR', { household: A })
  expect(again!.id).toBe(first!.id)
  expect(await subtitleFile(again!.id)).toBe(vtt)
  expect(asked).toHaveLength(before)
})

test("another Casa asking for the same OpenSubtitles.com file downloads it again, on its own account, and never reads the first Casa's copy", async () => {
  const asked = stub()
  const [first] = await findSubtitles(NOSFERATU, 'pt-BR', { household: A })
  await subtitleFile(first!.id)
  const downloads = () =>
    asked.filter((a) => a.url.pathname.endsWith('/download'))
  expect(downloads()).toHaveLength(1)

  const login = vi.fn<LoginReader>(async () => LOGIN)
  const [theirs] = await findSubtitles(NOSFERATU, 'pt-BR', {
    household: B,
    login,
  })
  expect(theirs!.id).not.toBe(first!.id)
  expect(await subtitleFile(theirs!.id)).toMatch(/^WEBVTT/)
  expect(downloads()).toHaveLength(2)
  expect(new Headers(downloads()[1]!.init?.headers).get('authorization')).toBe(
    'Bearer fake-recorded-token',
  )
  expect(new Headers(downloads()[0]!.init?.headers).has('authorization')).toBe(
    false,
  )
})

test('a file from the other sources is still downloaded once for every Casa', async () => {
  const asked = stub()
  const [first] = await findSubtitles(THE_GENERAL, 'pt-BR', { household: A })
  const vtt = await subtitleFile(first!.id)
  const before = asked.length
  const [theirs] = await findSubtitles(THE_GENERAL, 'pt-BR', { household: B })
  expect(theirs!.id).toBe(first!.id)
  expect(await subtitleFile(theirs!.id)).toBe(vtt)
  expect(asked).toHaveLength(before)
})

test('a Casa that kept an old password for the same user never rides the token another Casa got', async () => {
  const asked: Asked[] = stub((url) => {
    if (!url.pathname.endsWith('/login')) return undefined
    const body = asked.at(-1)?.init?.body
    const sent = JSON.parse(typeof body === 'string' ? body : '{}') as {
      password?: string
    }
    return sent.password === LOGIN.password
      ? undefined
      : answer('opensubtitles-com-login-refused.json', 401)
  })
  expect(await checkLogin(LOGIN)).toBe('active')
  const stale = { ...LOGIN, password: 'old-password' }
  const [first] = await findSubtitles(NOSFERATU, 'pt-BR', {
    household: A,
    login: async () => stale,
  })

  expect(await subtitleFile(first!.id)).toBeNull()
  expect(asked.some((a) => a.url.pathname.endsWith('/download'))).toBe(false)
})

/** OpenSubtitles.com refuses the first token it gave, and `again` answers
 * the logins after the first. */
function stubRefusedToken(again: () => Response) {
  let logins = 0
  const asked: Asked[] = stub((url) => {
    if (last(url) === 'login') return (logins += 1) === 1 ? undefined : again()
    const sent = new Headers(asked.at(-1)!.init?.headers).get('authorization')
    return last(url) === 'download' && sent === 'Bearer fake-recorded-token'
      ? new Response(null, { status: 401 })
      : undefined
  })
  return {
    logins: () => logins,
    paidBy: () =>
      asked
        .filter((a) => last(a.url) === 'download')
        .map((a) => new Headers(a.init?.headers).get('authorization')),
  }
}

test('a kept token OpenSubtitles.com refuses is dropped: the same download logs in again and goes on the new token, never on the anonymous quota', async () => {
  const { logins, paidBy } = stubRefusedToken(() =>
    Response.json({ token: 'renewed-token' }),
  )
  expect(await checkLogin(LOGIN)).toBe('active')
  const login: LoginReader = async () => LOGIN
  const found = await findSubtitles(NOSFERATU, 'pt-BR', { household: A, login })
  expect(await subtitleFile(found[0]!.id)).toMatch(/^WEBVTT/)
  expect(await subtitleFile(found[1]!.id)).toMatch(/^WEBVTT/)
  expect(paidBy()).toEqual([
    'Bearer fake-recorded-token',
    'Bearer renewed-token',
    'Bearer renewed-token',
  ])
  expect(logins()).toBe(2)
})

test('a Casa whose account OpenSubtitles.com no longer takes gets no file from there, and spends no anonymous download', async () => {
  const lines = outsideLog()
  const { paidBy } = stubRefusedToken(() =>
    answer('opensubtitles-com-login-refused.json', 401),
  )
  expect(await checkLogin(LOGIN)).toBe('active')
  const login: LoginReader = async () => LOGIN
  const [first] = await findSubtitles(NOSFERATU, 'pt-BR', {
    household: A,
    login,
  })
  expect(await subtitleFile(first!.id)).toBeNull()
  expect(paidBy()).toEqual(['Bearer fake-recorded-token'])
  expect(lines()).toEqual(['outside: opensubtitles.com subtitle file: refused'])
})

test('without a Casa login the download goes on the app key alone', async () => {
  const asked = stub()
  const [first] = await findSubtitles(NOSFERATU, 'pt-BR', { household: A })
  expect(await subtitleFile(first!.id)).toMatch(/^WEBVTT/)
  const download = asked.find((a) => a.url.pathname.endsWith('/download'))!
  expect(new Headers(download.init?.headers).has('authorization')).toBe(false)
  expect(asked.some((a) => a.url.pathname.endsWith('/login'))).toBe(false)
})

/** OpenSubtitles.com's search finds Nosferatu and refuses the app key's anonymous
 * downloads, its quota spent; Subdl has the title too. */
function stubSpentQuota() {
  const asked: Asked[] = stub((url) => {
    if (url.host === 'api.subdl.com')
      return answer('subdl-movie-tt0017925.json')
    if (last(url) !== 'download' || url.host !== 'api.opensubtitles.com')
      return undefined
    return new Headers(asked.at(-1)!.init?.headers).has('authorization')
      ? undefined
      : answer('opensubtitles-com-download-quota.json', 406)
  })
  return asked
}
const FROM_SUBDL =
  'WEBVTT\n\n00:00:10.000 --> 00:00:12.000\nA locomotiva não é só força: é a única paixão do maquinista.\n'
const openSubtitlesDownloads = (asked: Asked[]) =>
  asked.filter(
    (a) => a.url.host === 'api.opensubtitles.com' && last(a.url) === 'download',
  )

test('without a Casa account, a download OpenSubtitles.com refuses for its quota comes from the next source, and the next lists skip it until the quota renews', async () => {
  vi.useFakeTimers({
    now: Date.parse('2026-12-17T04:30:00Z'),
    toFake: ['Date'],
  })
  onTestFinished(() => void vi.useRealTimers())
  const asked = stubSpentQuota()
  const [first] = await findSubtitles(NOSFERATU, 'pt-BR', { household: A })
  expect(first!.provider).toBe('OpenSubtitles')

  expect(await get(first!.id)).toEqual({ vtt: FROM_SUBDL, forGood: false })

  // Every Casa without an account shares the app key's quota.
  const login: LoginReader = async () => null
  const later = await findSubtitles(NOSFERATU, 'pt-BR', { household: B, login })
  expect(later.map((s) => s.provider)).toEqual(['Subdl', 'Subdl'])
  const expanded = await moreLanguages(NOSFERATU, 'pt-BR', [], {
    household: B,
    login,
  })
  expect(expanded.coverage.quotaExcluded).toBe(3)
  expect(
    expanded.subtitles.some(
      (s) => s.provider === 'OpenSubtitles' && s.language === 'pt-BR',
    ),
  ).toBe(false)
  expect((await get(first!.id)).vtt).toBe(FROM_SUBDL)
  expect(openSubtitlesDownloads(asked)).toHaveLength(1)

  vi.setSystemTime(Date.parse('2026-12-17T12:00:01Z'))
  const [renewed] = await findSubtitles(NOSFERATU, 'pt-BR', {
    household: B,
    login,
  })
  expect(renewed!.provider).toBe('OpenSubtitles')
})

test("the app key's spent quota does not touch a Casa with its own account, nor the files a Casa already has", async () => {
  vi.useFakeTimers({
    now: Date.parse('2026-12-17T04:30:00Z'),
    toFake: ['Date'],
  })
  onTestFinished(() => void vi.useRealTimers())
  stubSpentQuota()
  const login: LoginReader = async () => LOGIN
  const [own] = await findSubtitles(NOSFERATU, 'pt-BR', { household: A, login })
  const { vtt } = await get(own!.id)
  const [other] = await findSubtitles(NOSFERATU, 'pt-BR', { household: B })
  expect((await get(other!.id)).vtt).toBe(FROM_SUBDL)

  const linked = await findSubtitles(NOSFERATU, 'pt-BR', {
    household: B,
    login,
  })
  expect(linked[0]!.id).toBe(other!.id)
  expect(await get(other!.id)).toEqual({ vtt: vtt, forGood: true })

  const unlinked = await findSubtitles(NOSFERATU, 'pt-BR', { household: A })
  expect(unlinked.map((s) => s.id)).toEqual([own!.id])
})

test("another source's stand-in is not kept as the aligned copy of the file it stood in for", async () => {
  stubSpentQuota()
  const asker = { household: A }
  const aligned = await syncedSubtitles(
    NOSFERATU,
    await findSubtitles(NOSFERATU, 'pt-BR', asker),
    asker,
  )
  const byTitle = aligned.find((s) => s.synced)!
  expect(await get(byTitle.id)).toEqual({ vtt: FROM_SUBDL, forGood: false })

  const login: LoginReader = async () => LOGIN
  await findSubtitles(NOSFERATU, 'pt-BR', { household: A, login })
  expect(await get(byTitle.id)).toEqual({
    vtt: expect.stringContaining('O conde não bebe vinho') as string,
    forGood: true,
  })
})

test('two requests of one address at once: the stand-in is never cached for good, whichever finishes first', async () => {
  // The Casa links its account while the stand-in is on its way: its own
  // file then arrives `late` turns after it.
  for (let late = 0; late < 40; late += 1) {
    forgetSubtitles()
    const { promise: subdlReady, resolve: sendSubdl } =
      Promise.withResolvers<void>()
    const { promise: ownReady, resolve: sendOwn } =
      Promise.withResolvers<void>()
    const asked = stubSpentQuota()
    const answered = globalThis.fetch
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      const reply = await answered(input, init)
      if (input.includes('dl.subdl.com')) await subdlReady
      if (input.includes('www.opensubtitles.com')) await ownReady
      return reply
    })
    const reached = (host: string) =>
      vi.waitUntil(() => hosts(asked).includes(host), { interval: 1 })
    const [file] = await findSubtitles(NOSFERATU, 'pt-BR', { household: A })
    const standIn = get(file!.id)
    await reached('dl.subdl.com')
    const login: LoginReader = async () => LOGIN
    await findSubtitles(NOSFERATU, 'pt-BR', { household: A, login })
    const own = get(file!.id)
    await reached('www.opensubtitles.com')
    sendSubdl()
    for (let turn = 0; turn < late; turn += 1) await Promise.resolve()
    sendOwn()
    expect(await standIn).toEqual({ vtt: FROM_SUBDL, forGood: false })
    expect((await own).forGood).toBe(true)
  }
})

test('a subtitle its timing reference failed to align is served as found, and no cache keeps it for good', async () => {
  let failing = true
  // 4600003 is the file matched by its hash, the reference of the others.
  const asked: Asked[] = stub((url) =>
    failing &&
    last(url) === 'download' &&
    JSON.stringify(asked.at(-1)!.init).includes('4600003')
      ? new Response(null, { status: 503 })
      : undefined,
  )
  const asker = { household: A }
  const listed = await syncedSubtitles(
    NOSFERATU,
    await findSubtitles(NOSFERATU, 'pt-BR', asker),
    asker,
  )
  const byTitle = listed.find((s) => s.synced)!
  expect((await get(byTitle.id)).forGood).toBe(false)

  failing = false
  expect((await get(byTitle.id)).forGood).toBe(true)
})

test('with none on OpenSubtitles.com, Subdl answers, pt-BR first, and its ZIP in Windows-1252 becomes WebVTT', async () => {
  const asked = stub()
  const found = await findSubtitles(THE_GENERAL, 'pt-BR', { household: A })
  expect(found[0]).toMatchObject({
    provider: 'Subdl',
    release: 'The.General.1926.REMASTERED.1080p.BluRay',
    fps: 24,
    hearingImpaired: false,
  })

  expect(found.map((s) => s.language)).toEqual(['pt-BR', 'pt'])
  expect(hosts(asked)).toEqual([
    'opensubtitles-v3.strem.io',
    'api.opensubtitles.com',
    'api.subdl.com',
  ])
  const search = asked[2]!.url.searchParams
  expect(search.get('languages')).toBe('BR_PT,PT')
  expect(search.get('type')).toBe('movie')
  expect(await subtitleFile(found[0]!.id)).toBe(
    'WEBVTT\n\n00:00:10.000 --> 00:00:12.000\nA locomotiva não é só força: é a única paixão do maquinista.\n',
  )
  expect(asked.at(-1)!.url.href).toBe(
    'https://dl.subdl.com/subtitle/3000002-3100002.zip',
  )
})

test('with none on Subdl either, SubSource answers by the season: the episode named first, its file taken out of the season pack', async () => {
  const asked = stub()
  const found = await findSubtitles(ESTACAO_NORTE, 'pt-BR', { household: A })
  expect(found[0]).toMatchObject({
    provider: 'SubSource',
    release: 'Estacao.Norte.S02E03.720p.BluRay',
    fps: 23.976,
    hearingImpaired: false,
  })

  expect(found).toHaveLength(2)
  expect(found.every((s) => s.language === 'pt-BR')).toBe(true)
  expect(hosts(asked).slice(-2)).toEqual([
    'api.subsource.net',
    'api.subsource.net',
  ])
  expect(asked.at(-2)!.url.search).toBe(
    '?imdb=tt9050703&searchType=imdb&season=2',
  )
  expect(new Headers(asked.at(-1)!.init?.headers).get('x-api-key')).toBe(
    'fake-subsource-key',
  )
  expect(await subtitleFile(found[1]!.id)).toBe(
    'WEBVTT\n\n00:00:05.000 --> 00:00:06.000\nEpisódio três.\n',
  )
  expect(asked.at(-1)!.url.pathname).toBe('/api/v1/subtitles/555002/download')
})

test('a source without its key is skipped, and one that fails gives way to the next', async () => {
  const lines = outsideLog()
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', '')
  const asked = stub((url) =>
    url.host === 'api.subdl.com'
      ? new Response(null, { status: 503 })
      : undefined,
  )
  const found = await findSubtitles(ESTACAO_NORTE, 'pt-BR', { household: A })
  expect(found).toHaveLength(2)
  expect(hosts(asked)).not.toContain('api.opensubtitles.com')
  expect(hosts(asked)).toContain('api.subdl.com')
  expect(lines()).toEqual(['outside: subdl subtitles: status 503'])
})

test('a login OpenSubtitles refuses is not kept; without the app key it cannot be checked', async () => {
  stub((url) =>
    url.pathname.endsWith('/login')
      ? answer('opensubtitles-com-login-refused.json', 401)
      : undefined,
  )
  expect(await checkLogin(LOGIN)).toBe('refused')
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', '')
  expect(await checkLogin(LOGIN)).toBe('unavailable')
})

test('a login OpenSubtitles takes is active', async () => {
  stub()
  expect(await checkLogin(LOGIN)).toBe('active')
})

test('a ZIP gives only its subtitle files; anything else gives none', () => {
  const files = zipSubtitles(new Uint8Array(recorded('subsource-555002.zip')))
  expect(files.map((f) => f.name)).toEqual([
    'Estacao.Norte.S02E02.720p.BluRay.srt',
    'Estacao.Norte.S02E03.720p.BluRay.srt',
  ])
  expect(zipSubtitles(new TextEncoder().encode('not a zip'))).toEqual([])
})

test('private episode copies stay distinct and expire with their Casa', async () => {
  stub((url) =>
    url.searchParams.has('parent_imdb_id')
      ? answer('opensubtitles-com-subtitles-tt0013442.json')
      : undefined,
  )
  const first = async (episode: number) => {
    const query = { ...ESTACAO_NORTE, episode }
    const [offer] = await findSubtitles(query, 'pt-BR', { household: A })
    expect(await subtitleFile(offer!.id)).toMatch(/^WEBVTT/)
    return offer!.id
  }
  const one = await first(1)
  const two = await first(2)
  expect(one).not.toBe(two)
  forgetHouseholdSubtitles(A)
  expect(await subtitleFile(one)).toBeNull()
  expect(await subtitleFile(two)).toBeNull()
})

test.each([
  ['v3', 2],
  ['com', 4],
  ['subdl', 4],
  ['subsource', 6],
] as const)(
  '%s checks all subtitle names before caching an alternate',
  async (provider, requests) => {
    const title = 'Black Clover S02E13 Final Declaration'
    vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', provider === 'com' ? 'key' : '')
    vi.stubEnv('FILMES_SUBDL_CHAVE', provider === 'subdl' ? 'key' : '')
    const valid = 'Black Clover S02E13 183'
    const names = [
      [title, 'Black Clover S02E13 2018.srt'],
      [title, 'Black Clover 3x13.srt'],
      ['Black Clover S02E13 2018', title + '.srt'],
      [valid, title + '.srt'],
      ['Black Clover S02E13', valid + '.srt'],
    ]
    function otherOffers(url: URL) {
      if (url.host === 'api.subsource.net') {
        const season = Number(url.searchParams.get('season'))
        if (season)
          return Response.json({ data: [{ season, movieId: season }] })
        return Response.json({
          data:
            url.searchParams.get('movieId') === '2'
              ? names.map(([first, last], subtitleId) => ({
                  language: 'brazilian_portuguese',
                  subtitleId,
                  releaseInfo: [first, 'WEB', last],
                }))
              : [],
        })
      }
      return Response.json({
        data:
          url.searchParams.get('season_number') === '2'
            ? names.map(([release, file_name], i) => ({
                attributes: {
                  language: 'pt-br',
                  release,
                  files: [{ file_id: i + 1, file_name }],
                },
              }))
            : [],
      })
    }
    const asked: string[] = []
    vi.stubGlobal('fetch', async (input: string) => {
      const url = new URL(input)
      asked.push(url.host)
      if (url.host === 'opensubtitles-v3.strem.io')
        return Response.json({
          subtitles:
            provider === 'v3' && url.pathname.includes(':2:13')
              ? names.map(([movieReleaseName, subtitleFileName], i) => ({
                  lang: 'pob',
                  movieReleaseName,
                  subtitleFileName,
                  url: 'https://subs.test/' + i,
                }))
              : [],
        })
      if (url.host === 'api.subdl.com')
        return Response.json({
          subtitles:
            url.searchParams.get('season_number') === '2'
              ? names.map(([release_name, name], i) => ({
                  language: 'BR_PT',
                  release_name,
                  name,
                  url: '/subtitle/' + i + '.zip',
                }))
              : [],
        })
      return otherOffers(url)
    })
    const query = { imdb: 'tt7441658', season: 5, episode: 13 }
    const list = async () =>
      (await findSubtitles(query, 'pt-BR', { household: A })).map(
        (s) => s.release,
      )
    const expected = [valid, 'Black Clover S02E13']
    const cold = await list()
    expect(asked).toHaveLength(requests)
    const warm = await list()
    expect(asked).toHaveLength(requests)
    expect({ cold, warm }).toEqual({ cold: expected, warm: expected })
  },
)

test('each playing release can win from position eleven in the same cached search', async () => {
  const subtitles = Array.from({ length: 11 }, (_, i) => ({
    lang: 'pob',
    movieReleaseName: 'Film.1922.WEB-G' + i,
    url: 'https://example.org/' + i,
  }))
  const asked = stub(() => Response.json({ subtitles }))
  for (const release of ['Film.1922.WEB-G0', 'Film.1922.WEB-G10']) {
    const found = await findSubtitles({ ...THE_GENERAL, release }, 'pt-BR', {
      household: A,
    })
    expect(found[0]?.release).toBe(release)
    expect(found).toHaveLength(10)
  }
  expect(asked).toHaveLength(1)
})

test('a late provider adds distinct releases for configured languages without downloading', async () => {
  vi.stubEnv('FILMES_OPENSUBTITLES_CHAVE', '')
  vi.stubEnv('FILMES_SUBSOURCE_CHAVE', '')
  const late = Promise.withResolvers<void>()
  const requests: string[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input)
    requests.push(url.host)
    if (url.host === 'opensubtitles-v3.strem.io')
      return Response.json({
        subtitles: [
          {
            lang: 'pob',
            movieReleaseName: 'First',
            url: 'https://example.org/first',
          },
          {
            lang: 'eng',
            movieReleaseName: 'English',
            url: 'https://example.org/en',
          },
        ],
      })
    await late.promise
    const language = url.searchParams.get('languages') === 'EN' ? 'EN' : 'BR_PT'
    return Response.json({
      status: true,
      subtitles: ['First', 'Late', 'Late', 'Late'].map((release_name, i) => ({
        language,
        release_name,
        url: '/subtitle/' + language + Math.min(i, 2) + '.zip',
      })),
    })
  })
  const asker = { household: A }
  const first = await findSubtitles(THE_GENERAL, 'pt-BR', asker)
  expect(first.map((s) => s.release)).toEqual(['First'])
  const batch = moreLanguages(THE_GENERAL, 'pt-BR', ['en'], asker)
  late.resolve()
  const { subtitles, coverage } = await batch
  expect(subtitles.map((s) => [s.language, s.release])).toEqual([
    ['pt-BR', 'First'],
    ['pt-BR', 'First'],
    ['pt-BR', 'Late'],
    ['pt-BR', 'Late'],
    ['en', 'English'],
    ['en', 'First'],
    ['en', 'Late'],
    ['en', 'Late'],
  ])
  expect(coverage).toMatchObject({ answered: 3, failed: 0, truncated: 0 })
  expect(requests).toEqual([
    'opensubtitles-v3.strem.io',
    'api.subdl.com',
    'api.subdl.com',
  ])
})

test('cancelling the batch stops in-flight and queued searches', async () => {
  const stop = new AbortController()
  const started = Promise.withResolvers<void>()
  const signals: AbortSignal[] = []
  vi.stubGlobal(
    'fetch',
    async (input: string, { signal }: { signal: AbortSignal }) => {
      if (input.includes('strem.io')) return Response.json({ subtitles: [] })
      signals.push(signal)
      started.resolve()
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason)),
      )
    },
  )
  const pending = moreLanguages(
    THE_GENERAL,
    'pt-BR',
    ['en', 'es'],
    { household: A },
    stop.signal,
  )
  await started.promise
  stop.abort()
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(signals).toHaveLength(3)
  expect(signals.every((s) => s.aborted)).toBe(true)
})

test('expansion stops at six provider searches and reports uncovered languages', async () => {
  const asked = stub((url) => {
    if (url.host === 'api.subsource.net') return Response.json({ data: [] })
    return undefined
  })
  const { coverage } = await moreLanguages(THE_GENERAL, 'pt-BR', ['en', 'es'], {
    household: A,
  })
  expect(coverage.skipped).toBe(3)
  expect(asked).toHaveLength(7)
})

test('both episode numbers spend the six searches shared with translation', async () => {
  vi.stubEnv('FILMES_SUBDL_CHAVE', '')
  vi.stubEnv('FILMES_SUBSOURCE_CHAVE', '')
  const asked = stub(() => Response.json({ subtitles: [], data: [] }))
  const result = await moreLanguages(
    { imdb: 'tt7441658', season: 5, episode: 13 },
    'pt-BR',
    ['es', 'fr'],
    { household: A },
    undefined,
    false,
    async () => true,
  )
  const seasons = asked.flatMap(({ url }) =>
    url.searchParams.getAll('season_number'),
  )
  expect(seasons.toSorted()).toEqual(['2', '2', '2', '5', '5', '5'])
  expect(result.coverage.skipped).toBe(1)
})

test('the expansion deadline keeps the early result and counts incomplete coverage', async () => {
  const lines = outsideLog()
  const deadline = new AbortController()
  const timeout = vi
    .spyOn(AbortSignal, 'timeout')
    .mockReturnValue(deadline.signal)
  onTestFinished(() => timeout.mockRestore())
  const started = Promise.withResolvers<void>()
  vi.stubGlobal(
    'fetch',
    async (input: string, { signal }: { signal: AbortSignal }) => {
      if (input.includes('strem.io'))
        return Response.json({
          subtitles: [{ lang: 'pob', url: 'https://example.org/first' }],
        })
      started.resolve()
      return new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(signal.reason)),
      )
    },
  )
  const pending = moreLanguages(THE_GENERAL, 'pt-BR', ['en'], { household: A })
  await started.promise
  deadline.abort(new DOMException('timeout', 'TimeoutError'))
  const result = await pending
  expect(result.subtitles).toHaveLength(1)
  expect(result.coverage).toMatchObject({ answered: 1, failed: 3, skipped: 3 })
  expect(lines()).toHaveLength(3)
})

test('translation cannot restart the expansion deadline after reading the key', async () => {
  const deadline = new AbortController()
  const original = AbortSignal.timeout.bind(AbortSignal)
  const timeout = vi
    .spyOn(AbortSignal, 'timeout')
    .mockImplementation((ms) => (ms === 2500 ? deadline.signal : original(ms)))
  onTestFinished(() => timeout.mockRestore())
  const asked = stub(() =>
    Response.json({ status: true, subtitles: [], data: [] }),
  )
  const result = await moreLanguages(
    THE_GENERAL,
    'pt-BR',
    [],
    { household: A },
    undefined,
    false,
    async () => {
      deadline.abort(new DOMException('timeout', 'TimeoutError'))
      return true
    },
  )
  expect(timeout.mock.calls.filter(([ms]) => ms === 2500)).toHaveLength(1)
  expect(asked).toHaveLength(4)
  expect(result.coverage).toMatchObject({ answered: 4, failed: 0, skipped: 3 })
})
