import { createServerFn } from '@tanstack/react-start'
import { setResponseHeaders } from '@tanstack/react-start/server'
import { claimSearch, isClaimKey } from './paths'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'
import { sessionLinkHeaders } from './session-link-address'
import { reactionTarget } from './reaction-form'

// The server functions of the Link de reivindicação (#521): the public page
// the link opens, with the link's headers (no cache, no referrer), and the
// keeper's page under the Pessoa's.

/** What `/reivindicar` shows (`claimPage`). */
export const readClaimPage = createServerFn({ method: 'GET' })
  .validator((value: unknown) =>
    claimSearch((value ?? {}) as Record<string, unknown>),
  )
  .handler(async ({ data }) => {
    setResponseHeaders(new Headers(sessionLinkHeaders))
    const { appClaimPage } = await import('#/platform/owners')
    return appClaimPage(data.chave)
  })

/** What `/pessoas/<slug>/entregar` shows (`claimKeeperPage`). */
export const readClaimKeeperPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { person, chave } = (value ?? {}) as Record<string, unknown>
    return {
      person: pathSlug(person),
      chave: isClaimKey(chave) ? chave : undefined,
    }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    // The new link's key is in the address: no cache, and no referrer to
    // another site; `same-origin`, since `no-referrer` would post the
    // page's forms with `Origin: null`, which `formPoster` refuses.
    setResponseHeaders(
      new Headers({
        'Cache-Control': 'private, no-store',
        'Referrer-Policy': 'same-origin',
      }),
    )
    const { appClaimKeeperPage } = await import('#/platform/claim-link-keeper')
    return appClaimKeeperPage(data.person, data.chave)
  })

// What the Coleção of a Casa's page reads (#656), as the logged-in Dono: a
// request with no Dono is refused, as the other Casa reads.

/** The Casa's Coleção; null when the engine cannot read it here. */
export const readHouseholdCollection = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdCollection } = await import('#/platform/households')
    return appHouseholdCollection(data, context.owner)
  })

// What the Padrões of a Casa's page read (#489): the Climas to choose from.
// A request with no Dono is refused, as the other Casa reads.

/** The Climas, and the ones "Nada de" can turn away; null when the engine
 * cannot run here. */
export const readDefaultsChoices = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appDefaultsChoices } = await import('#/platform/households')
    return appDefaultsChoices()
  })

// What the Casa pages read (#487), as the logged-in Dono: the engine shows
// her only the Casas she is in. A request with no Dono is refused: the page
// gate does not protect a server function.

/** `/casas`: her Casas (`householdsList`). */
export const readHouseholdsList = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appHouseholdsList } = await import('#/platform/households')
    return appHouseholdsList(context.owner)
  })

/** `/casas/nova`: the Pessoas she can put in it (`newHouseholdPage`). */
export const readNewHousehold = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appNewHouseholdPage } = await import('#/platform/households')
    return appNewHouseholdPage(context.owner)
  })

/** `/casas/<slug>`: the Casa (`householdPage`). */
export const readHouseholdPage = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdPage } = await import('#/platform/households')
    return appHouseholdPage(data, context.owner)
  })

// The read of Curtidas and Comentários públicos a page's loader makes for
// its item (#602): an entry of the Diário on its page, a Lista (#596) on
// hers, then `<Reactions>` (`ui/reactions.tsx`) with what it gives.

/** The Curtidas and the comments of an item, as the logged-in Pessoa (or
 * nobody) sees them; null when it is not there for her, or the engine
 * cannot run. A list page's loader: `readReactions({ data: { target } })`. */
export const readReactions = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { target } = (data ?? {}) as { target?: unknown }
    return { target: reactionTarget(target) }
  })
  .handler(async ({ context, data }) => {
    if (data.target === null) return null
    const { appReactions } = await import('#/platform/feed')
    return appReactions(data.target, context.owner?.person ?? null)
  })
