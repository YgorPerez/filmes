import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

export const readCinemaMatches = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { cinemaMatches } = await import('#/platform/cinema-matches')
    return cinemaMatches('current')
  })

export const readFilmCinemaMatches = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { cinemaMatches } = await import('#/platform/cinema-matches')
    return cinemaMatches('all')
  })
