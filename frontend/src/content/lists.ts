import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

// The Listas' pages read through these (#596, map #459); the import of the
// engine's side is inside each handler, so the browser bundle never sees it.

/** Her Listas, for `/listas`. */
export const readMyLists = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appMyLists } = await import('#/platform/lists')
    return appMyLists(context.owner)
  })

/** Her Lista in the editor: `'unknown'` for one that is not hers. */
export const readListEditor = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => ({
    id: pathSlug((data as { id?: unknown } | null)?.id),
  }))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appListEditor } = await import('#/platform/lists')
    return appListEditor(context.owner, data.id)
  })

/** The Lista at `/u/<handle>/lista/<id>`, as the logged-in Pessoa (or
 * nobody) sees it. */
export const readPublicList = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator((data: unknown) => {
    const { handle, id } = (data ?? {}) as { handle?: unknown; id?: unknown }
    return { handle: pathSlug(handle), id: pathSlug(id) }
  })
  .handler(async ({ context, data }) => {
    const { appPublicList } = await import('#/platform/lists')
    return appPublicList(data.handle, data.id, context.owner?.person ?? null)
  })
