// Where a login goes back to (#1175): a title's page, which anyone opens,
// sends a visitor to `/entrar?voltar=<its path>`, and the login lands her
// there again. Only a film's or a series' own page, or a name's (#1633), is
// a way back: the value travels in a link anyone can write, so it is never
// an address.
// Client-safe and tiny: `/entrar` reads it in the entry chunk.

const TITLE_PAGE = /^\/(?:(?:filme|serie)\/tt|nome\/Q)\d{1,12}$/

/** `voltar` when it is a title's page; anything else is no way back. */
export const loginBack = (value: unknown): string | undefined =>
  typeof value === 'string' && TITLE_PAGE.test(value) ? value : undefined

/** `/entrar`, coming back to `back` after the login. */
export const signInPath = (back: string) =>
  `/entrar?voltar=${encodeURIComponent(back)}`

/** Where "Entrar com Google" starts the login, with the way back. */
export const googleLoginPath = (back?: string) =>
  back ? `/auth/google?voltar=${encodeURIComponent(back)}` : '/auth/google'

/** Why `/entrar` shows a refusal: the `recusa` of its query, which the
 * server's `/auth/*` redirects write (`platform/auth.ts`). */
export const LOGIN_REFUSALS = [
  // A Pessoa already has the Google e-mail and is not this account's: only
  // a claim gives it to her (#497, #518).
  'reivindicar',
  // The attempt expired or was already used (old tab, another browser).
  'expirou',
  // Google refused, did not answer, or the email is not verified.
  'google',
  // Login is not configured on this server.
  'indisponivel',
  // Too many new accounts from her network this hour (#527).
  'muitas-contas',
] as const

export type LoginRefusal = (typeof LOGIN_REFUSALS)[number]

export const isLoginRefusal = (value: unknown): value is LoginRefusal =>
  (LOGIN_REFUSALS as readonly unknown[]).includes(value)
