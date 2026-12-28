// The page a TV's own browser opens at `/tv` (#4024): it shows the code that puts the TV in a Casa, and then waits for
// a title. It is a document of its own, off the router: TVs from 2020 have Chromium 68, which neither the site's
// JavaScript nor its CSS runs on. Its one script and its CSS are `ui/tv-page/`, built apart (`vite.tv.config.ts`).
// Server only.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { MKV_PROBE } from '@filmes/finder/native-containers'
import { CAST_PATH } from '#/content/cast'
import { signInPath } from '#/content/paths'
import { MARK_MIDDLE, MARK_STEM, MARK_TOP } from '#/ui/ds/logo'
import { authFromEnvironment } from './owners'
import { serverEnv } from './server-env'
import { openHousehold } from './shared-browsers'
import { lockedAgain } from './web-tv'

/** `parts`: what the script loads only when it needs it. */
type Files = { script: string; style: string; parts: string[] }
let built: Files | undefined
const serverFolder = () => dirname(process.argv[1]!)

/** The build's file names, beside the server's entry. In development, Vite serves the sources. */
function files(): Files {
  if (!import.meta.env.PROD)
    return {
      script: '/src/ui/tv-page/main.ts',
      style: '/src/ui/tv-page/tv-page.css',
      parts: [],
    }
  return (built ??= JSON.parse(
    readFileSync(join(serverFolder(), 'tv-page.json'), 'utf8'),
  ) as Files)
}

/** One of the page's files. Nginx answers them in production; Nitro has only the ones there when it built its list,
 * before these. */
function fileOf(pathname: string) {
  const { script, style, parts } = files()
  if (![script, style, ...parts].includes(pathname)) return null
  return new Response(
    readFileSync(join(serverFolder(), '../public', pathname)),
    {
      headers: {
        'cache-control': 'public, max-age=31536000, immutable',
        'content-type':
          pathname === style
            ? 'text/css; charset=utf-8'
            : 'text/javascript; charset=utf-8',
      },
    },
  )
}

/** What makes `/tv` the page where a phone confirms a TV: the QR's address, and the ways back to it. */
const APPROVAL = ['codigo', 'celular', 'erro']

/** The TV's page and its files, or null for the app: `/tv` of someone signed in or in a Casa, or with a code, is the approval page. It does not
 * look at the User-Agent. */
export function tvPage(request: Request): Response | null {
  const { pathname, searchParams, origin } = new URL(request.url)
  if (request.method !== 'GET') return null
  if (pathname.startsWith('/assets/tv-page-')) return fileOf(pathname)
  const { APP_ORIGIN: site = origin, FILMES_CAST_RECEIVER: cast } = serverEnv()
  // With no receiver of ours, there is no such page.
  if (pathname === CAST_PATH) return cast ? castPage(site) : null
  if (pathname !== '/tv') return null
  if (APPROVAL.some((name) => searchParams.has(name))) return null
  if (authFromEnvironment().verifiedSession(request)) return null
  if (openHousehold(request) !== undefined) return null
  const answer = page(site)
  const locked = lockedAgain(request, site)
  if (locked) answer.headers.append('set-cookie', locked)
  return answer
}

/** Where the converted version of a file comes from (#4026), in pieces the page itself asks for. */
const CONVERTER = 'https://*.real-debrid.com'

/** `before`: what comes ahead of the page's own script. `main`: more of its
 * element. */
function documentOf(
  { title, before = '', main = '', after = '' }: Record<string, string>,
  headers: Record<string, string>,
) {
  const { script, style } = files()
  return new Response(
    `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width, initial-scale=1">` +
      `<meta name="robots" content="noindex">` +
      `<title>${title}</title>` +
      `<link rel="stylesheet" href="/fonts/fonts.css">` +
      `<link rel="stylesheet" href="${style}">` +
      before +
      `<script type="module" src="${script}"></script>` +
      `</head><body><header><svg class="logo" viewBox="0 0 16 16" aria-hidden="true">` +
      `<path class="front" d="${MARK_STEM}"/><path class="fold" d="${MARK_TOP + MARK_MIDDLE}"/></svg>Finder</header>` +
      `<main id="tv" ${main}><h1>Abrindo o Finder…</h1>` +
      `<p>Se esta tela não mudar, o navegador desta TV é antigo demais para o Finder.</p></main>` +
      after +
      `</body></html>`,
    {
      headers: {
        'cache-control': 'no-store',
        'content-type': 'text/html; charset=utf-8',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'same-origin',
        ...headers,
      },
    },
  )
}

/** What both pages load. The video is a link of whichever debrid the Casa has, and the subtitles are the site's. */
const policy = (
  origin: string,
  { scripts = '', connects }: { scripts?: string; connects: string },
) =>
  `default-src 'none'; script-src 'self'${scripts}; style-src 'self'; font-src 'self'; img-src 'self' data:; ` +
  `media-src 'self' blob: ${origin.startsWith('https://') ? 'https:' : 'http: https:'}; ` +
  `connect-src 'self' ${connects} ${CONVERTER}${origin.startsWith('https://') ? '' : ' http:'}; form-action 'none'; base-uri 'none'`

const page = (origin: string) =>
  documentOf(
    {
      title: 'Finder na TV',
      // Only paired browsers probe MKV. Keep the clip off the Chromecast.
      main: `data-site="${new URL(origin).host}" data-mkv="${MKV_PROBE}"`,
      after: `<footer>Está no celular ou no computador? <a href="${signInPath('/tv')}">Entre para conectar uma TV</a></footer>`,
    },
    {
      // An older Chromium does not take a `wss:` address as `'self'`.
      'content-security-policy': `${policy(origin, { connects: origin.replace(/^http/, 'ws') })}; frame-ancestors 'none'`,
      'x-frame-options': 'DENY',
    },
  )

/** Google's, which a receiver has to load from there. */
const CAST_SDK = 'https://www.gstatic.com'
/** How that script talks to the device it runs on. */
const CAST_DEVICE = 'ws://localhost:8008'

/** The page Google opens on a Chromecast (#4029). Whether the device shows it inside a page of its own is not
 * written anywhere, so it does not refuse to be; with nothing but a grant to play, there is nothing to click in it. */
const castPage = (origin: string) =>
  documentOf(
    {
      title: 'Finder no Chromecast',
      before: `<script src="${CAST_SDK}/cast/sdk/libs/caf_receiver/v3/cast_receiver_framework.js"></script>`,
      main: 'data-cast',
    },
    {
      'content-security-policy': policy(origin, {
        scripts: ' ' + CAST_SDK,
        connects: CAST_DEVICE,
      }),
    },
  )
