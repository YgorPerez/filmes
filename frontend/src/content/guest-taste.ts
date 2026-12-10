import { createServerFn } from '@tanstack/react-start'
import { setResponseHeaders } from '@tanstack/react-start/server'
import { csvPreviewRequest } from './csv-map'
import { isSagaId } from './sagas'
import { sessionLinkHeaders, sessionLinkSearch } from './session-link-address'

// The server functions of the guest's "Traga o seu gosto" on the Link da
// Sessão (#1490): the mapped CSV's preview and the Sagas. Each checks the
// link and that it chose a guest of the Session, and answers with the
// link's headers.

const linkOf = (value: unknown) =>
  sessionLinkSearch(
    ((value ?? {}) as { link?: Record<string, unknown> }).link ?? {},
  )

/** A mapped CSV's preview for the guest (#645): nothing written. A POST,
 * for the file's text. */
export const previewGuestCsv = createServerFn({ method: 'POST' })
  .validator((value: unknown) => ({
    ...csvPreviewRequest(value),
    link: linkOf(value),
  }))
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appGuestCsvPreview } = await import('#/platform/guest-link')
    return appGuestCsvPreview(data)
  })

/** The best-known Sagas, or those whose name has `query`. */
export const readGuestSagas = createServerFn({ method: 'GET' })
  .validator((value: unknown) => {
    const query = ((value ?? {}) as { query?: unknown }).query
    return {
      link: linkOf(value),
      query: typeof query === 'string' && query.trim() !== '' ? query : null,
    }
  })
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appLinkSagaCards } = await import('#/platform/link-sagas')
    return appLinkSagaCards(data.link, data.query)
  })

/** One Saga's films, with what the guest has seen. */
export const readGuestSagaFilms = createServerFn({ method: 'GET' })
  .validator((value: unknown) => {
    const saga = ((value ?? {}) as { saga?: unknown }).saga
    if (!isSagaId(saga)) throw new Error('saga required')
    return { link: linkOf(value), saga }
  })
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appLinkSagaFilms } = await import('#/platform/link-sagas')
    return appLinkSagaFilms(data.link, data.saga)
  })
