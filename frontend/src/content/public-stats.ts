import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug } from './owner'
import { searchYear } from './stats'

// The Estatísticas and the Retrospectiva on a Perfil (#627): open to
// anyone, as the logged-in Pessoa (or nobody) sees them.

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
    const { appPublicStatsPage } = await import('#/platform/public-stats')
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
    const { appPublicYearInReviewPage } =
      await import('#/platform/public-stats')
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
