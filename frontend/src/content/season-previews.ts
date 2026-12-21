import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { ownerMiddleware } from './owner'

export type SeasonSelection = {
  person: string
  session: string
  explore?: string
}

export const readSeason = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(
    (input: { show: string; season: number; casa?: SeasonSelection }) => {
      if (
        typeof input?.show !== 'string' ||
        !/^tt[0-9]+$/u.test(input.show) ||
        !Number.isSafeInteger(input.season)
      )
        throw new Error('Invalid season')
      const { show, season, casa } = input
      if (!casa) return { show, season }
      if (typeof casa.person !== 'string' || typeof casa.session !== 'string')
        throw new Error('Invalid selection')
      const explore =
        typeof casa.explore === 'string'
          ? casa.explore.slice(0, 8000)
          : undefined
      return {
        show,
        season,
        casa: { person: casa.person, session: casa.session, explore },
      }
    },
  )
  .handler(async ({ data, context }) => {
    const { appSeasonPreviews } = await import('#/platform/film-page')
    return appSeasonPreviews(getRequest(), context.owner, data)
  })
