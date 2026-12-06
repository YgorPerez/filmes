// The edit page's server function (#372): apart from `session-edit.ts`,
// which the server's `platform/session-edit.ts` imports too.

import { createServerFn } from '@tanstack/react-start'
import { sessionPageInput } from './sessions'
import { ownerMiddleware, requireOwner } from './owner'

/** What `/sessoes/<id>/pedido` shows (`sessionEditPage`); with `?nota=`,
 * filled with the new Session's choices "Continuar nela" kept (#548). */
export const readSessionEdit = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(sessionPageInput)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const [{ appSessionEditPage }, { appNewSessionDraft }] = await Promise.all([
      import('#/platform/session-edit'),
      import('#/platform/sessions'),
    ])
    const draft = data.note ? appNewSessionDraft(data.note) : null
    return appSessionEditPage(data.session, context.owner.person, draft?.fields)
  })
