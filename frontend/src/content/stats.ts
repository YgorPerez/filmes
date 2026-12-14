import { createServerFn } from '@tanstack/react-start'
import { KIND_PARAM, type StatsKind } from './paths'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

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

export function statsAddress(value: unknown): {
  person: string
  year: number | null
  kind: StatsKind
} {
  const { person, year, kind } = (value ?? {}) as Record<string, unknown>
  return {
    person: pathSlug(person),
    year: searchYear(year),
    kind: kind === 'shows' || kind === 'all' ? kind : 'films',
  }
}

/** What `/pessoas/<slug>/estatisticas` shows (#620): her name and her
 * Estatísticas of all time or of a year (#621), of the kind the tab
 * counts (#1085), `'unknown'` for no one, null when the engine cannot
 * run. */
export const readStatsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(statsAddress)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appStatsPage } = await import('#/platform/stats')
    return appStatsPage(data.person, data.year, data.kind)
  })

/** The two slugs of `/pessoas/<a>/comparar/<b>`. */
export function pairOfSlugs(value: unknown): { a: string; b: string } {
  const { a, b } = (value ?? {}) as { a?: unknown; b?: unknown }
  return { a: pathSlug(a), b: pathSlug(b) }
}

/** What `/pessoas/<a>/comparar/<b>` shows (#622): the two side by side,
 * `'unknown'` for no one or one Pessoa twice, null when the engine cannot
 * run. */
export const readComparePage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pairOfSlugs)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appComparePage } = await import('#/platform/stats')
    return appComparePage(data.a, data.b)
  })

/** A year in the address: four digits, or nothing. */
export function pathYear(value: string): number | null {
  return /^\d{4}$/.test(value) ? Number(value) : null
}

export function reviewAddress(value: unknown): {
  person: string
  year: number
} {
  const { person, year } = (value ?? {}) as Record<string, unknown>
  if (typeof year !== 'number' || !Number.isInteger(year))
    throw new Error('year required')
  return { person: pathSlug(person), year }
}

/** What `/pessoas/<slug>/retrospectiva/<ano>` shows (#624): her name, her
 * Retrospectiva and its posters, `'unknown'` for no one or a year not
 * offered, null when the engine cannot run. */
export const readYearInReviewPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(reviewAddress)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appYearInReviewPage } = await import('#/platform/year-in-review')
    return appYearInReviewPage(data.person, data.year)
  })
