import { createServerFn } from '@tanstack/react-start'
import { toWatchFields } from '@filmes/finder/to-watch'
import { profileMiddleware, requireOwner } from './owner'

/** A page of Para ver (#3682) of the profile in use, or null when the engine cannot run or the cursor is of another
 * order. Shared by the page and the server, so nothing here imports the engine outside the handler. */
export const readToWatch = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => {
    const fields = (value ?? {}) as Record<string, unknown>
    const { cursor } = fields
    return {
      ...toWatchFields(fields),
      ...(typeof cursor === 'string' && { cursor }),
    }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appToWatch } = await import('#/platform/sessions')
    return appToWatch(context.owner.person, data)
  })

export const readTracking = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((data: { show: string; person: string }) => data)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    if (
      context.owner.person !== data.person ||
      typeof data.show !== 'string' ||
      !/^tt\d+$/.test(data.show)
    )
      return []
    const [{ trackingChoices }, { appEngine }] = await Promise.all([
      import('#/platform/episode-marks'),
      import('#/platform/engine'),
    ])
    return trackingChoices(appEngine(), context.owner.person, data.show)
  })

export const saveTracking = createServerFn({ method: 'POST' })
  .middleware([profileMiddleware])
  .validator(
    (data: {
      show: string
      person: string
      episode: string
      through: boolean
      requestId: string
    }) => data,
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const [{ trackEpisode }, { appEngine }] = await Promise.all([
      import('#/platform/episode-marks'),
      import('#/platform/engine'),
    ])
    return trackEpisode(appEngine(), context.owner, data)
  })
