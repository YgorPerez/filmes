import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug } from './owner'

/** What `/nome/<id>` shows (`namePage`), with the logged-in Dono's marks;
 * with no Dono, the Catálogo's part alone (#1633): the engine reads
 * nothing of any Pessoa without a viewer. */
export const readNamePage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    const { appNamePage } = await import('#/platform/name-page')
    return appNamePage(data, context.owner)
  })
