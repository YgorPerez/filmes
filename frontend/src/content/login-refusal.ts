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
