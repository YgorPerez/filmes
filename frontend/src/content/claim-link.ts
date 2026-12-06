import { createServerFn } from '@tanstack/react-start'
import { setResponseHeaders } from '@tanstack/react-start/server'
import { claimSearch, isClaimKey } from './claim-link-address'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'
import { sessionLinkHeaders } from './session-link-address'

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
    const { appClaimPage } = await import('#/platform/claim-link')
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
