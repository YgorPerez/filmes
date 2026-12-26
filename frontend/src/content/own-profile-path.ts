// `/voltar` (#3678): a page of who signed in, asked for while someone else's
// profile may be open. In her own it only goes on; in another, she goes back to
// hers first. This browser's Avisos open by it
// (`platform/service-worker-push.js`), and a "Esqueci o PIN" that did not work
// comes back to it.

/** Why Google did not open her profile after "Esqueci o PIN". */
const REFUSALS = ['conta', 'google', 'expirou'] as const
export type OwnProfileRefusal = (typeof REFUSALS)[number]
export const isOwnProfileRefusal = (
  value: unknown,
): value is OwnProfileRefusal =>
  (REFUSALS as readonly unknown[]).includes(value)

export const ownProfilePath = (to: string, refusal?: OwnProfileRefusal) =>
  `/voltar?${new URLSearchParams({ ir: to, ...(refusal && { recusa: refusal }) })}`

/** The page `?ir=` names: one of this site that a browser opens by itself, or
 * Início. */
export function ownDestination(value: unknown): string {
  if (typeof value !== 'string' || !/^\/(?![/\\])/.test(value)) return '/'
  const { origin, pathname, search, hash } = new URL(value, 'http://site')
  // `/.//` leads to another site as it does typed.
  return origin === 'http://site' &&
    !/^\/(?:\/|(?:voltar|auth|oauth|api)(?:\/|$))/.test(pathname)
    ? pathname + search + hash
    : '/'
}
