import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

/** The same-phone swipe's deck of Session `data` (#1482), for the logged-in
 * Dono's phone: null when she is not among its Presentes, it is closed or
 * tonight's film is already confirmed. */
export const readPhoneDeck = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appPhoneDeck } = await import('#/platform/phone-swipe')
    return appPhoneDeck(data, context.owner.person)
  })

/** Where the phone posts a turn's Votos (#1482). */
export const phoneVotesPath = (session: string) =>
  `/sessoes/${encodeURIComponent(session)}/escolher`
