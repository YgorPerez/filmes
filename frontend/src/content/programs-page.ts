// Meu gosto's "Programas" (#635, #1154): the Programas she sees, read on
// the server.
// Apart from `programs.ts`, which the pages import too.

import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

/** Her Programas (`appMyPrograms`); null when the engine cannot run
 * here. */
export const readMyPrograms = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { appMyPrograms } = await import('#/platform/programs')
    return appMyPrograms(context.owner.person)
  })
