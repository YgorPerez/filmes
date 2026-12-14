// The service worker (`service-worker.js`) as the browser runs it: its
// source from `/sw.js`, over a stand-in for the Cache Storage and the
// network, so the test sees which answers come from the cache (#898).

import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vite-plus/test'
import { pwaRequest } from './pwa'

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
