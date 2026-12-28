import { seatBatchSize } from './seat-checks'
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
  .validator((ids: string[]) =>
    Array.isArray(ids) &&
    ids.length <= seatBatchSize &&
    ids.every((id) => typeof id === 'string')
      ? ids
      : [],
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { freshSeatMaps } = await import('#/platform/cinema-schedules')
    return freshSeatMaps(data)
  })
