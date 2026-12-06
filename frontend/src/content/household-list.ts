import { createServerFn } from '@tanstack/react-start'
import { searchParam } from './catalog-search'
import { within } from './form-fields'
import { LIST_NOTICES } from './household-list-form'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

// What the Lista da Casa (#502) reads, as the logged-in Dono: the section
// of a Casa's page and the lists a Cartaz card toggles.

/** `/casas/<slug>`: the list and the Catálogo search
 * (`householdListSection`). */
export const readHouseholdListSection = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const { household, query } = (value ?? {}) as Record<string, unknown>
    return { household: pathSlug(household), query: searchParam(query) }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appHouseholdListSection } =
      await import('#/platform/household-list')
    return appHouseholdListSection(data.household, context.owner, data.query)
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
 * (`?lista=`) and the Catálogo search (`buscar`). */
export const householdListSearch = (search: Record<string, unknown>) => ({
  lista: within(LIST_NOTICES)(search.lista) ? search.lista : undefined,
  buscar: searchParam(search.buscar),
})
