import { createServerFn } from '@tanstack/react-start'
import { setResponseHeaders } from '@tanstack/react-start/server'
import { ownerMiddleware } from './owner'
import { sessionLinkHeaders, sessionLinkSearch } from './session-link-address'
import { nominateSearch } from './nominate-address'
import { voteSearch } from './session-votes-address'

// The server functions of the Link da Sessão's public pages: the link
// itself (#180), the Perguntas par a par (#181), the group swipe's deck
// (#182) and Quem já viu? (#543). Each answers with the link's headers.
// The link and the deck also know the logged-in Dono, if any: only she
// opens them as the opener (her Cartaz's Votar, #376).

const linkSearch = (value: unknown) =>
  sessionLinkSearch((value ?? {}) as Record<string, unknown>)

/** The link, revalidated (`resolveSessionLink`), or null; without it,
 * whether the link was issued for a Session that closed since. With
 * `seen`, the chosen Presente's Quem já viu? too (#543), from the same
 * link, so her films page resolves it once (#1041). */
export const readSessionLink = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => ({
    ...linkSearch(value),
    seen: (value as { seen?: unknown } | null)?.seen === true,
  }))
  .handler(async ({ data: { seen, ...data }, context }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appSessionLink, appClosedSessionLink } =
      await import('#/platform/billboard')
    const link = await appSessionLink(data, context.owner?.person ?? null)
    const { appSeenCheckOfLink } = await import('#/platform/seen-check')
    return {
      link,
      closed: link === null ? await appClosedSessionLink(data) : null,
      seenCheck: seen && link ? await appSeenCheckOfLink(link) : null,
    }
  })

/** The next pair for the chosen Presente (`pairwisePage`), or null. */
export const readPairwise = createServerFn({ method: 'GET' })
  .validator(linkSearch)
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appPairwisePage } = await import('#/platform/billboard')
    return appPairwisePage(data)
  })

/** The deck's search: the link's, and the films her sim missed. */
const deckSearch = (value: unknown) => ({
  ...linkSearch(value),
  fora: voteSearch((value ?? {}) as Record<string, unknown>).fora,
})

/** The group swipe's deck for the chosen Presente (`voteDeck`), or null. */
export const readVoteDeck = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(deckSearch)
  .handler(async ({ data, context }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appVoteDeck } = await import('#/platform/billboard')
    return appVoteDeck(data, context.owner?.person ?? null)
  })

/** The Indicação's film search for the chosen Presente (#506), or null. */
export const readNominateSearch = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) =>
    nominateSearch((value ?? {}) as Record<string, unknown>),
  )
  .handler(async ({ data, context }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appNominateAnswer } = await import('#/platform/nominate')
    return appNominateAnswer(data, context.owner?.person ?? null)
  })
