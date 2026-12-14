import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner, pathSlug } from './owner'
import { KIND_PARAM, type StatsKind } from './paths'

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

export function slugList(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string'))
    throw new Error('slugs required')
  return value
}

/** What `/estatisticas/grupo?p=<slugs>` shows (#623): the group's names,
 * stats and posters as the Dono logged in sees them, `'unknown'` for a
 * name of no one, null when the engine cannot run. */
export const readGroupStatsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(slugList)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appGroupStatsPage } = await import('#/platform/stats')
    return appGroupStatsPage(data, context.owner.person)
  })

/** Who a Retrospectiva of many is about: a Casa's slug, or the slugs of
 * a group. */
type Who = { household: string } | { people: string[] }

export function groupReviewAddress(value: unknown): { who: Who; year: number } {
  const { household, people, year } = (value ?? {}) as Record<string, unknown>
  if (typeof year !== 'number' || !Number.isInteger(year))
    throw new Error('year required')
  if (typeof household === 'string' && household !== '')
    return { who: { household }, year }
  if (Array.isArray(people) && people.every((p) => typeof p === 'string'))
    return { who: { people }, year }
  throw new Error('household or people required')
}

/** What `/casas/<slug>/retrospectiva/<ano>` and
 * `/estatisticas/retrospectiva/<ano>?p=<slugs>` show (#625): the names,
 * the Retrospectiva and its posters as the Dono logged in sees them,
 * `'unknown'` for the 404, null when the engine cannot run. */
export const readGroupYearInReviewPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(groupReviewAddress)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appGroupYearInReviewPage } = await import('#/platform/stats')
    return appGroupYearInReviewPage(data.who, data.year, context.owner.person)
  })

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
    const { appYearInReviewPage } = await import('#/platform/stats')
    return appYearInReviewPage(data.person, data.year)
  })

// The Estatísticas and the Retrospectiva on a Perfil (#627): open to anyone, as the logged-in Pessoa (or nobody) sees
// them.

export function publicStatsAddress(value: unknown): {
  handle: string
  year: number | null
} {
  const { handle, year } = (value ?? {}) as Record<string, unknown>
  return { handle: pathSlug(handle), year: searchYear(year) }
}

/** What `/u/<handle>/estatisticas` shows: `'unknown'` where she has no
 * Perfil for the viewer, null when the engine cannot run. */
export const readPublicStatsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(publicStatsAddress)
  .handler(async ({ context, data }) => {
    const { appPublicStatsPage } = await import('#/platform/stats')
    return appPublicStatsPage(
      data.handle,
      context.owner?.person ?? null,
      data.year,
    )
  })

export function publicReviewAddress(value: unknown): {
  handle: string
  year: number
} {
  const { handle, year } = (value ?? {}) as Record<string, unknown>
  if (typeof year !== 'number' || !Number.isInteger(year))
    throw new Error('year required')
  return { handle: pathSlug(handle), year }
}

/** What `/u/<handle>/retrospectiva/<ano>` shows: `'unknown'` where she has
 * no Perfil for the viewer or the year is not offered, null when the
 * engine cannot run. */
export const readPublicYearInReviewPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(publicReviewAddress)
  .handler(async ({ context, data }) => {
    const { appPublicYearInReviewPage } = await import('#/platform/stats')
    return appPublicYearInReviewPage(
      data.handle,
      context.owner?.person ?? null,
      data.year,
    )
  })

/** The site's address (`https://...`), for the `og:image` of her
 * Retrospectiva (#628), which a link preview needs whole; null without
 * `APP_ORIGIN`. */
export const readSiteOrigin = createServerFn({ method: 'GET' }).handler(
  async () => {
    const { serverEnv } = await import('#/platform/server-env')
    return serverEnv().APP_ORIGIN ?? null
  },
)
