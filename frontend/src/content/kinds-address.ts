import type { KindFields } from '@filmes/finder/kind-choices'

// The kinds a list's address keeps (#3189), as Explorar's: `tipo` and
// `sem-tipo`. Client-safe.

/** The kinds a page's address has on, and the way to others in place. */
export type KindCut = {
  kinds: KindFields
  onKinds: (next: KindFields) => void
}

/** `path` with `kinds` on, beside what its query has. */
export const kindsHref = (path: string, kinds: KindFields) => {
  const query = new URLSearchParams(kinds).toString()
  return query === ''
    ? path
    : `${path}${path.includes('?') ? '&' : '?'}${query}`
}

/** The search of a route with `kinds` in place of the ones it had. */
export const kindSearch =
  (kinds: KindFields) =>
  <S extends object>(now: S) => ({
    ...now,
    tipo: undefined,
    'sem-tipo': undefined,
    ...kinds,
  })
