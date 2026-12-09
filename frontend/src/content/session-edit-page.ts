// The edit page's server function (#372): apart from `session-edit.ts`,
// which the server's `platform/session-edit.ts` imports too.

import { createServerFn } from '@tanstack/react-start'
import { sessionPageInput } from './sessions'
import { ownerMiddleware, requireOwner } from './owner'

/** The words of `?filtro=`, each a list filter the Cartaz's acrescentar
 * read (#1221): short and few. */
export const filterWords = (value: unknown): string[] | undefined => {
  const all = (Array.isArray(value) ? value : [value]).filter(
    (word): word is string =>
      typeof word === 'string' && word.trim() !== '' && word.length <= 200,
  )
  return all.length > 0 ? all.slice(0, 10) : undefined
}

/** What `/sessoes/<id>/pedido` shows (`sessionEditPage`); with `?nota=`,
 * filled with the new Session's choices "Continuar nela" kept (#548);
 * with `?filtro=`, the current request and those list filters (#1221). */
export const readSessionEdit = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => ({
    ...sessionPageInput(value),
    filters: filterWords((value as { filters?: unknown } | null)?.filters),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const [{ appSessionEditPage }, { appNewSessionDraft }] = await Promise.all([
      import('#/platform/session-edit'),
      import('#/platform/sessions'),
    ])
    const draft = data.note ? appNewSessionDraft(data.note) : null
    return appSessionEditPage(
      data.session,
      context.owner.person,
      draft?.fields,
      data.filters,
    )
  })
