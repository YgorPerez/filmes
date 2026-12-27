// The cookie of a page that plays with no login of its own: a TV's browser (`web-tv.ts`) and a Chromecast (`cast.ts`,
// ADR 0014). It is HttpOnly and SameSite=Strict, and counts only in a POST that says it came from this site. Their
// answers, and the refusals of both, are here too. Server only.
import { readCookie } from './server-env'

/** An answer no cache keeps, with the cookie it changes. */
export function pageAnswer(body: unknown, cookie?: string) {
  const headers = new Headers({ 'Cache-Control': 'private, no-store' })
  if (cookie !== undefined) headers.append('set-cookie', cookie)
  return Response.json(body, { headers })
}

const REFUSALS = {
  invalid_request: 400,
  /** The cookie is over, or there is none. */
  unauthorized: 401,
  forbidden: 403,
  not_found: 404,
  unavailable: 503,
} as const
export const refused = (error: keyof typeof REFUSALS) =>
  Response.json(
    { error },
    {
      status: REFUSALS[error],
      headers: { 'Cache-Control': 'private, no-store' },
    },
  )

/** Whether it is a POST of a page of this site: every browser says the origin
 * of one. */
export const isFromPage = (
  request: Request,
  origin: string | undefined,
): origin is string =>
  origin !== undefined &&
  request.headers.get('origin') === origin &&
  request.method === 'POST'

/** One named `name`, kept for `seconds`. */
export function pageCookie(name: string, seconds: number) {
  const isSecure = (origin: string) => origin.startsWith('https://')
  const nameOn = (origin: string) =>
    (isSecure(origin) ? '__Host-' : 'local-') + name
  const set = (origin: string, value: string, lasts = seconds) =>
    `${nameOn(origin)}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${lasts}${isSecure(origin) ? '; Secure' : ''}`
  return {
    read: (request: Request, origin: string) =>
      readCookie(request, nameOn(origin)),
    set,
    end: (origin: string) => set(origin, '', 0),
  }
}
