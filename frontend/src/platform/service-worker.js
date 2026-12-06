// The service worker at `/sw.js` (#576), served by `pwa.ts`, which fills
// CACHE (a hash of what it precaches) and SHELL (the offline page, the
// stylesheets, the fonts and the icons). Navigations go to the network and,
// without one, get the offline page; the shell comes from the cache. The
// build's scripts and styles (`/assets/*`, named by a hash of their
// content) and the fonts (`/fonts/*`, renamed when they change) come from
// the cache too, kept there on their first fetch (#898); a deploy names a
// new CACHE, and `activate` drops the old one with them. It caches nothing
// else: not `/mcp`, `/oauth/*`, `/auth/*`, a POST, nor any page (the
// Session link's signed pages included), so nothing private is ever kept
// on the phone.

const CACHE = '__CACHE__'
const SHELL = __SHELL__
const OFFLINE = '/sem-conexao'
/** Never answered by the worker: the MCP, the logins and their metadata. */
const UNTOUCHED = /^\/(?:mcp|oauth|auth|\.well-known)(?:\/|$)/u
/** Never changes under its name: the build's files and the fonts. */
const IMMUTABLE = /^\/(?:assets|fonts)\//u

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) =>
        cache.addAll(
          SHELL.map((path) => new Request(path, { cache: 'reload' })),
        ),
      )
      .then(() => self.skipWaiting()),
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

self.addEventListener('fetch', (event) => {
  const { request } = event
  const url = new URL(request.url)
  if (request.method !== 'GET' || url.origin !== self.location.origin) return
  if (UNTOUCHED.test(url.pathname)) return
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(OFFLINE).then((page) => page ?? Response.error()),
      ),
    )
    return
  }
  if (SHELL.includes(url.pathname))
    event.respondWith(
      caches.match(url.pathname).then((hit) => hit ?? fetch(request)),
    )
  else if (IMMUTABLE.test(url.pathname)) event.respondWith(cacheFirst(request))
})

/** The cached copy, or the network's answer, kept when it is a whole 200. */
async function cacheFirst(request) {
  const cache = await caches.open(CACHE)
  const hit = await cache.match(request)
  if (hit) return hit
  const response = await fetch(request)
  if (response.status === 200) await cache.put(request, response.clone())
  return response
}
