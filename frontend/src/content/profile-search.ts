import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

// Finding Perfis to follow (#929, map #919): the people search of `/feed`
// (`?pessoa=`, a GET form that works without the JavaScript) and the
// Perfis of the Pessoas she shared a Sessão or a Casa with. Shared by the
// page and the server, so nothing here imports the engine outside a
// handler.

/** The longest search kept. */
const MAX_QUERY = 60

/** `?pessoa=` of `/feed`: the text, trimmed; '' for none. */
export const profileQueryText = (value: unknown): string =>
  typeof value === 'string' ? value.trim().slice(0, MAX_QUERY) : ''

/** The Perfis that match `query` and the suggestions, for the logged-in
 * Pessoa. */
export const readProfileSearch = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    query: profileQueryText((data as { query?: unknown } | null)?.query),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appProfileSearch } = await import('#/platform/profile-search')
    return appProfileSearch(context.owner.person, data.query)
  })
