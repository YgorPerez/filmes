// A waiting worker stages its own fallback and public bundles. The active
// worker retains its generation until the browser permits activation.
const CACHE = 'filmes-offline-' + BUILD
const OFFLINE = '/sem-conexao'
/** Never answered by the worker: the MCP, the logins and their metadata. */
const UNTOUCHED = /^\/(?:mcp|oauth|auth|\.well-known)(?:\/|$)/u

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll([
          OFFLINE,
          ...(self.registration.active
            ? ASSETS.map(
                (path) =>
                  new Request(path, { credentials: 'omit', redirect: 'error' }),
              )
            : []),
        ]),
      ),
  )
})

// Normally the browser activates after the last controlled tab closes.
// Even an unresponsive or older tab must veto an early takeover.
self.addEventListener('message', (event) => {
  if (event.data !== 'finder-update') return
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (tabs) => {
        const alone = tabs.length === 1 && tabs[0].id === event.source.id
        if (alone) await self.skipWaiting()
        event.ports[0].postMessage(alone)
      }),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((names) =>
        Promise.all(
          names
            .filter((name) => name.startsWith('filmes-') && name !== CACHE)
            .map((name) => caches.delete(name)),
        ),
      )
      .then(() => self.clients.claim()),
  )
})

function isPublicArtwork(request, url) {
  return (
    request.destination === 'image' &&
    url.origin === 'https://image.tmdb.org' &&
    !url.search &&
    /^\/t\/p\/(?:w|h)\d+\/[a-zA-Z0-9_-]+\.(?:jpg|png|webp)$/u.test(url.pathname)
  )
}

function staged(url) {
  return !url.search && ASSETS.includes(url.pathname)
}
self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET') return
  if (isPublicArtwork(request, url)) {
    const result = artwork(request)
    event.respondWith(result.then(({ response }) => response))
    event.waitUntil(result.then(({ write }) => write))
    return
  }
  if (url.origin !== self.location.origin) return
  if (UNTOUCHED.test(url.pathname)) return
  if (staged(url)) {
    event.respondWith(
      caches
        .open(CACHE)
        .then(async (cache) => (await cache.match(request)) ?? fetch(request)),
    )
    return
  }
  if (url.pathname.startsWith('/_serverFn/')) {
    event.respondWith(bounded(request, 10000))
    return
  }
  if (request.mode !== 'navigate' || !APP_PAGE.test(url.pathname)) return
  event.respondWith(
    navigate(event).catch(() =>
      caches
        .open(CACHE)
        .then((cache) => cache.match(OFFLINE))
        .then((page) => page ?? Response.error()),
    ),
  )
})

// Reserve a full MiB per entry so eviction only needs keys, never a scan
// through hundreds of image bodies. Serialize admission across shelf loads.
const ART = 'finder-art-v1'
const MIB = 1024 ** 2
let writes = Promise.resolve()
async function saveArt(cache, request, response) {
  const [{ quota = 0, usage = 0 }, preference, keys] = await Promise.all([
    self.navigator.storage.estimate(),
    caches.match('/__finder_art_limit', { cacheName: 'finder-art-settings' }),
    cache.keys(),
  ])
  const limit = preference ? Number(await preference.text()) : 4096
  const count = Math.floor(Math.min((quota - usage) / 10 / MIB, limit, 4096))
  if (!Number.isFinite(count)) return
  await Promise.all(
    keys
      .slice(0, Math.max(0, keys.length - count + 1))
      .map((key) => cache.delete(key)),
  )
  if (count > 0 && (await response.clone().blob()).size <= MIB)
    await cache.put(request, response)
}

async function artwork(request) {
  const clean = new Request(request.url, {
    credentials: 'omit',
    mode: 'cors',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
  })
  try {
    const cache = await caches.open(ART)
    const saved = await cache.match(clean)
    if (saved) return { response: saved }
    const response = await fetch(clean)
    if (
      response.ok &&
      response.headers.get('content-type')?.startsWith('image/') &&
      !/private|no-store/iu.test(response.headers.get('cache-control') ?? '')
    ) {
      const copy = response.clone()
      writes = writes
        .then(() => saveArt(cache, clean, copy))
        .catch(() => undefined)
    }
    return { response, write: writes }
  } catch {
    return { response: await fetch(request) }
  }
}

// Only GET reads. Never retry or interrupt a write. An unhydrated
// document has no controls until the fallback can replace it.
function bounded(request, ms) {
  if (!AbortSignal.any || !AbortSignal.timeout) return fetch(request)
  return fetch(request, {
    signal: AbortSignal.any([request.signal, AbortSignal.timeout(ms)]),
  })
}

// Never put a deadline on a download, API, auth flow or arbitrary HTML.
// APP_PAGE is shared with the outgoing document (pwa.ts).
async function navigate({ request }) {
  const controller = new AbortController()
  const cancel = () => controller.abort()
  request.signal.addEventListener('abort', cancel, { once: true })
  const deadline = setTimeout(cancel, 10000)
  try {
    return await fetch(request, { signal: controller.signal })
  } finally {
    // A timeout signal left attached here would also abort a successful stream.
    clearTimeout(deadline)
    request.signal.removeEventListener('abort', cancel)
  }
}
