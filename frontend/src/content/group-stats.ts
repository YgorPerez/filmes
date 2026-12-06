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
