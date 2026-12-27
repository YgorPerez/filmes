import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

export const readCinemaSchedules = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { cinemaSchedules } = await import('#/platform/cinema-schedules')
    return cinemaSchedules()
  })

export const refreshSeats = createServerFn({ method: 'POST' })
  .middleware([ownerMiddleware])
  .validator((id: string) => (typeof id === 'string' ? id : ''))
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { freshSeatMap } = await import('#/platform/cinema-schedules')
    return freshSeatMap(data)
  })
