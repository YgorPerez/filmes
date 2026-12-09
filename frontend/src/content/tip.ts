import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'
import { tipSearch } from './tip-address'

/** What `/dica` shows (`appTipPage`), for the logged-in Dono. A request
 * with no Dono is refused: the page gate does not protect a server
 * function. */
export const readTip = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) =>
    tipSearch(
      typeof value === 'object' && value !== null
        ? (value as Record<string, unknown>)
        : {},
    ),
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appTipPage } = await import('#/platform/tip')
    return appTipPage(context.owner.person, data)
  })
