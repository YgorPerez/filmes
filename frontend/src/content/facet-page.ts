import { facetOf } from '@filmes/finder/facet-page'
import { createServerFn } from '@tanstack/react-start'
import { profileMiddleware } from './owner'

/** The header of the page of a studio, a country or a language (#3817),
 * and with no Dono the Catálogo's part alone; its titles are the Galeria's
 * (`readGallery` with `within`). An address that names none is unknown. */
export const readFacetPage = createServerFn({ method: 'GET' })
  .middleware([profileMiddleware])
  .validator((data: unknown) => facetOf(data) ?? null)
  .handler(async ({ context, data }) => {
    if (data === null) return 'unknown' as const
    const { appFacetPage } = await import('#/platform/title-card')
    return appFacetPage(data, context.owner)
  })
