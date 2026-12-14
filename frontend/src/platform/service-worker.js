// The service worker at `/sw.js` (#576, #1736), served by `pwa.ts`. It handles
// web push (`service-worker-push.js`, prepended by `pwa.ts`) and keeps only
// the minimal offline fallback page (`/sem-conexao`) in a stable cache.
// Hashed assets (`/assets/*`) and fonts (`/fonts/*.woff2`) rely on browser
// and Cloudflare HTTP `immutable` caching rather than SW precaching or
// per-deploy cache wipes. It caches nothing else: not `/mcp`, `/oauth/*`,
// `/auth/*`, a POST, nor any page, so nothing private is ever kept on the
// phone.

const CACHE = 'filmes-offline'
const OFFLINE = '/sem-conexao'
/** Never answered by the worker: the MCP, the logins and their metadata. */
const UNTOUCHED = /^\/(?:mcp|oauth|auth|\.well-known)(?:\/|$)/u

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.add(OFFLINE))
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
  if (request.mode !== 'navigate') return
  event.respondWith(
    fetch(request).catch(() =>
      caches.match(OFFLINE).then((page) => page ?? Response.error()),
    ),
  )
})
