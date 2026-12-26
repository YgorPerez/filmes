import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { profileMiddleware } from './owner'

export type SeasonSelection = {
  person: string
  session: string
  explore?: string
}

export const readSeason = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(
    (input: { show: string; season: number; household?: SeasonSelection }) => {
      if (
        typeof input?.show !== 'string' ||
        !/^tt[0-9]+$/u.test(input.show) ||
        !Number.isSafeInteger(input.season)
      )
        throw new Error('Invalid season')
      const { show, season, household } = input
      if (!household) return { show, season }
      if (
        typeof household.person !== 'string' ||
        typeof household.session !== 'string'
      )
        throw new Error('Invalid selection')
      const explore =
        typeof household.explore === 'string'
          ? household.explore.slice(0, 8000)
          : undefined
      return {
        show,
        season,
        household: {
          person: household.person,
          session: household.session,
          explore,
        },
      }
    },
  )
  .handler(async ({ data, context }) => {
    const { appSeasonPreviews } = await import('#/platform/film-page')
    return appSeasonPreviews(getRequest(), context.owner, data)
  })
