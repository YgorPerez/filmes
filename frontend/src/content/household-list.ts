import { createServerFn } from '@tanstack/react-start'
import { within } from './form-fields'
import { LIST_NOTICES } from './household-list-form'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

// What the Lista da Casa (#502) reads, as the logged-in Dono: the section
// of a Casa's page and the lists a Cartaz card toggles.

/** `/casas/<slug>`: the list (`householdListSection`). */
export const readHouseholdListSection = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => pathSlug(value))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdListSection } =
      await import('#/platform/household-list')
    return appHouseholdListSection(data, context.owner)
  })

/** A Cartaz: the lists its cards toggle (`cartazWanted`), the Session's
 * Casa's when it has one. */
export const readCartazWanted = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) =>
    typeof value === 'string' ? pathSlug(value) : null,
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appCartazWanted } = await import('#/platform/household-list')
    return appCartazWanted(context.owner, data)
  })

/** What the Casa's page keeps of its query for the list: the notice
 * (`?lista=`). */
export const householdListSearch = (search: Record<string, unknown>) => ({
  lista: within(LIST_NOTICES)(search.lista) ? search.lista : undefined,
})
