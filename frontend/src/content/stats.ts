import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

/** What `/pessoas/<slug>/estatisticas` shows (#620): her name and her
 * Estatísticas, `'unknown'` for no one, null when the engine cannot run. */
export const readStatsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appStatsPage } = await import('#/platform/stats')
    return appStatsPage(data)
  })

/** The two slugs of `/pessoas/<a>/comparar/<b>`. */
function pairOfSlugs(value: unknown): { a: string; b: string } {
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
