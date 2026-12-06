import { createServerFn } from '@tanstack/react-start'
import { householdPath } from './household-form'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

// The Progresso da Casa (#526) on a Casa's page: where its forms post and
// what the page reads, as the logged-in Dono. The forms are the ones of a
// Pessoa's Continuar assistindo (`show-progress.ts`), sent to the Casa's
// address, and the page hears back with the same query.

/** Where the section is on the Casa's page: a marking comes back there. */
export const HOUSEHOLD_SHOWS_ANCHOR = 'continuar-assistindo'

/** Where "Vimos", the sheet and the undo of a Casa post. */
export const householdShowsPath = (slug: string) =>
  `${householdPath(slug)}/series`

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
