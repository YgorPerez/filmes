// The page of a TV's browser (#4024, ADR 0014, "The page of a TV's browser"). A browser has nowhere to keep a token
// that a script cannot read, so the page's is in an HttpOnly cookie, and this is the only file that reads it. A request
// has to say it is the page's and come from this site for the cookie to count; anything else, the site signed in on the
// same computer included, goes on as if it were not there. The live socket asks through here too (`server/live.ts`).
// Server only.
import { reply } from './app-reply'
import { readCookie } from './server-env'

/** What the page says it is, in `X-Finder-Device`. */
const WEB_TV = 'web-tv'
export const isWebTv = (request: Pick<Request, 'headers'>) =>
  request.headers.get('x-finder-device') === WEB_TV

/** The two that come before there is a cookie. */
const PAIRING = new Set(['codigo', 'token'])
/** All the page asks with it. The rest of the TV API stays closed to it. */
const WITH_COOKIE = new Set(['perfis', 'controles', 'sair'])

/** The most a browser keeps a cookie; each opening of the page renews it. */
const LIFETIME = 400 * 24 * 60 * 60

const secure = (origin: string) => origin.startsWith('https://')
const cookieName = (origin: string) =>
  secure(origin) ? '__Host-tv' : 'local-tv'
const setCookie = (origin: string, token: string, seconds = LIFETIME) =>
  `${cookieName(origin)}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${secure(origin) ? '; Secure' : ''}`

function withCookie(answer: Response, cookie: string) {
  answer.headers.append('set-cookie', cookie)
  return answer
}

/** A request marked as the page's: `answer` gets it as any device's, with the cookie's token as its bearer, and the
 * page gets the reply with no token in it. It is always a POST, which says its origin in every browser. */
export async function serveWebTv(
  request: Request,
  action: string,
  origin: string | undefined,
  answer: (request: Request) => Promise<Response>,
): Promise<Response> {
  if (
    !origin ||
    request.headers.get('origin') !== origin ||
    request.method !== 'POST' ||
    !(PAIRING.has(action) || WITH_COOKIE.has(action))
  )
    return reply({ error: 'forbidden' }, 403)
  const headers = new Headers(request.headers)
  headers.delete('cookie')
  const token = readCookie(request, cookieName(origin))
  if (!PAIRING.has(action)) {
    if (!token) return reply({ error: 'unauthorized' }, 401)
    headers.set('authorization', `Bearer ${token}`)
  }
  const reads = action === 'perfis'
  const answered = await answer(
    new Request(request.url, {
      method: reads ? 'GET' : 'POST',
      headers,
      ...(!reads && { body: await request.text() }),
    }),
  )
  if (answered.status !== 200) return answered
  if (action === 'token') {
    const { deviceToken, id } = (await answered.json()) as {
      deviceToken: string
      id: string
    }
    return withCookie(reply({ id }), setCookie(origin, deviceToken))
  }
  if (action === 'sair') return withCookie(answered, setCookie(origin, '', 0))
  if (reads && token) return withCookie(answered, setCookie(origin, token))
  return answered
}

const MAKERS: readonly (readonly [RegExp, string])[] = [
  [/Tizen|SMART-TV/i, 'da TV Samsung'],
  [/Web0S|webOS/i, 'da TV LG'],
  [/\bAFT\w+|Silk|Fire ?TV/i, 'da Fire TV'],
  [/BRAVIA/i, 'da TV Sony'],
  [/VIDAA|Hisense/i, 'da TV Hisense'],
  [/Philips/i, 'da TV Philips'],
  [/\bTCL\b/i, 'da TV TCL'],
]

/** The name Aparelhos gives a TV paired by its browser: one of these, whatever its User-Agent says. */
export const webTvName = (userAgent: string | null) =>
  'Navegador ' +
  (MAKERS.find(([known]) => known.test(userAgent ?? ''))?.[1] ?? 'de TV')
