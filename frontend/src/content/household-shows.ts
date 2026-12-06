import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

// The Progresso da Casa (#526) on a Casa's page: what the page reads of
// the Casa's shows, as the logged-in Dono. Its forms are the ones of a
// Pessoa's Continuar assistindo (`show-progress.ts`), sent to the Casa's
// address (`householdShowsPath`), and the page hears back with the same
// query.

/** `/casas/<slug>`: the Casa's shows (`householdShowsOf`); null when the
 * engine cannot say. */
export const readHouseholdShows = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdShows } = await import('#/platform/household-shows')
    return appHouseholdShows(data, context.owner)
  })
