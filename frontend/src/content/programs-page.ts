// Meu gosto's "Programas" (#635): her own Programas, read on the server.
// Apart from `programs.ts`, which the pages import too.

import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

/** Her own Programas (`appOwnPrograms`); null when the engine cannot run
 * here. */
export const readMyPrograms = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appOwnPrograms } = await import('#/platform/programs')
    return appOwnPrograms(context.owner.person)
  })
