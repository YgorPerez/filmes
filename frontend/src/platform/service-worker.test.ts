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
  const cacheOf = (name: string) => ({
    match: async (request: Request | string) => {
      const body = store(name).get(keyOf(request))
      return body === undefined ? undefined : new Response(body)
    },
    put: async (request: Request, response: Response) => {
      store(name).set(keyOf(request), await response.text())
    },
    addAll: async (requests: Request[]) => {
      for (const request of requests)
        store(name).set(keyOf(request), `precached ${keyOf(request)}`)
    },
  })
  return {
    stores,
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
  const get = async (path: string) => {
    let answer: Promise<Response> | null = null
    handlers.get('fetch')!({
      request: new Request(`${ORIGIN}${path}`),
      respondWith: (p: Promise<Response>) => (answer = p),
    })
    return answer === null ? null : await (answer as Promise<Response>)
  }
  return { lifecycle, get, fetched, caches }
}

const ok = (url: string) => new Response(`from the network ${url}`)

describe('the service worker, the build’s files', () => {
  it('keeps a hashed script on its first fetch and answers it from the cache after', async () => {
    const worker = await startWorker(ok)
    await worker.lifecycle('install')

    const first = await worker.get('/assets/index-Ab12Cd34.js')
    const second = await worker.get('/assets/index-Ab12Cd34.js')

    expect(await first!.text()).toContain('from the network')
    expect(await second!.text()).toContain('from the network')
    expect(worker.fetched).toEqual(['/assets/index-Ab12Cd34.js'])
  })

  it('keeps a font it did not precache, such as its licence', async () => {
    const worker = await startWorker(ok)
    await worker.lifecycle('install')

    await worker.get('/fonts/archivo-OFL.txt')
    await worker.get('/fonts/archivo-OFL.txt')

    expect(worker.fetched).toEqual(['/fonts/archivo-OFL.txt'])
  })

  it('does not keep a failed answer', async () => {
    const worker = await startWorker(
      () => new Response('não achei', { status: 404 }),
    )
    await worker.lifecycle('install')

    await worker.get('/assets/gone-Zz99Yy88.js')
    await worker.get('/assets/gone-Zz99Yy88.js')

    expect(worker.fetched).toEqual([
      '/assets/gone-Zz99Yy88.js',
      '/assets/gone-Zz99Yy88.js',
    ])
  })

  it('leaves the pages and the data to the network', async () => {
    const worker = await startWorker(ok)
    await worker.lifecycle('install')

    expect(await worker.get('/sessoes')).toBeNull()
    expect(await worker.get('/meus-dados.zip')).toBeNull()
  })

  it('drops the cache of an older deploy, with the files it kept', async () => {
    const worker = await startWorker(ok)
    worker.caches.stores.set(
      'filmes-000000000000',
      new Map([[`${ORIGIN}/assets/old-Qq11Ww22.js`, 'old']]),
    )
    await worker.lifecycle('install')
    await worker.lifecycle('activate')

    const names = [...worker.caches.stores.keys()]
    expect(names).toHaveLength(1)
    expect(names[0]).toMatch(/^filmes-[0-9a-f]{12}$/u)
  })
})
