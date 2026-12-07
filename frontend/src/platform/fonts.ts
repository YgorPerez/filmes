// The self-hosted fonts: Archivo, one variable file with the weight and the
// width axes (DESIGN.md, Typography, #986), and the old world's Rubik 500,
// 700 and 800 and Permanent Marker 400 (docs/design/locadora-de-bairro.md),
// latin subset, in woff2, at `/fonts/*` with the
// stylesheet that declares them and their licenses. The app links
// `/fonts/fonts.css`.
//
// The files live in `src/fonts/` and go into the server bundle (`?inline`,
// `?raw`): their paths and headers are this module's, not the static
// server's.

import archivoLicense from '../fonts/archivo-OFL.txt?raw'
import archivoVar from '../fonts/archivo-latin-var.woff2?inline'
import permanentMarker400 from '../fonts/permanent-marker-latin-400.woff2?inline'
import permanentMarkerLicense from '../fonts/permanent-marker-LICENSE.txt?raw'
import rubikLicense from '../fonts/rubik-OFL.txt?raw'
import rubik500 from '../fonts/rubik-latin-500.woff2?inline'
import rubik700 from '../fonts/rubik-latin-700.woff2?inline'
import rubik800 from '../fonts/rubik-latin-800.woff2?inline'

const PREFIX = '/fonts/'

const FACES = [
  {
    family: 'Archivo',
    weight: '100 900',
    stretch: '62% 125%',
    file: 'archivo-latin-var.woff2',
    data: archivoVar,
  },
  {
    family: 'Rubik',
    weight: 500,
    file: 'rubik-latin-500.woff2',
    data: rubik500,
  },
  {
    family: 'Rubik',
    weight: 700,
    file: 'rubik-latin-700.woff2',
    data: rubik700,
  },
  {
    family: 'Rubik',
    weight: 800,
    file: 'rubik-latin-800.woff2',
    data: rubik800,
  },
  {
    family: 'Permanent Marker',
    weight: 400,
    file: 'permanent-marker-latin-400.woff2',
    data: permanentMarker400,
  },
] as const

const fontFace = (face: (typeof FACES)[number]) =>
  [
    '@font-face {',
    `  font-family: '${face.family}';`,
    '  font-style: normal;',
    `  font-weight: ${face.weight};`,
    ...('stretch' in face ? [`  font-stretch: ${face.stretch};`] : []),
    '  font-display: swap;',
    `  src: url('./${face.file}') format('woff2');`,
    '}',
  ].join('\n')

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
  ...FACES.map(
    (face) =>
      [face.file, { body: bytesOf(face.data), type: 'font/woff2' }] satisfies [
        string,
        File,
      ],
  ),
  [
    'fonts.css',
    {
      body: `${FACES.map(fontFace).join('\n\n')}\n`,
      type: 'text/css; charset=utf-8',
    },
  ],
  ['archivo-OFL.txt', { body: archivoLicense, type: TEXT }],
  ['rubik-OFL.txt', { body: rubikLicense, type: TEXT }],
  [
    'permanent-marker-LICENSE.txt',
    { body: permanentMarkerLicense, type: TEXT },
  ],
])

/** The stylesheet and the faces, as a page asks for them: what the service
 * worker keeps for the offline page (`pwa.ts`). */
export const FONT_PATHS: readonly string[] = [
  `${PREFIX}fonts.css`,
  ...FACES.map((face) => `${PREFIX}${face.file}`),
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
