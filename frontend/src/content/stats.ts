import { STATS_KIND_PARAM, type StatsKind } from '@filmes/finder/stats-kind'
import { createServerFn } from '@tanstack/react-start'
import { profileMiddleware, requireOwner, pathSlug } from './owner'
import { searchYear } from './stats-search'
import type { StatsListId, StatsListOrder } from '@filmes/engine'

export function slugList(value: unknown): string[] {
  if (!Array.isArray(value) || !value.every((v) => typeof v === 'string'))
    throw new Error('slugs required')
  return value
}

/** What `/estatisticas/grupo?p=<slugs>` shows (#623): the group's names,
 * stats and posters as the Dono logged in sees them, `'unknown'` for a
 * name of no one, null when the engine cannot run. */
export const readGroupStatsPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => {
    const { people, year } = (value ?? {}) as Record<string, unknown>
    return { people: slugList(people), year: searchYear(year) }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appGroupStatsPage } = await import('#/platform/stats')
    return appGroupStatsPage(data.people, context.owner.person, data.year)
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
  .middleware([profileMiddleware])
  .validator(groupReviewAddress)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appGroupYearInReviewPage } = await import('#/platform/stats')
    return appGroupYearInReviewPage(data.who, data.year, context.owner.person)
  })

const kindOf = (value: unknown): StatsKind =>
  typeof value === 'string' && Object.hasOwn(STATS_KIND_PARAM, value)
    ? (value as StatsKind)
    : 'all'

/** Whether the lists come with the page: the server draws it whole; in the
 * browser it opens and asks for them. */
const isWhole = (value: unknown) =>
  ((value ?? {}) as Record<string, unknown>).whole === true

/** The longest key of the page: a kind of list, an id and a side. */
const MOST_KEY = 120

const offsetOf = (value: unknown) =>
  Number.isSafeInteger(value) ? Math.max(0, Number(value)) : 0

/** Which titles are asked for, of which value (#3193). */
export function titlesPage(value: unknown): { of: string; offset: number } {
  const { of, offset } = (value ?? {}) as Record<string, unknown>
  if (typeof of !== 'string' || of.length > MOST_KEY)
    throw new Error('value required')
  return { of, offset: offsetOf(offset) }
}

/** Which list is asked for, in which order (#3194); the engine refuses
 * one the page does not have. */
export function entriesPage(value: unknown): {
  of: StatsListId
  order: StatsListOrder
  offset: number
} {
  const { of, order, offset } = (value ?? {}) as Record<string, unknown>
  if (typeof of !== 'string' || of.length > MOST_KEY)
    throw new Error('list required')
  return {
    of: of as StatsListId,
    order: order === 'rated' ? 'rated' : 'watched',
    offset: offsetOf(offset),
  }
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
    kind: kindOf(kind),
  }
}

/** What `/pessoas/<slug>/estatisticas` shows (#620): her name and her
 * Estatísticas of all time or of a year (#621), of the kind the tab
 * counts (#1085), `'unknown'` for no one, null when the engine cannot
 * run. */
export const readStatsPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => ({
    ...statsAddress(value),
    whole: isWhole(value),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appStatsPage } = await import('#/platform/stats')
    return appStatsPage(data.person, data.year, data.kind, data.whole)
  })

/** More titles behind a value of that page (#3193); null when they cannot
 * be read. */
export const readStatsTitles = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => ({
    ...statsAddress(value),
    page: titlesPage(value),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appStatsTitles } = await import('#/platform/stats')
    const { person, year, kind, page } = data
    return appStatsTitles({ person }, year, kind, page)
  })

/** More of a list of that page (#3194); null when it cannot be read. */
export const readStatsEntries = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => ({
    ...statsAddress(value),
    page: entriesPage(value),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appStatsEntries } = await import('#/platform/stats')
    const { person, year, kind, page } = data
    return appStatsEntries({ person }, year, kind, page)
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
  .middleware([profileMiddleware])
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
  kind: StatsKind
} {
  const { person, year, kind } = (value ?? {}) as Record<string, unknown>
  if (typeof year !== 'number' || !Number.isInteger(year))
    throw new Error('year required')
  return { person: pathSlug(person), year, kind: kindOf(kind) }
}

/** What `/pessoas/<slug>/retrospectiva/<ano>` shows (#624): her name, her
 * Retrospectiva, its posters and the charts of the year for the `kind` the
 * tab counts, `'unknown'` for no one or a year not
 * offered, null when the engine cannot run. */
export const readYearInReviewPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => ({
    ...reviewAddress(value),
    whole: isWhole(value),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appYearInReviewPage } = await import('#/platform/stats')
    return appYearInReviewPage(data.person, data.year, data.kind, data.whole)
  })

// The Estatísticas and the Retrospectiva on a Perfil (#627): open to anyone, as the logged-in Pessoa (or nobody) sees
// them.

export function publicStatsAddress(value: unknown): {
  handle: string
  year: number | null
  kind: StatsKind
} {
  const { handle, year, kind } = (value ?? {}) as Record<string, unknown>
  return {
    handle: pathSlug(handle),
    year: searchYear(year),
    kind: kindOf(kind),
  }
}

/** What `/u/<handle>/estatisticas` shows: `'unknown'` where she has no
 * Perfil for the viewer, null when the engine cannot run. */
export const readPublicStatsPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => ({
    ...publicStatsAddress(value),
    whole: isWhole(value),
  }))
  .handler(async ({ context, data }) => {
    const { appPublicStatsPage } = await import('#/platform/stats')
    return appPublicStatsPage(
      data.handle,
      context.owner?.person ?? null,
      data.year,
      data.kind,
      data.whole,
    )
  })

/** More titles behind a value of that page (#3193), as who looks sees
 * them; null when they cannot be read. */
export const readPublicStatsTitles = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => ({
    ...publicStatsAddress(value),
    page: titlesPage(value),
  }))
  .handler(async ({ context, data }) => {
    const { appStatsTitles } = await import('#/platform/stats')
    const viewer = context.owner?.person ?? null
    const { handle, year, kind, page } = data
    return appStatsTitles({ handle, viewer }, year, kind, page)
  })

/** More of a list of that page (#3194), as who looks sees it. */
export const readPublicStatsEntries = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => ({
    ...publicStatsAddress(value),
    page: entriesPage(value),
  }))
  .handler(async ({ context, data }) => {
    const { appStatsEntries } = await import('#/platform/stats')
    const viewer = context.owner?.person ?? null
    const { handle, year, kind, page } = data
    return appStatsEntries({ handle, viewer }, year, kind, page)
  })

export function publicReviewAddress(value: unknown): {
  handle: string
  year: number
  kind: StatsKind
} {
  const { handle, year, kind } = (value ?? {}) as Record<string, unknown>
  if (typeof year !== 'number' || !Number.isInteger(year))
    throw new Error('year required')
  return { handle: pathSlug(handle), year, kind: kindOf(kind) }
}

/** What `/u/<handle>/retrospectiva/<ano>` shows: `'unknown'` where she has
 * no Perfil for the viewer or the year is not offered, null when the
 * engine cannot run. */
export const readPublicYearInReviewPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => ({
    ...publicReviewAddress(value),
    whole: isWhole(value),
  }))
  .handler(async ({ context, data }) => {
    const { appPublicYearInReviewSitePage } = await import('#/platform/stats')
    return appPublicYearInReviewSitePage(
      data.handle,
      context.owner?.person ?? null,
      data.year,
      data.kind,
      data.whole,
    )
  })
