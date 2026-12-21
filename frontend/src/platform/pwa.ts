import { readdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { openStorage } from '#/ui/billboard-marks'
import { renderToStaticMarkup } from 'react-dom/server'
import { createElement } from 'react'
import { OfflinePage } from '#/ui/offline-page'
import { OFFLINE, SLOW } from '#/ui/account-labels'

// The app serves both faces and their licenses under /fonts/.
import archivoLicense from '../fonts/archivo-OFL.txt?raw'
import archivoVar from '../fonts/archivo-latin-var.woff2?inline'
import marker from '../fonts/permanent-marker-latin-400.woff2?inline'
import markerLicense from '../fonts/permanent-marker-LICENSE.txt?raw'

const PREFIX = '/fonts/'
const HAND = 'permanent-marker-latin-400.woff2'
const FACE = 'archivo-latin-var.woff2'
const stylesheet = `@font-face {
  font-family: 'Archivo';
  font-style: normal;
  font-weight: 100 900;
  font-stretch: 62% 125%;
  font-display: swap;
  src: url('./${FACE}') format('woff2');
}

@font-face {
  font-family: 'Permanent Marker';
  font-style: normal;
  font-weight: 400;
  font-display: swap;
  src: url('./${HAND}') format('woff2');
}
`

/** A data URL's bytes (what `?inline` gives). */
const bytesOf = (dataUrl: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(',') + 1)), (c) =>
    c.charCodeAt(0),
  )

interface File {
  readonly body: Uint8Array<ArrayBuffer> | string
  readonly type: string
}

const TEXT = 'text/plain; charset=utf-8'

const FILES: ReadonlyMap<string, File> = new Map<string, File>([
  [HAND, { body: bytesOf(marker), type: 'font/woff2' }],
  ['permanent-marker-LICENSE.txt', { body: markerLicense, type: TEXT }],
  [FACE, { body: bytesOf(archivoVar), type: 'font/woff2' }],
  ['fonts.css', { body: stylesheet, type: 'text/css; charset=utf-8' }],
  ['archivo-OFL.txt', { body: archivoLicense, type: TEXT }],
])

/** The answer for `/fonts/*`, or null for any other path. */
export function fontRequest(request: Request): Response | null {
  const { pathname } = new URL(request.url)
  if (!pathname.startsWith(PREFIX)) return null
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
  const file = FILES.get(pathname.slice(PREFIX.length))
  if (!file) return new Response('Fonte não encontrada.', { status: 404 })
  return new Response(request.method === 'HEAD' ? null : file.body, {
    headers: {
      'content-type': file.type,
      // A month: the names carry no hash, and a new face gets a new name.
      'cache-control': 'public, max-age=2592000',
    },
  })
}

// The installable app (#576, map #457): the manifest, its icons, the service worker at the root and the offline page
// it falls back to. Like `pwa.ts`, the files go into the server bundle and this module answers for them before the
// app, with no database: the manifest and `/sw.js` with `no-cache`, so a deploy reaches the phone on its next visit
// (Nginx passes the header on, `nginx/filmes.conf`).

import css from '../ui/app.css?url'

import icon192 from '../../public/brand/app-icon-192.png?inline'
import icon512 from '../../public/brand/app-icon-512.png?inline'
import iconMaskable from '../../public/brand/app-icon-maskable-512.png?inline'
import appleTouchIcon from '../../public/brand/apple-touch-icon.png?inline'
import favicon from '../../public/favicon.svg?inline'
import tokens from '#/ui/tokens.css?raw'
import reader from './offline-reader.js?raw'
import slowReader from './slow-reader.js?raw'
import workerPush from './service-worker-push.js?raw'
import worker from './service-worker.js?raw'

/** Where the offline page is served and cached. */
const OFFLINE_PATH = '/sem-conexao'
/** The page of a cold open the server is slow to answer (#2685). */
const SLOW_PATH = '/demorando'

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
  name: 'Finder',
  short_name: 'Finder',
  description: 'Recomendações de filmes com evidência.',
  lang: 'pt-BR',
  start_url: '/',
  scope: '/',
  display: 'standalone',
  theme_color: token('case'),
  background_color: token('ground'),
  icons: ICONS.map(({ file, sizes, ...rest }) => ({
    // The previous art can remain in the browser cache for a month.
    src: `/icons/${file}?finder`,
    sizes,
    type: 'image/png',
    ...('purpose' in rest ? { purpose: rest.purpose } : {}),
  })),
}

const standaloneHtml = (
  copy: typeof OFFLINE | typeof SLOW,
  fonts: string,
  script: string,
) =>
  `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">` +
  `<meta name="viewport" content="width=device-width, initial-scale=1">` +
  `<title>${copy.title.replace(/\.$/u, '')} · Finder</title>` +
  fonts +
  `<link rel="stylesheet" href="${css}">` +
  `<link rel="icon" type="image/svg+xml" href="${favicon}">` +
  `</head><body>${renderToStaticMarkup(createElement(OfflinePage, { copy }))}<script type="module">${script}</script></body></html>`

import { APP_PAGE } from '#/content/offline-path'
// Nitro's server and public directories are siblings in the image and in e2e.
function publicAssets() {
  if (!import.meta.env.PROD) return []
  const dir = resolve(dirname(process.argv[1]!), '../public/assets')
  return readdirSync(dir)
    .filter((name) => /^[\w.-]+-[\w-]{8}\.(?:js|css|woff2)$/u.test(name))
    .sort()
    .map((name) => '/assets/' + name)
}
const SERVICE_WORKER = `const BUILD = ${JSON.stringify(import.meta.env.FINDER_BUILD)};\nconst ASSETS = ${JSON.stringify(publicAssets())};\nconst APP_PAGE = ${APP_PAGE.toString()};\nconst STYLE = ${JSON.stringify(css)};\n${workerPush}\n${worker}`

/** A data URL's bytes (what `?inline` gives). */
const pwaBytesOf = (dataUrl: string): Uint8Array<ArrayBuffer> =>
  Uint8Array.from(
    Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64'),
  )

interface PwaFile {
  readonly body: Uint8Array<ArrayBuffer> | string
  readonly type: string
  readonly cache: string
}

const MONTH = 'public, max-age=2592000'
const OFFLINE_PAGE = standaloneHtml(
  OFFLINE,
  `<link rel="stylesheet" href="/fonts/fonts.css">`,
  `const openStorage = ${openStorage.toString()};\n${reader}`,
)
// The server is answering late: the faces are declared in the page, so no
// stylesheet of fonts holds its first paint. The referrer carries the tab's
// id to the worker, whatever policy the document's address asks for.
const SLOW_PAGE = standaloneHtml(
  SLOW,
  `<meta name="referrer" content="same-origin">` +
    `<style>${stylesheet.replaceAll("'./", `'${PREFIX}`)}</style>`,
  slowReader,
)

const PWA_FILES: ReadonlyMap<string, PwaFile> = new Map<string, PwaFile>([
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
      body: SERVICE_WORKER,
      type: 'text/javascript; charset=utf-8',
      cache: 'no-cache',
    },
  ],
  [
    OFFLINE_PATH,
    { body: OFFLINE_PAGE, type: 'text/html; charset=utf-8', cache: 'no-cache' },
  ],
  [
    SLOW_PATH,
    { body: SLOW_PAGE, type: 'text/html; charset=utf-8', cache: 'no-cache' },
  ],
  [
    '/apple-touch-icon.png',
    { body: pwaBytesOf(appleTouchIcon), type: 'image/png', cache: MONTH },
  ],
  ...ICONS.map(
    ({ file, data }) =>
      [
        `/icons/${file}`,
        { body: pwaBytesOf(data), type: 'image/png', cache: MONTH },
      ] satisfies [string, PwaFile],
  ),
])

const isOurs = (pathname: string) =>
  PWA_FILES.has(pathname) || pathname.startsWith('/icons/')

/** The answer for the manifest, its icons, `/sw.js` and the offline page,
 * or null for any other path. */
export function pwaRequest(request: Request): Response | null {
  const { pathname } = new URL(request.url)
  if (!isOurs(pathname)) return null
  if (request.method !== 'GET' && request.method !== 'HEAD')
    return new Response(null, { status: 405, headers: { allow: 'GET, HEAD' } })
  const file = PWA_FILES.get(pathname)
  if (!file) return new Response('Ícone não encontrado.', { status: 404 })
  return new Response(request.method === 'HEAD' ? null : file.body, {
    headers: {
      'content-type': file.type,
      'cache-control': file.cache,
      ...(pathname === '/sw.js' ? { 'service-worker-allowed': '/' } : {}),
    },
  })
}
