import type { TestedTvKind } from '@filmes/engine/tv-kinds'
import { searchYear } from './stats-search'
import { createServerFn } from '@tanstack/react-start'
import {
  ownerMiddleware,
  profileMiddleware,
  pathSlug,
  requireOwner,
} from './owner'
import {
  getRequest,
  setResponseHeader,
  setResponseHeaders,
} from '@tanstack/react-start/server'
import { claimSearch, isClaimKey, sessionLinkHeaders } from './paths'
import { reactionTarget } from './person-action'

// What the Lista da Casa (#502) reads, as the logged-in Dono: the section of a Casa's page and the lists a Cartaz
// card toggles.

/** Which members of the Casa saw the films the Queremos ver search found
 * (#1104): film → the line beside it. */
export const readHouseholdSeen = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => {
    const input = (value ?? {}) as Record<string, unknown>
    const ids = input.ids
    if (
      !Array.isArray(ids) ||
      ids.length > 50 ||
      !ids.every((id) => typeof id === 'string' && /^tt\d+$/.test(id))
    )
      throw new Error('film ids required')
    return { household: pathSlug(input.household), ids: ids as string[] }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdSeenLines } = await import('#/platform/lists')
    return appHouseholdSeenLines(data.household, data.ids, context.owner)
  })

// The Progresso da Casa (#526) on a Casa's page: what the page reads of the Casa's shows, as the logged-in Dono. Its
// forms are the ones of a Pessoa's Continuar assistindo (`show-progress.ts`), sent to the Casa's address
// (`householdShowsPath`), and the page hears back with the same query.

/** `/casas/<slug>`: the Casa's shows (`householdShowsOf`); null when the
 * engine cannot say. */
export const readHouseholdShows = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdShows } = await import('#/platform/lists')
    return appHouseholdShows(data, context.owner)
  })

// What the Estatísticas of a Casa's page read (#626), as the logged-in Dono: a request with no Dono is refused, as
// the other Casa reads.

/** The Casa's group stats; null when the engine cannot read them here or
 * the Casa is not hers (the page is the 404 then anyway). */
export const readHouseholdStats = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((value: unknown) => {
    const { household, year } = (value ?? {}) as Record<string, unknown>
    return { household: pathSlug(household), year: searchYear(year) }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdStats } = await import('#/platform/stats')
    return appHouseholdStats(data.household, context.owner.person, data.year)
  })

// The server functions of the Link de reivindicação (#521): the public page the link opens, with the link's headers
// (no cache, no referrer), and the keeper's page under the Pessoa's.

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
    const { appClaimKeeperPage } = await import('#/platform/push')
    return appClaimKeeperPage(data.person, data.chave)
  })

// What the Padrões of a Casa's page read (#489): the Climas to choose from. A request with no Dono is refused, as the
// other Casa reads.

/** The Climas, and the ones "Nada de" can turn away; null when the engine
 * cannot run here. */
export const readDefaultsChoices = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appDefaultsChoices } = await import('#/platform/households')
    return appDefaultsChoices()
  })

// What the Casa pages read (#487), as the logged-in Dono: the engine shows her only the Casas she is in. A request
// with no Dono is refused: the page gate does not protect a server function.

/** `/casas`: her Casas (`householdsList`). */
export const readHouseholdsList = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appHouseholdsList } = await import('#/platform/households')
    return appHouseholdsList(context.owner)
  })

/** The Casas `/tv` puts a TV in (`appTvHouseholds`), for whoever is in one. */
export const readTvHouseholds = createServerFn({ method: 'GET' }).handler(
  async () => {
    setResponseHeader('Cache-Control', 'private, no-store')
    const { appTvHouseholds } = await import('#/platform/households')
    return appTvHouseholds(getRequest())
  },
)

/** The Casas she may ask the Chave do Finder for (`keyRequestPlaces`). */
export const readKeyRequestPlaces = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appKeyRequestPlaces } = await import('#/platform/households')
    return appKeyRequestPlaces(context.owner)
  })

/** `/casas/nova`: the Pessoas she can put in it (`newHouseholdPage`). By her
 * own sign-in: a Casa outlasts a profile someone else opened. */
export const readNewHousehold = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appNewHouseholdPage } = await import('#/platform/households')
    return appNewHouseholdPage(context.owner)
  })

/** `/casas/<slug>`: the Casa (`householdPage`). */
export const readHouseholdPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdPage } = await import('#/platform/households')
    return appHouseholdPage(data, context.owner)
  })

/** The live status of the services the Casa configured (#2132), which the
 * page asks for after it opens, so a slow service never holds it. */
export const readHouseholdServiceStatus = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdServiceStatus } = await import('#/platform/households')
    return appHouseholdServiceStatus(data, context.owner)
  })

// The read of Curtidas and Comentários públicos a page's loader makes for its item (#602): an entry of the Diário on
// its page, a Lista (#596) on hers, then `<Reactions>` (`ui/reactions.tsx`) with what it gives.

/** The Curtidas and the comments of an item, as the logged-in Pessoa (or
 * nobody) sees them; null when it is not there for her, or the engine
 * cannot run. A list page's loader: `readReactions({ data: { target } })`. */
export const readReactions = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((data: unknown) => {
    const { target } = (data ?? {}) as { target?: unknown }
    return { target: reactionTarget(target) }
  })
  .handler(async ({ context, data }) => {
    if (data.target === null) return null
    const { appReactions } = await import('#/platform/lists')
    return appReactions(data.target, context.owner?.person ?? null)
  })

const readTvKinds = createServerFn({ method: 'GET' }).handler(async () => {
  const { appProvenTvKinds } = await import('#/platform/households')
  return appProvenTvKinds()
})

/** The kinds of TV a title was watched whole on (#4028). With no answer it is
 * none: the guide opens all the same, with "em teste" on each. */
export const readProvenTvKinds = (): Promise<TestedTvKind[]> =>
  readTvKinds().catch((error: unknown) => {
    console.warn('proven TV kinds: not read', (error as Error).name)
    return []
  })
