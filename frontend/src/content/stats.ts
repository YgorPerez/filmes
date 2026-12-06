import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

/** The year tab in the address (`?ano=2025`, #621): four digits, or all
 * time. */
export function searchYear(value: unknown): number | null {
  const text = typeof value === 'number' ? String(value) : value
  return typeof text === 'string' && /^\d{4}$/.test(text) ? Number(text) : null
}

function statsAddress(value: unknown): { person: string; year: number | null } {
  const { person, year } = (value ?? {}) as Record<string, unknown>
  return { person: pathSlug(person), year: searchYear(year) }
}

/** What `/pessoas/<slug>/estatisticas` shows (#620): her name and her
 * Estatísticas of all time or of a year (#621), `'unknown'` for no one,
 * null when the engine cannot run. */
export const readStatsPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(statsAddress)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appStatsPage } = await import('#/platform/stats')
    return appStatsPage(data.person, data.year)
  })
