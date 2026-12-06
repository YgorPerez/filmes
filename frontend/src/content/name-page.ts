import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

/** What `/nome/<id>` shows (`namePage`), with the logged-in Dono's marks.
 * A request with no Dono is refused: the page gate does not protect a
 * server function. */
export const readNamePage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appNamePage } = await import('#/platform/name-page')
    return appNamePage(data, context.owner)
  })
