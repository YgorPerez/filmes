import { describe, expect, it } from 'vite-plus/test'
import { pwaRequest } from './pwa'
import { runInNewContext } from 'node:vm'

// The installable app (#576): the manifest, its icons, the service worker
// and the offline page, as a browser asks for them.

const get = (path: string, method = 'GET') =>
  pwaRequest(new Request(`https://cinema.example${path}`, { method }))

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47])

describe('the manifest', () => {
  it('names the app in pt-BR, standalone from /, in the design colours', async () => {
    const response = get('/manifest.webmanifest')

    expect(response?.status).toBe(200)
    expect(response?.headers.get('content-type')).toBe(
      'application/manifest+json',
    )
    expect(response?.headers.get('cache-control')).toBe('no-cache')
    expect(await response!.json()).toMatchObject({
      name: 'filmes',
      short_name: 'filmes',
      lang: 'pt-BR',
      start_url: '/',
      scope: '/',
      display: 'standalone',
      theme_color: '#17181b',
      background_color: '#eef1f4',
    })
  })

  it('lists icons of 192 and 512, and a maskable 512, each one served as PNG', async () => {
    const { icons } = (await get('/manifest.webmanifest')!.json()) as {
      icons: { src: string; sizes: string; type: string; purpose?: string }[]
    }

    expect(
      icons.map(({ sizes, purpose }) => [sizes, purpose ?? 'any']),
    ).toEqual([
      ['192x192', 'any'],
      ['512x512', 'any'],
      ['512x512', 'maskable'],
    ])
    for (const icon of [...icons, { src: '/apple-touch-icon.png' }]) {
      const response = get(icon.src)
      expect(response?.status).toBe(200)
      expect(response?.headers.get('content-type')).toBe('image/png')
      const bytes = new Uint8Array(await response!.arrayBuffer())
      expect(bytes.slice(0, 4)).toEqual(PNG)
    }
  })
})

describe('the offline page', () => {
  it('says the connection is gone, as a whole page with the app styles', async () => {
    const response = get('/sem-conexao')
    const html = await response!.text()

    expect(response?.headers.get('content-type')).toBe(
      'text/html; charset=utf-8',
    )
    expect(html).toMatch(/^<!DOCTYPE html><html lang="pt-BR">/u)
    expect(html).toContain('Sem conexão')
    expect(html).toContain('O filmes volta quando a internet voltar.')
    expect(html).toContain('href="/fonts/fonts.css"')
    expect(html).not.toContain('<script')
  })
})

describe('the service worker', () => {
  it('is served at the root, never cached by the browser', async () => {
    const response = get('/sw.js')

    expect(response?.status).toBe(200)
    expect(response?.headers.get('content-type')).toBe(
      'text/javascript; charset=utf-8',
    )
    expect(response?.headers.get('cache-control')).toBe('no-cache')
    expect(response?.headers.get('service-worker-allowed')).toBe('/')
  })

  it('keeps only the offline fallback and push handlers, without precaching assets or fonts', async () => {
    const source = await get('/sw.js')!.text()

    expect(source).toContain("const CACHE = 'filmes-offline'")
    expect(source).toContain("'/sem-conexao'")
    expect(source).not.toContain('SHELL')
    expect(source).not.toContain("cache: 'reload'")
    expect(source).not.toContain('cacheFirst')
    expect(source).not.toContain('fonts.css')
    expect(source).not.toContain('rubik')
    expect(source).not.toContain('permanent-marker')
    expect(source).toContain("addEventListener('push'")
    expect(source).toContain("addEventListener('notificationclick'")
  })
})

describe('other paths', () => {
  it('are left to the app', () => {
    expect(get('/sessoes')).toBeNull()
    expect(get('/icons/nada.png')?.status).toBe(404)
  })

  it('refuse anything but GET and HEAD', () => {
    expect(get('/sw.js', 'POST')?.status).toBe(405)
    expect(get('/manifest.webmanifest', 'HEAD')?.status).toBe(200)
  })
})

// The service worker (`service-worker.js`) as the browser runs it: its
// source from `/sw.js`, over a stand-in for the Cache Storage and the
// network, so the test sees which answers come from the cache (#898).

const ORIGIN = 'https://cinema.example'

/** The Cache Storage, one Map of URL to body per cache name. */
function fakeCaches() {
  const stores = new Map<string, Map<string, string>>()
  const store = (name: string) => {
    if (!stores.has(name)) stores.set(name, new Map())
    return stores.get(name)!
  }
  const keyOf = (request: Request | string) =>
    new URL(typeof request === 'string' ? request : request.url, ORIGIN).href
  const added: (Request | string)[] = []
  const cacheOf = (name: string) => ({
    match: async (request: Request | string) => {
      const body = store(name).get(keyOf(request))
      return body === undefined ? undefined : new Response(body)
    },
    put: async (request: Request, response: Response) => {
      store(name).set(keyOf(request), await response.text())
    },
    add: async (request: Request | string) => {
      added.push(request)
      store(name).set(keyOf(request), `precached ${keyOf(request)}`)
    },
    addAll: async (requests: (Request | string)[]) => {
      for (const request of requests) {
        added.push(request)
        store(name).set(keyOf(request), `precached ${keyOf(request)}`)
      }
    },
  })
  return {
    stores,
    added,
    api: {
      open: async (name: string) => cacheOf(name),
      keys: async () => [...stores.keys()],
      delete: async (name: string) => stores.delete(name),
      match: async (request: Request | string) => {
        for (const name of stores.keys()) {
          const hit = await cacheOf(name).match(request)
          if (hit) return hit
        }
        return undefined
      },
    },
  }
}

type Handler = (event: unknown) => void

/** Runs the worker's source; `network` answers its fetches and counts
 * them. */
async function startWorker(network: (url: string) => Response) {
  const source = await pwaRequest(new Request(`${ORIGIN}/sw.js`))!.text()
  const handlers = new Map<string, Handler>()
  const fetched: string[] = []
  const caches = fakeCaches()
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, handler: Handler) =>
      handlers.set(type, handler),
    skipWaiting: async () => undefined,
    clients: { claim: async () => undefined },
  }
  const fetch = async (request: Request) => {
    fetched.push(new URL(request.url).pathname)
    return network(request.url)
  }
  runInNewContext(source, {
    self,
    caches: caches.api,
    fetch,
    URL,
    // In a worker, a path resolves against the worker's origin.
    Request: class extends Request {
      constructor(input: string, init?: RequestInit) {
        super(new URL(input, ORIGIN), init)
      }
    },
    Response,
  })

  const lifecycle = async (type: 'install' | 'activate') => {
    let work: Promise<unknown> = Promise.resolve()
    handlers.get(type)!({ waitUntil: (p: Promise<unknown>) => (work = p) })
    await work
  }
  const get = async (path: string, mode?: RequestMode) => {
    let answer: Promise<Response> | null = null
    const request = new Request(`${ORIGIN}${path}`)
    if (mode !== undefined)
      Object.defineProperty(request, 'mode', { value: mode })
    handlers.get('fetch')!({
      request,
      respondWith: (p: Promise<Response>) => (answer = p),
    })
    return answer === null ? null : await (answer as Promise<Response>)
  }
  return { lifecycle, get, fetched, caches }
}

const ok = (url: string) => new Response(`from the network ${url}`)

describe('the lean service worker (#1736)', () => {
  it('precaches only the offline fallback on install, without forcing cache reload', async () => {
    const worker = await startWorker(ok)
    await worker.lifecycle('install')

    expect([...worker.caches.stores.keys()]).toEqual(['filmes-offline'])
    expect([...worker.caches.stores.get('filmes-offline')!.keys()]).toEqual([
      `${ORIGIN}/sem-conexao`,
    ])
    expect(
      worker.caches.added.map((entry) =>
        entry instanceof Request ? entry.cache : 'default',
      ),
    ).not.toContain('reload')
  })

  it('serves the cached offline page when a navigation fails', async () => {
    let online = true
    const worker = await startWorker((url) => {
      if (!online) throw new TypeError('offline')
      return ok(url)
    })
    await worker.lifecycle('install')

    const live = await worker.get('/sessoes', 'navigate')
    expect(await live!.text()).toContain('from the network')

    online = false
    const fallback = await worker.get('/sessoes', 'navigate')
    expect(await fallback!.text()).toBe(`precached ${ORIGIN}/sem-conexao`)
  })

  it('leaves assets, fonts, icons, and non-navigation requests to the browser HTTP cache', async () => {
    const worker = await startWorker(ok)
    await worker.lifecycle('install')

    for (const path of [
      '/assets/index-Ab12Cd34.js',
      '/assets/styles-Ab12Cd34.css',
      '/fonts/archivo-latin-var.woff2',
      '/fonts/fonts.css',
      '/icons/app-icon-192.png',
      '/sessoes',
      '/meus-dados.zip',
      '/mcp',
      '/auth/google',
    ])
      expect(await worker.get(path)).toBeNull()
    expect(worker.fetched).toEqual([])
  })

  it('drops legacy versioned filmes-* caches on activate while keeping filmes-offline', async () => {
    const worker = await startWorker(ok)
    worker.caches.stores.set(
      'filmes-000000000000',
      new Map([[`${ORIGIN}/assets/old-Qq11Ww22.js`, 'old']]),
    )
    await worker.lifecycle('install')
    await worker.lifecycle('activate')

    expect([...worker.caches.stores.keys()]).toEqual(['filmes-offline'])
  })
})
