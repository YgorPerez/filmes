import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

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
    const { appGroupStatsPage } = await import('#/platform/group-stats')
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
    const { appGroupYearInReviewPage } =
      await import('#/platform/group-year-in-review')
    return appGroupYearInReviewPage(data.who, data.year, context.owner.person)
  })
