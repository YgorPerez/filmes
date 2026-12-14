// Archivo is served by the app so the offline page can cache its variable face.
import archivoLicense from '../fonts/archivo-OFL.txt?raw'
import archivoVar from '../fonts/archivo-latin-var.woff2?inline'

const PREFIX = '/fonts/'
const FACE = 'archivo-latin-var.woff2'
const stylesheet = `@font-face {
  font-family: 'Archivo';
  font-style: normal;
  font-weight: 100 900;
  font-stretch: 62% 125%;
  font-display: swap;
  src: url('./${FACE}') format('woff2');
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
  [FACE, { body: bytesOf(archivoVar), type: 'font/woff2' }],
  ['fonts.css', { body: stylesheet, type: 'text/css; charset=utf-8' }],
  ['archivo-OFL.txt', { body: archivoLicense, type: TEXT }],
])

export const FONT_PATHS: readonly string[] = [
  `${PREFIX}fonts.css`,
  `${PREFIX}${FACE}`,
]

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
