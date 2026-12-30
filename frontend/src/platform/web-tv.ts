// The page of a TV's browser (#4024, ADR 0014, "The page of a TV's browser"). A browser has nowhere to keep a token
// that a script cannot read, so the page's is in an HttpOnly cookie (`page-cookie.ts`), and this is the only file that reads it. A request
// has to say it is the page's and come from this site for the cookie to count; anything else, the site signed in on the
// same computer included, goes on as if it were not there. The live socket asks through here too (`server/live.ts`).
// Server only.
import { deviceVideoViewer } from '../../server/video-proxy'
import { isFromPage, pageAnswer, pageCookie, refused } from './page-cookie'

/** What the page says it is, in `X-Finder-Device`. */
const WEB_TV = 'web-tv'
export const isWebTv = (request: Pick<Request, 'headers'>) =>
  request.headers.get('x-finder-device') === WEB_TV

/** The two that come before there is a cookie. */
const PAIRING = new Set(['codigo', 'token'])
/** All the page asks with it. The rest of the TV API stays closed to it. */
const WITH_COOKIE = new Set([
  'perfis',
  'controles',
  'sair',
  // Its player (#4025).
  'desbloquear',
  'transmitir',
  'resolver',
  'posicao',
  'assistida',
  'legendas',
  'desfecho',
  // Refused to any other kind of device (#4026).
  'conversao',
])
/** Takes back what a PIN opened, once the player closes. Answered here: only this cookie knows of it. */
const LOCK = 'trancar'
/** Those that never carry what a PIN opened, so that a locked profile is always told as locked: each viewing asks. */
const WITHOUT_PROOF = new Set(['perfis', 'controles', 'sair'])

/** The most a browser keeps a cookie; each opening of the page renews it. */
const TV = pageCookie('tv', 400 * 24 * 60 * 60)
/** What the PINs typed on the page opened, for as long as the server takes it. Its script never sees it either. */
const PROOFS = pageCookie('tv-pin', 6 * 60 * 60)
export function tvVideoViewer(request: Request, origin: string, path: string) {
  const device = TV.read(request, origin)
  return device && deviceVideoViewer(device)(path)
}

/** The last two: while one profile gives its place to another, both are open. */
const proofsOf = (request: Request, origin: string) =>
  (PROOFS.read(request, origin) ?? '')
    .split('.')
    .filter((proof) => /^[\w-]{56}$/.test(proof))
    .slice(-2)

/** A private sidecar is fetched directly by the same-origin player. */
export function tvSubtitleBearer(request: Request, origin: string) {
  const token = TV.read(request, origin)
  return token && [token, ...proofsOf(request, origin)].join('.')
}

/** A PIN taken: its proof goes to the cookie, and the page hears only that it was right. */
async function unlocked(answered: Response, request: Request, origin: string) {
  const { unlock } = (await answered.json()) as { unlock?: string }
  const proofs = proofsOf(request, origin)
  if (unlock) proofs.push(unlock)
  return pageAnswer(
    { confirmed: true },
    PROOFS.set(origin, proofs.slice(-2).join('.')),
  )
}

/** The headers `/tv` opens with: a page that just opened has nobody's PIN. */
export const lockedAgain = (request: Request, origin: string) =>
  proofsOf(request, origin).length > 0 ? PROOFS.end(origin) : undefined

function withCookie(answer: Response, cookie: string) {
  answer.headers.append('set-cookie', cookie)
  return answer
}

/** A request marked as the page's: `answer` gets it as any device's, with the cookie's token as its bearer, and the
 * page gets the reply with no token in it. */
export async function serveWebTv(
  request: Request,
  action: string,
  origin: string | undefined,
  answer: (request: Request) => Promise<Response>,
): Promise<Response> {
  if (
    !isFromPage(request, origin) ||
    !(PAIRING.has(action) || WITH_COOKIE.has(action) || action === LOCK)
  )
    return refused('forbidden')
  if (action === LOCK) return pageAnswer({ locked: true }, PROOFS.end(origin))
  const headers = new Headers(request.headers)
  headers.delete('cookie')
  const token = TV.read(request, origin)
  if (!PAIRING.has(action)) {
    if (!token) return refused('unauthorized')
    const proofs = WITHOUT_PROOF.has(action) ? [] : proofsOf(request, origin)
    headers.set('authorization', `Bearer ${[token, ...proofs].join('.')}`)
  }
  const reads = action === 'perfis'
  const answered = await answer(
    new Request(request.url, {
      method: reads ? 'GET' : 'POST',
      headers,
      // A page that went away stops what it asked for.
      signal: request.signal,
      ...(!reads && { body: await request.text() }),
    }),
  )
  if (answered.status !== 200) return answered
  if (action === 'token') {
    const { deviceToken, id } = (await answered.json()) as {
      deviceToken: string
      id: string
    }
    return pageAnswer({ id }, TV.set(origin, deviceToken))
  }
  if (action === 'desbloquear') return unlocked(answered, request, origin)
  if (action === 'sair') return withCookie(answered, TV.end(origin))
  if (reads && token) return withCookie(answered, TV.set(origin, token))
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
