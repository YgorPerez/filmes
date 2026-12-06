import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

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
