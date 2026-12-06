import { createServerFn } from '@tanstack/react-start'
import { setResponseHeaders } from '@tanstack/react-start/server'
import { sessionLinkHeaders } from './session-link-address'

// The Como foi page's server function (#581): the link, checked, with the
// Session link's headers (no cache, no referrer, no index).

/** What the Como foi page shows (`quickReactionPage`). */
export const readQuickReaction = createServerFn({ method: 'GET' })
  .validator((data: { session: string; person: string; chave?: string }) => ({
    session: String(data.session),
    person: String(data.person),
    chave: typeof data.chave === 'string' ? data.chave : '',
  }))
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appQuickReactionPage } = await import('#/platform/quick-reaction')
    return appQuickReactionPage(data)
  })
