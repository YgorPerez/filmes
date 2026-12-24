import { describe, expect, it } from 'vite-plus/test'
import { checkLive, formatLivePerfSummary } from './check-live.ts'

const HTML = 'text/html;charset=utf-8'
const JS = 'text/javascript; charset=utf-8'
const CSS = 'text/css; charset=utf-8'

/** The page as TanStack Start draws it: the CSS in a `<link>`, the JS in a
 * `modulepreload` and in the inline script's `import()`, and the
 * `__root__`'s NUL. */
const PAGE = `<!DOCTYPE html><html><head>
<link rel="stylesheet" href="/assets/estilo-B3x_9a.css"/>
<link rel="modulepreload" href="/assets/main-Df81kZ.js"/>
</head><body><script>"__root__\0"</script>
<script type="module">import("/assets/main-Df81kZ.js")</script></body></html>`

type Answer = {
  status?: number
  type?: string
  body?: string
  headers?: Record<string, string>
}

/** A `fetch` that answers by path (with the query) and keeps what was
 * requested. */
function site(answers: Record<string, Answer>) {
  const requests: string[] = []
  const fetch = async (url: string) => {
    const { pathname, search, protocol } = new URL(url)
    const prefix = protocol === 'http:' ? 'http ' : ''
    requests.push(`${prefix}${pathname}${search}`)
    const r = answers[`${prefix}${pathname}`]
    if (!r) return new Response('not found', { status: 404 })
    return new Response(r.body ?? '', {
      status: r.status ?? 200,
      headers: { 'content-type': r.type ?? HTML, ...r.headers },
    })
  }
  return { fetch, requests }
}

const LIVE: Record<string, Answer> = {
  '/': { body: PAGE },
  '/assets/main-Df81kZ.js': { type: JS, body: 'export {}' },
  '/assets/estilo-B3x_9a.css': { type: CSS, body: 'body{}' },
  '/saude': { type: 'text/plain; charset=utf-8', body: 'ok\n' },
  'http /': {
    status: 301,
    headers: { location: 'https://cinema.temestudo.cloud/?x=1' },
  },
}

/** No real waiting: the clock moves what the interval asks. */
function noWait() {
  let now = 0
  return {
    now: () => now,
    wait: async (ms: number) => {
      now += ms
    },
  }
}

const check = (answers: Record<string, Answer>) =>
  checkLive({
    host: 'cinema.temestudo.cloud',
    mark: 'abc1234',
    fetch: site(answers).fetch,
    deadlineMs: 10_000,
    intervalMs: 5_000,
    ...noWait(),
  })

it.each([502, 200])(
  'rejects invalid page headers before reading the body (%i)',
  async (status) => {
    const response = new Response('unexpected', {
      status,
      headers: { 'content-type': 'application/json' },
    })
    const result = await checkLive({
      host: 'example.org',
      mark: 'test',
      fetch: async () => response,
      deadlineMs: 0,
      ...noWait(),
    })
    expect(result.ok).toBe(false)
    expect(response.bodyUsed).toBe(false)
  },
)

describe('checkLive', () => {
  it('passes when the page, its assets and https are right', async () => {
    const { fetch, requests } = site(LIVE)

    const r = await checkLive({
      host: 'cinema.temestudo.cloud',
      mark: 'abc1234',
      fetch,
      ...noWait(),
    })

    expect(r).toEqual({
      ok: true,
      lines: [
        'cinema.temestudo.cloud: / arrives as text/html;charset=utf-8',
        'cinema.temestudo.cloud: /assets/estilo-B3x_9a.css arrives as text/css; charset=utf-8',
        'cinema.temestudo.cloud: /assets/main-Df81kZ.js arrives as text/javascript; charset=utf-8',
        'cinema.temestudo.cloud: /saude says ok (database and user data)',
        'cinema.temestudo.cloud: http://cinema.temestudo.cloud/?x=1 leads to https://cinema.temestudo.cloud/?x=1',
        'cinema.temestudo.cloud: TTFB cold 0 ms, warm 0 ms',
        'cinema.temestudo.cloud: assets 2 (0/2 immutable cache, 0/2 compressed)',
      ],
      perf: {
        coldTtfbMs: 0,
        warmTtfbMs: 0,
        assets: [
          {
            path: '/assets/estilo-B3x_9a.css',
            cacheControl: null,
            encoding: null,
            immutable: false,
            compressed: false,
          },
          {
            path: '/assets/main-Df81kZ.js',
            cacheControl: null,
            encoding: null,
            immutable: false,
            compressed: false,
          },
        ],
      },
    })
    // The query busts the cache of whoever is in between.
    expect(requests[0]).toBe('/?check=abc1234')
    // The warm check hits `/` without the cache-busting query.
    expect(requests[1]).toBe('/')
    // The same asset cited twice is requested once.
    expect(requests.filter((p) => p.endsWith('.js'))).toHaveLength(1)
  })
})

describe('checkLive performance report', () => {
  it('reports cold/warm TTFB and asset cache/compression headers', async () => {
    let clock = 1000
    const { fetch: baseFetch } = site({
      ...LIVE,
      '/assets/main-Df81kZ.js': {
        type: JS,
        body: 'export {}',
        headers: {
          'cache-control': 'public, max-age=31536000, immutable',
          'content-encoding': 'br',
        },
      },
      '/assets/estilo-B3x_9a.css': {
        type: CSS,
        body: 'body{}',
        headers: {
          'cache-control': 'public, max-age=31536000, immutable',
          'content-encoding': 'gzip',
        },
      },
    })

    const timedFetch = async (url: string) => {
      const { pathname, search } = new URL(url)
      if (pathname === '/' && search.startsWith('?check=')) clock += 145
      else if (pathname === '/' && search === '') clock += 38
      return baseFetch(url)
    }

    const r = await checkLive({
      host: 'cinema.temestudo.cloud',
      mark: 'abc1234',
      fetch: timedFetch,
      now: () => clock,
      wait: async (ms) => {
        clock += ms
      },
    })

    expect(r.ok).toBe(true)
    if (!r.ok) return
    expect(r.perf.coldTtfbMs).toBe(145)
    expect(r.perf.warmTtfbMs).toBe(38)
    expect(r.perf.assets.every((a) => a.immutable && a.compressed)).toBe(true)
    expect(r.lines).toContain(
      'cinema.temestudo.cloud: TTFB cold 145 ms, warm 38 ms',
    )
    expect(r.lines).toContain(
      'cinema.temestudo.cloud: assets 2 (2/2 immutable cache, 2/2 compressed)',
    )

    const summary = formatLivePerfSummary('cinema.temestudo.cloud', r.perf)
    expect(summary).toContain('| Cold TTFB (`/`) | 145 ms |')
    expect(summary).toContain('| Warm TTFB (`/`) | 38 ms |')
    expect(summary).toContain('| Assets with `immutable` cache | 2/2 |')
    expect(summary).toContain(
      '| Assets compressed (`br`/`gzip`/`zstd`) | 2/2 |',
    )
  })
})

describe('checkLive asset types', () => {
  it('fails if an asset comes as HTML', async () => {
    const r = await check({
      ...LIVE,
      '/assets/main-Df81kZ.js': { body: '<!DOCTYPE html>', type: HTML },
    })

    expect(r).toEqual({
      ok: false,
      reason:
        'cinema.temestudo.cloud: /assets/main-Df81kZ.js arrived with 200 and text/html;charset=utf-8 (3 attempts in 10 s)',
    })
  })

  it('fails if the CSS comes with another type', async () => {
    const r = await check({
      ...LIVE,
      '/assets/estilo-B3x_9a.css': { type: 'text/plain' },
    })

    expect(r.ok).toBe(false)
    expect(!r.ok && r.reason).toContain(
      '/assets/estilo-B3x_9a.css arrived with 200 and text/plain',
    )
  })
})

describe('checkLive, on what the page cites and answers', () => {
  it('fails if a cited asset is gone', async () => {
    const { '/assets/estilo-B3x_9a.css': _, ...withoutCss } = LIVE

    const r = await check(withoutCss)

    expect(!r.ok && r.reason).toContain(
      '/assets/estilo-B3x_9a.css arrived with 404',
    )
  })

  it('fails if the page cites no JavaScript', async () => {
    const r = await check({
      ...LIVE,
      '/': { ...LIVE['/'], body: '<html>Domínio estacionado</html>' },
    })

    expect(!r.ok && r.reason).toContain(
      'the HTML of / cites no /assets/*.js: <html>Domínio estacionado</html>',
    )
  })

  it('fails if / is not HTML', async () => {
    const r = await check({
      ...LIVE,
      '/': { body: '{}', type: 'application/json' },
    })

    expect(!r.ok && r.reason).toContain(
      '/ arrived as application/json, not as HTML',
    )
  })

  it('fails if / does not answer 200', async () => {
    const r = await check({ ...LIVE, '/': { status: 502, body: PAGE } })

    expect(!r.ok && r.reason).toContain('/ answered 502')
  })
})

describe('checkLive health and redirect checks', () => {
  it('fails if /saude says the user data does not answer (#483)', async () => {
    const r = await check({
      ...LIVE,
      '/saude': { status: 503, type: 'text/plain', body: 'sem-dados\n' },
    })

    expect(!r.ok && r.reason).toContain(
      '/saude answered 503 sem-dados: the database or the user data does not answer',
    )
  })

  it('fails if /saude is not there', async () => {
    const { '/saude': _, ...withoutHealth } = LIVE

    const r = await check(withoutHealth)

    expect(!r.ok && r.reason).toContain('/saude answered 404 not found')
  })

  it('fails if http does not lead to https with the query', async () => {
    const r = await check({
      ...LIVE,
      'http /': {
        status: 301,
        headers: { location: 'https://cinema.temestudo.cloud/' },
      },
    })

    expect(!r.ok && r.reason).toContain(
      'http://cinema.temestudo.cloud/?x=1 leads to https://cinema.temestudo.cloud/, not to https://cinema.temestudo.cloud/?x=1',
    )
  })
})

describe('checkLive while the app comes up', () => {
  it('tries again while the app comes up', async () => {
    let times = 0
    const { fetch } = site(LIVE)
    const r = await checkLive({
      host: 'cinema.temestudo.cloud',
      mark: 'abc1234',
      fetch: async (url) => {
        if (times++ === 0) throw new Error('connection refused')
        return fetch(url)
      },
      ...noWait(),
    })

    expect(r.ok).toBe(true)
  })

  it('a connection that does not open becomes the reason', async () => {
    const r = await checkLive({
      host: 'cinema.temestudo.cloud',
      mark: 'abc1234',
      fetch: async () => {
        throw new TypeError('fetch failed', { cause: 'ECONNREFUSED' })
      },
      deadlineMs: 0,
      ...noWait(),
    })

    expect(r).toEqual({
      ok: false,
      reason:
        'cinema.temestudo.cloud: the connection failed: ECONNREFUSED (1 attempts in 0 s)',
    })
  })
})

describe('checkLive with the old name (#1807)', () => {
  /** The live site, and the old name answering what `oldLocation` says. */
  const withOldName = (oldLocation: string | null) => {
    const { fetch, requests } = site({
      ...LIVE,
      'http /': {
        status: 301,
        headers: { location: 'https://finder.temestudo.cloud/?x=1' },
      },
    })
    return {
      requests,
      fetch: async (url: string) => {
        if (new URL(url).host !== 'cinema.temestudo.cloud') return fetch(url)
        requests.push(`old ${url}`)
        return new Response('', {
          status: oldLocation ? 301 : 200,
          headers: oldLocation ? { location: oldLocation } : {},
        })
      },
    }
  }
  const checkOld = (fetch: (url: string) => Promise<Response>) =>
    checkLive({
      host: 'finder.temestudo.cloud',
      oldHost: 'cinema.temestudo.cloud',
      mark: 'abc1234',
      fetch,
      deadlineMs: 0,
      ...noWait(),
    })

  it('passes when the old name sends a path and its query to the same on the new one', async () => {
    const old = withOldName('https://finder.temestudo.cloud/sessoes?x=1')

    const r = await checkOld(old.fetch)

    expect(r.ok && r.lines).toContain(
      'finder.temestudo.cloud: https://cinema.temestudo.cloud/sessoes?x=1 leads to https://finder.temestudo.cloud/sessoes?x=1 (301)',
    )
    expect(old.requests).toContain(
      'old https://cinema.temestudo.cloud/sessoes?x=1',
    )
  })

  it('fails when the old name still serves the app', async () => {
    const r = await checkOld(withOldName(null).fetch)

    expect(!r.ok && r.reason).toContain(
      'https://cinema.temestudo.cloud/sessoes?x=1 answered 200 to nothing, not a 301 to https://finder.temestudo.cloud/sessoes?x=1',
    )
  })
})
