// The tag picker's search as the Dono types (#588): a server function over
// the engine's `searchTags`.

import { createServerFn } from '@tanstack/react-start'
import type { TagAnswer } from '#/platform/catalog-search'
import { searchParam } from './catalog-search'
import { ownerMiddleware, requireOwner } from './owner'

const readTagSearch = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((value: unknown) => {
    const text = searchParam(value)
    if (text === undefined) throw new Error('query required')
    return text
  })
  .handler(async ({ context, data }): Promise<TagAnswer> => {
    requireOwner(context.owner)
    const { appTagSearch } = await import('#/platform/people')
    return appTagSearch(data)
  })

/** The tags whose name or pt-BR label has `text`. */
export const searchTagsFor = (text: string): Promise<TagAnswer> =>
  readTagSearch({ data: text })
