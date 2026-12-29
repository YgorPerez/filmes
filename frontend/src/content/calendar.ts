import { createServerFn } from '@tanstack/react-start'
import { profileMiddleware } from './owner'
import { releasesSearch, type ReleasesSearch } from './paths'

/** The browser supplies only its time zone and public filters. The profile
 * comes from the session, including a borrowed child's age limit. */
export const readCalendar = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: { search: ReleasesSearch; timeZone: string }) => {
    const search = releasesSearch(value?.search ?? {})
    if (
      !search.vista ||
      typeof value.timeZone !== 'string' ||
      value.timeZone.length > 100
    )
      throw new Error('Invalid calendar request')
    return { search, timeZone: value.timeZone }
  })
  .handler(async ({ data, context }) => {
    const [{ appEngine, logEngineError }, { releaseCalendar }] =
      await Promise.all([
        import('#/platform/engine'),
        import('#/platform/open-releases'),
      ])
    const viewer = context.owner?.person
    const result = await appEngine().run(
      releaseCalendar(data.search, data.timeZone, viewer),
      viewer ? { owner: viewer } : {},
    )
    if (result.exitCode !== 0) {
      logEngineError(result)
      return null
    }
    return result.output
  })

// Only the acting profile's calendar can change after a sheet action.
export const calendarKey = (person?: string) =>
  ['episode-calendar', person] as const
