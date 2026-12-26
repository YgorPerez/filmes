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
    const { appToWatch } = await import('#/platform/app-to-watch')
    return appToWatch(context.owner.person, data)
  })
