import { createServerFn } from '@tanstack/react-start'
import {
  getRequest,
  setResponseHeaders,
  setResponseStatus,
} from '@tanstack/react-start/server'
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
    const view = await appQuickReactionPage(data)
    // A refused or expired key is gone for good: 410, with the same page
    // (#939). Only the page's own load sets the status; a server
    // function's serialized answer has none of its own.
    if (
      view.state === 'expired' &&
      new URL(getRequest().url).pathname.startsWith('/como-foi/')
    )
      setResponseStatus(410)
    return view
  })

/** Whether Como foi's Trazer gosto opens for her (`quickReactionTaste`,
 * #1356): a guest of the Session; a refused key is gone, 410. */
export const readQuickReactionTaste = createServerFn({ method: 'GET' })
  .validator((data: { session: string; person: string; chave?: string }) => ({
    session: String(data.session),
    person: String(data.person),
    chave: typeof data.chave === 'string' ? data.chave : '',
  }))
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appQuickReactionTaste } = await import('#/platform/quick-reaction')
    const taste = await appQuickReactionTaste(data)
    if (
      taste === 'expired' &&
      new URL(getRequest().url).pathname.startsWith('/como-foi/')
    )
      setResponseStatus(410)
    return taste
  })
