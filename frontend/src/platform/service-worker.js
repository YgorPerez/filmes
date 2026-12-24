// A waiting worker stages its own fallback and public bundles. The active
// worker keeps its generation until no other tab may still be on it.
const CACHE = 'filmes-offline-' + BUILD
const OFFLINE = '/sem-conexao'
const SLOW = '/demorando'
/** Never answered by the worker: the MCP, the logins and their metadata. */
const UNTOUCHED = /^\/(?:mcp|oauth|auth|\.well-known)(?:\/|$)/u

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      cache.addAll([
        OFFLINE,
        SLOW,
        // Both pages are drawn while the server answers nothing, so their
        // stylesheet is kept from the first install.
        ...ASSETS.filter(
          (path) => self.registration.active || path === STYLE,
        ).map(
          (path) =>
            new Request(path, { credentials: 'omit', redirect: 'error' }),
        ),
      ]),
    ),
  )
})

// Normally the browser activates after the last controlled tab closes.
// A tab takes the next version by loading its page again, under either
// worker (#3171). This one takes over early only for a tab that is alone:
// another may be playing through the active worker, or be on its version.
self.addEventListener('message', (event) => {
  if (event.data?.type === 'finder-video') {
    registerVideo(event)
    event.ports[0]?.postMessage('ready')
    return
  }
  if (event.data?.type === 'finder-video-said') {
    sayVideo(event)
    return
  }
  if (event.data === 'finder-slow') {
    hand(event)
    return
  }
  if (event.data === 'finder-build') {
    event.ports[0]?.postMessage(BUILD)
    return
  }
  if (event.data !== 'finder-update') return
  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(async (tabs) => {
        if (tabs.length === 1 && tabs[0].id === event.source.id)
          await self.skipWaiting()
        // A page of before #3171 waits for the yes to load again.
        event.ports[0]?.postMessage(true)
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

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (changesPerson(request, url)) for (const id of slow.keys()) drop(id)
  if (request.method !== 'GET') return
  const video = videos.get(event.clientId)
  if (url.origin === self.location.origin && TORRENT.test(url.pathname)) {
    if (video?.url === request.url) video.answered = true
    event.respondWith(torrentFile(event, url))
    return
  }
  if (
    video &&
    request.destination === 'video' &&
    (url.origin === self.location.origin ||
      request.mode === 'cors' ||
      url.protocol === 'https:') &&
    video.url === request.url &&
    request.headers.has('range')
  ) {
    video.answered = true
    event.respondWith(videoRange(request, video))
    return
  }
  if (isPublicArtwork(request, url)) {
    const result = artwork(request)
    event.respondWith(result.then(({ response }) => response))
    event.waitUntil(result.then(({ write }) => write))
    return
  }
  if (url.origin !== self.location.origin) return
  if (UNTOUCHED.test(url.pathname)) return
  // The names carry a hash, so any version's cache may answer: the waiting
  // one's has the files of a tab already on it.
  if (url.pathname.startsWith('/assets/') && !url.search) {
    event.respondWith(
      caches.match(request).then((file) => file ?? fetch(request)),
    )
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

/** A page's document. One that fails is asked once more by itself while there
 * is time for it (#3169); one that is only slow never is. */
async function read(request) {
  const start = Date.now()
  const again = () =>
    self.navigator.onLine !== false &&
    !request.signal.aborted &&
    Date.now() - start < 10000
  let first
  try {
    first = await fetch(request)
  } catch (error) {
    if (again()) return fetch(request)
    throw error
  }
  if (first.status < 500 || !again()) return first
  return fetch(request).catch(() => first)
}

// Never put a deadline on a download, API, auth flow or arbitrary HTML.
// APP_PAGE is shared with the outgoing document (pwa.ts). A slow server
// is not a lost connection (#2633): the page keeps loading, and only a
// network failure or a browser that knows it is offline gets OFFLINE.
async function navigate(event) {
  const { request, resultingClientId } = event
  const kept = take(request)
  if (kept) return kept
  if (self.navigator.onLine === false) throw new TypeError('offline')
  const response = read(request)
  // Without the new tab's id its page could never be handed over.
  if (!resultingClientId || request.destination !== 'document') return response
  return (await slowPage(event, response)) ?? response
}

// A page the browser loads from a slow server (#2685). The tab gets SLOW, the page's skeleton, while its one
// request goes on here, by the id of the tab's document. That page asks for
// the answer, then opens its address again with the id in the referrer, the
// only mark of the tab a navigation carries in every browser. If the browser
// stops this worker, the request dies with it and the page asks anew.
const slow = new Map()
const address = (url) => url.split('#')[0]

/** SLOW for a tab that waited 3 s, unless a video plays in it. */
async function slowPage(event, response) {
  const { request } = event
  let answered = false
  const settled = response.then(
    () => (answered = true),
    () => (answered = true),
  )
  await soon(settled, 3000)
  if (answered || (await playing(request.url))) return undefined
  const page = await caches.open(CACHE).then((cache) => cache.match(SLOW))
  if (answered || !page || request.signal.aborted) return undefined
  keep(event, response, settled)
  return page
}

function soon(work, ms) {
  let timer
  const limit = new Promise((done) => {
    timer = setTimeout(done, ms)
  })
  return Promise.race([work, limit]).finally(() => clearTimeout(timer))
}

/** Whether an open page with a video is leaving for `url`: the video goes on
 * until the page is here (`navigation-recovery.tsx`). A frozen tab never
 * answers. */
async function playing(url) {
  const tabs = await self.clients.matchAll({
    type: 'window',
    includeUncontrolled: true,
  })
  let leaving = false
  const answers = tabs.map(
    (tab) =>
      new Promise((done) => {
        const { port1, port2 } = new MessageChannel()
        port1.onmessage = ({ data }) => {
          leaving ||= data === true
          done()
        }
        tab.postMessage({ type: 'finder-leaving', url: address(url) }, [port2])
      }),
  )
  await soon(Promise.all(answers), 300)
  return leaving
}

/** Holds a response, and this worker, until its tab takes it. A tab that
 * closed or went back never does. */
function keep(event, response, settled) {
  const id = event.resultingClientId
  slow.set(id, { url: address(event.request.url), response, settled })
  event.waitUntil(
    settled
      .then(() => new Promise((done) => setTimeout(done, 30000)))
      .then(() => drop(id)),
  )
}

function drop(id) {
  const kept = slow.get(id)
  slow.delete(id)
  kept?.response.then(({ body }) => body?.cancel()).catch(() => undefined)
}

/** Tells the slow page when its response, or its failure, is here. */
function hand(event) {
  const { id } = event.source
  const kept = slow.get(id)
  if (!kept) {
    event.ports[0].postMessage('gone')
    return
  }
  event.waitUntil(kept.settled.then(() => event.ports[0].postMessage(id)))
}

/** The kept response of the tab this navigation comes from, once. */
function take({ url, referrer }) {
  const id = URL.canParse?.(referrer)
    ? new URL(referrer).searchParams.get('finder-slow')
    : null
  const kept = slow.get(id)
  if (kept?.url !== address(url)) return undefined
  slow.delete(id)
  return kept.response
}

/** A login, a sign-out or another profile: a kept page is someone else's. */
function changesPerson({ method }, { origin, pathname }) {
  return (
    origin === self.location.origin &&
    (pathname.startsWith('/auth/') ||
      (method !== 'GET' && pathname.startsWith('/api/casa/')))
  )
}

// A registration lives only in this worker, scoped to the controlling tab.
// Cache keys contain neither the signed media URL nor the profile name.
const videos = new Map()
function registerVideo({ source, data }) {
  if (!source?.id) return
  videos.delete(source.id)
  if (!data.scope || !/^[a-f0-9]{64}$/.test(data.fileId)) return
  if (videos.size >= 64) videos.delete(videos.keys().next().value)
  videos.set(source.id, data)
}

/** What this worker did with the file of a play that failed (#2926). */
function sayVideo({ source, data, ports }) {
  const video = videos.get(source.id)
  const held = video?.url === data.url
  ports[0].postMessage(held ? (video.answered ? 'answered' : 'idle') : 'none')
}

const VIDEO = 'finder-video-v1'
let videoWrites = Promise.resolve()
async function videoLimit() {
  const settings = await caches.open('finder-video-settings')
  const setting = await settings.match('/__finder_video_limit')
  const limit = setting ? Number(await setting.text()) : 4096
  const { quota, usage } = await self.navigator.storage.estimate()
  return Math.max(
    0,
    Math.floor(Math.min(limit, 4096, (quota - usage) / 10 / MIB)),
  )
}

// Reserve one MiB per entry, even for the short tail. Admission is
// serialized across tabs. Never queue a second copy of the video stream.
async function trimVideo(cache, reserve = 0) {
  const [limit, keys] = await Promise.all([videoLimit(), cache.keys()])
  const keep = Math.max(0, limit - reserve)
  while (keys.length > keep) await cache.delete(keys.shift())
  return limit
}

async function saveBlock(cache, key, bytes) {
  if (await trimVideo(cache, 1)) await cache.put(key, new Response(bytes))
}

async function videoRange(request, video) {
  // The browser takes a later range of an opaque file only from whoever
  // fetched its start (Opaque Response Blocking), so that stays the worker.
  if (video.opaque) return fetch(request)
  // Always ask the current authorized URL first. A denial, an opaque body,
  // a different representation or an unverified range cannot hit disk.
  const requested = /^bytes=(\d+)-(\d*)$/.exec(request.headers.get('range'))
  if (!requested) return fetch(request)
  try {
    const cache = await caches.open(VIDEO)
    const trim = videoWrites.then(() => trimVideo(cache))
    videoWrites = trim.catch(() => undefined)
    if (!(await trim)) return fetch(request)
  } catch {
    return fetch(request)
  }
  let response
  if (
    request.mode === 'no-cors' &&
    new URL(request.url).origin !== self.location.origin
  ) {
    // Signed provider links can allow anonymous range reads. If they don't,
    // leave this URL to the native player, including any later seeks.
    try {
      response = await fetch(request.url, {
        headers: { Range: request.headers.get('range') },
        credentials: 'omit',
        mode: 'cors',
        cache: 'no-store',
        signal: request.signal,
      })
    } catch {
      // The original request may still work without CORS.
    }
    if (!response?.ok) {
      void response?.body?.cancel().catch(() => undefined)
      video.opaque = true
      return fetch(request)
    }
  } else response = await fetch(request, { cache: 'no-store' })
  const headers = response.headers
  const range = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(
    headers.get('content-range') ?? '',
  )
  const tag = headers.get('etag')
  if (
    response.status !== 206 ||
    !range ||
    !response.body ||
    // The Motor reads an immutable torrent file (infoHash and file index).
    // Direct links also need a strong validator because the URL can rotate.
    (!(video.torrent && tag === null) && !/^"[^"\s]+"$/.test(tag ?? '')) ||
    headers.has('content-encoding') ||
    /no-store/i.test(headers.get('cache-control') ?? '')
  )
    return response
  try {
    const [start, end, total] = range.slice(1).map(Number)
    if (
      ![start, end, total].every(Number.isSafeInteger) ||
      end < start ||
      end >= total ||
      Number(requested[1]) !== start ||
      (requested[2] && end > Number(requested[2])) ||
      Number(headers.get('content-length')) !== end - start + 1
    )
      return response
    const id = JSON.stringify([
      new URL(request.url).origin,
      video.scope,
      video.fileId,
      tag,
      total,
    ])
    const digest = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(id),
    )
    const prefix =
      '/__finder_video/' +
      Array.from(new Uint8Array(digest), (n) =>
        n.toString(16).padStart(2, '0'),
      ).join('') +
      '/'
    const cache = await caches.open(VIDEO)
    const saved = await cache.match(prefix + start)
    if (saved) {
      // Return consecutive blocks in one response, keeping the number
      // of handles bounded even for a cached feature film.
      const parts = [await saved.blob()]
      let available = parts[0].size
      while (parts.length < 16 && available > 0 && start + available <= end) {
        const next = await cache.match(prefix + (start + available))
        if (!next) break
        const blob = await next.blob()
        if (!blob.size) break
        parts.push(blob)
        available += blob.size
      }
      const block = new Blob(parts)
      const size = Math.min(block.size, end - start + 1)
      if (size > 0) {
        const result = new Headers(headers)
        result.set(
          'content-range',
          'bytes ' + start + '-' + (start + size - 1) + '/' + total,
        )
        result.set('content-length', String(size))
        void response.body.cancel().catch(() => undefined)
        return new Response(block.slice(0, size), {
          status: 206,
          headers: result,
        })
      }
    }
    let offset = start
    const block = new Uint8Array(MIB)
    let used = 0
    function store() {
      const bytes = block.slice(0, used)
      const key = prefix + offset
      offset += used
      used = 0
      videoWrites = videoWrites
        .then(() => saveBlock(cache, key, bytes))
        .catch(() => undefined)
      return videoWrites
    }
    const stream = new TransformStream({
      async transform(chunk, controller) {
        controller.enqueue(chunk)
        for (let i = 0; i < chunk.length;) {
          const count = Math.min(chunk.length - i, MIB - used)
          block.set(chunk.subarray(i, i + count), used)
          i += count
          used += count
          if (used === MIB) await store()
        }
      },
      async flush() {
        if (used && offset + used === end + 1) await store()
      },
    })
    return new Response(response.body.pipeThrough(stream), {
      status: 206,
      headers,
    })
  } catch {
    return response
  }
}

// A torrent the page plays itself (#2573): WebTorrent's server in that tab
// answers its file, and only that tab is asked. The page stops the peers;
// nothing here outlives the request.
const TORRENT = /^\/webtorrent\//u
let torrentCancels = false
function torrentHead(tab, request) {
  const { port1, port2 } = new MessageChannel()
  return new Promise((done) => {
    const quiet = setTimeout(() => done([null, port1]), 5000)
    port1.onmessage = ({ data }) => {
      clearTimeout(quiet)
      done([data, port1])
    }
    tab.postMessage(
      {
        type: 'webtorrent',
        url: request.url,
        method: request.method,
        headers: Object.fromEntries(request.headers),
        scope: self.registration.scope,
        destination: request.destination,
      },
      [port2],
    )
  })
}
async function torrentFile({ request, clientId }, url) {
  if (url.pathname === '/webtorrent/keepalive/') return new Response()
  if (url.pathname === '/webtorrent/cancel/')
    return new Response(
      new ReadableStream({
        cancel() {
          torrentCancels = true
        },
      }),
    )
  const tab = clientId ? await self.clients.get(clientId) : undefined
  if (!tab) return new Response(null, { status: 404 })
  const [head, port] = await torrentHead(tab, request)
  if (!head) return new Response(null, { status: 504 })
  let idle
  function stop() {
    port.postMessage(false)
    clearTimeout(idle)
    port.onmessage = null
  }
  if (head.body !== 'STREAM') {
    stop()
    return new Response(head.body, head)
  }
  return new Response(
    new ReadableStream({
      pull(controller) {
        return new Promise((done) => {
          port.onmessage = ({ data }) => {
            if (data) controller.enqueue(data)
            else {
              stop()
              controller.close()
            }
            done()
          }
          // Without stream cancellation, a read nobody pulls ends after 5 s.
          if (!torrentCancels) {
            clearTimeout(idle)
            idle = setTimeout(() => {
              stop()
              done()
            }, 5000)
          }
          port.postMessage(true)
        })
      },
      cancel: stop,
    }),
    head,
  )
}
