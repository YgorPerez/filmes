import { KIND_PARAM, type StatsKind } from './paths'

// A page of Estatísticas: what it reads from its query. The route's `validateSearch` reads this, so it loads on every page
// (AGENTS.md, "Peso do JavaScript"): keep forms, their parsers and server functions out of here.

/** The slugs of `?p=a,b`, each once, in order; none for anything else. */
export function groupSlugs(value: unknown): string[] {
  if (typeof value !== 'string') return []
  return [
    ...new Set(
      value
        .split(',')
        .map((slug) => slug.trim())
        .filter(Boolean),
    ),
  ]
}

/** The year tab in the address (`?ano=2025`, #621): four digits, or all
 * time. */
export function searchYear(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : value
  return typeof text === 'string' && /^\d{4}$/.test(text) ? Number(text) : null
}

/** The kind in the address (`?tipo=series`, #629): the films unless it
 * names another. */
export function searchKind(value: unknown): StatsKind {
  return value === KIND_PARAM.shows
    ? 'shows'
    : value === KIND_PARAM.all
      ? 'all'
      : 'films'
}

/** The search of a page with the switch: the kind's word, left out for
 * the films. */
export const kindSearch = (value: unknown) => {
  const word = KIND_PARAM[searchKind(value)]
  return word === null ? undefined : word
}
