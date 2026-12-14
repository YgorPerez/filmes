// The Stremio add-on's parts of the pages (#698), read on the server: her
// ficha on her page, and her questions on the home. Apart from
// `stremio.ts`, which the server's add-on imports too.

import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, pathSlug, requireOwner } from './owner'

/** Her Stremio ficha (`appStremioPanel`), as the logged-in Dono sees it. */
export const readStremioPanel = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .validator(pathSlug)
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { appStremioPanel } = await import('#/platform/stremio')
    return appStremioPanel(data, context.owner.person)
  })
