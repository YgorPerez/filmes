import type { RemoteTitle } from '@filmes/finder/remote-control'
import { createServerFn } from '@tanstack/react-start'
import { getRequest } from '@tanstack/react-start/server'
import { pathSlug, profileMiddleware } from './owner'

export type SeasonSelection = {
  person: string
  session: string
  explore?: string
}

export const readSeason = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(
    (input: {
      show: string
      season: number
      reveal?: string
      household?: SeasonSelection
    }) => {
      if (
        typeof input?.show !== 'string' ||
        !/^tt[0-9]+$/u.test(input.show) ||
        !Number.isSafeInteger(input.season)
      )
        throw new Error('Invalid season')
      const { show, season, household } = input
      const reveal = typeof input.reveal === 'string' ? input.reveal : undefined
      if (!household) return { show, season, reveal }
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
        reveal,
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

/** What the TV's remote shows of the title that plays (#3764), as the
 * profile in use sees its page; none out of the Catálogo. */
export const readRemoteTitle = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }): Promise<RemoteTitle | undefined> => {
    const { appFilmPage } = await import('#/platform/film-page')
    const page = await appFilmPage(data, context.owner)
    if (page === null || page === 'unknown') return
    return {
      title: page.title,
      picture: page.details?.backdrop,
      episodes: [...(page.seasons ?? []), ...(page.placeholders ?? [])].flatMap(
        ({ episodes }) =>
          episodes.map(({ episode, title }) => ({ episode, title })),
      ),
    }
  })
