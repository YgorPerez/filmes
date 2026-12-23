import { createServerFn } from '@tanstack/react-start'
import { requestContext } from '#/platform/form-post'
import { ownerMiddleware, requireOwner } from './owner'

// Her Conta's choice about the Relatórios de falha (#2925): what the strip under the tabs and the switch in Conta
// read and save. The import of the server is inside each handler. Client-safe.

/** How it stands; null when the engine could not say. */
export const readFailureReportChoice = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appFailureReportChoice } = await import('#/platform/operations')
    return appFailureReportChoice(context.owner)
  })

/** The switch turned (`automatic`), or the strip shown or closed
 * (`notice`); fails when it was not saved. */
export const saveFailureReportChoice = createServerFn({ method: 'POST' })
  .middleware([ownerMiddleware])
  .validator((data: { automatic: boolean } | { notice: 'shown' | 'closed' }) =>
    'automatic' in data
      ? { automatic: data.automatic === true }
      : {
          notice:
            data.notice === 'closed' ? ('closed' as const) : ('shown' as const),
        },
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { serveFailureReportChoice } = await import('#/platform/operations')
    const { http } = requestContext()
    return serveFailureReportChoice(context.owner, http, data)
  })
