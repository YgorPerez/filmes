// The installable app (#576, map #457): the manifest, its icons, the
// service worker at the root and the offline page it falls back to. Like
// `fonts.ts`, the files go into the server bundle and this module answers
// for them before the app, with no database: the manifest and `/sw.js` with
// `no-cache`, so a deploy reaches the phone on its next visit (Nginx passes
// the header on, `nginx/filmes.conf`).

import { createHash } from 'node:crypto'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import css from '../styles.css?url'
import { OfflinePage } from '#/ui/offline-page'
import { OFFLINE } from '#/ui/offline-page.copy'
import icon192 from '#/ui/app-icon-192.png?inline'
import icon512 from '#/ui/app-icon-512.png?inline'
import iconMaskable from '#/ui/app-icon-maskable-512.png?inline'
import appleTouchIcon from '#/ui/apple-touch-icon.png?inline'
import tokens from '#/ui/tokens.css?raw'
import favicon from '#/ui/favicon.svg?url'
import { FONT_PATHS } from './fonts'
import workerPush from './service-worker-push.js?raw'
import worker from './service-worker.js?raw'

/** Where the offline page is served and cached. */
const OFFLINE_PATH = '/sem-conexao'

/** A light color of the design tokens (`ui/tokens.css`): its first
 * declaration, before the dark ones. */
const token = (name: string): string => {
  const color = new RegExp(`--color-${name}:\\s*(#[0-9a-f]{6});`, 'u').exec(
    tokens,
  )?.[1]
  if (!color) throw new Error(`no --color-${name} in tokens.css`)
  return color
}

const ICONS = [
  { file: 'app-icon-192.png', data: icon192, sizes: '192x192' },
  { file: 'app-icon-512.png', data: icon512, sizes: '512x512' },
  {
    file: 'app-icon-maskable-512.png',
    data: iconMaskable,
    sizes: '512x512',
    purpose: 'maskable',
  },
] as const

const MANIFEST = {
  name: 'filmes',
  short_name: 'filmes',
  description: 'Recomendações de filmes com evidência.',
  lang: 'pt-BR',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  theme_color: token('case'),
  background_color: token('ground'),
  icons: ICONS.map(({ file, sizes, ...rest }) => ({
    src: `/icons/${file}`,
    sizes,
    type: 'image/png',
    ...('purpose' in rest ? { purpose: rest.purpose } : {}),
  })),
}

const offlineHtml = () =>
  `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">` +
  `<meta name="viewport" content="width=device-width, initial-scale=1">` +
  `<title>${OFFLINE.title} · filmes</title>` +
  `<link rel="stylesheet" href="/fonts/fonts.css">` +
  `<link rel="stylesheet" href="${css}">` +
  `<link rel="icon" type="image/svg+xml" href="${favicon}">` +
  `</head><body>${renderToStaticMarkup(createElement(OfflinePage))}</body></html>`

/** The service worker, with what it precaches and the cache it goes in,
 * named by a hash of both, so a deploy that changes either one replaces
 * the old cache. */
function serviceWorker(page: string): string {
  // The favicon is a `data:` URL in the build, inside the page itself, and
  // the stylesheet has no URL in the tests (Vitest skips the CSS).
  const shell = [
    OFFLINE_PATH,
    ...(css ? [css] : []),
    ...FONT_PATHS,
    '/icons/app-icon-192.png',
  ]
  const source = `${workerPush}\n${worker.replace('__SHELL__', JSON.stringify(shell))}`
  const version = createHash('sha256')
    .update(source)
    .update(page)
    .digest('hex')
    .slice(0, 12)
  return source.replace('__CACHE__', `filmes-${version}`)
}

/** A data URL's bytes (what `?inline` gives). */
const bytesOf = (dataUrl: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(
    Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'),
  )

interface File {
  readonly body: Uint8Array<ArrayBuffer> | string
  readonly type: string
  readonly cache: string
}

const MONTH = 'public, max-age=2592000'
const OFFLINE_PAGE = offlineHtml()

const FILES: ReadonlyMap<string, File> = new Map<string, File>([
  [
    '/manifest.webmanifest',
    {
      body: JSON.stringify(MANIFEST),
      type: 'application/manifest+json',
      cache: 'no-cache',
    },
  ],
  [
    '/sw.js',
    {
      body: serviceWorker(OFFLINE_PAGE),
      type: 'text/javascript; charset=utf-8',
      cache: 'no-cache',
    },
  ],
  [
    OFFLINE_PATH,
    { body: OFFLINE_PAGE, type: 'text/html; charset=utf-8', cache: 'no-cache' },
  ],
  [
    '/apple-touch-icon.png',
    { body: bytesOf(appleTouchIcon), type: 'image/png', cache: MONTH },
  ],
  ...ICONS.map(
    ({ file, data }) =>
      [
        `/icons/${file}`,
        { body: bytesOf(data), type: 'image/png', cache: MONTH },
      ] satisfies [string, File],
  ),
])

const isOurs = (pathname: string) =>
  FILES.has(pathname) || pathname.startsWith('/icons/')

/** The answer for the manifest, its icons, `/sw.js` and the offline page,
 * or null for any other path. */
export function pwaRequest(request: Request): Response | null {
  const { pathname } = new URL(request.url)
  if (!isOurs(pathname)) return null
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
  const file = FILES.get(pathname)
  if (!file) return new Response('Ícone não encontrado.', { status: 404 })
  return new Response(request.method === 'HEAD' ? null : file.body, {
    headers: {
      'content-type': file.type,
      'cache-control': file.cache,
      ...(pathname === '/sw.js' ? { 'service-worker-allowed': '/' } : {}),
    },
  })
}
