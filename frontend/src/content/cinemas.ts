import { seatBatchSize, type SeatRequest } from './seat-checks'
import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

export const readCinemaSchedules = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  .handler(async ({ context }) => {
    requireOwner(context.owner)
    const { cinemaSchedules } = await import('#/platform/cinema-schedules')
    return cinemaSchedules({ forPage: true })
  })

export const refreshSeats = createServerFn({ method: 'POST' })
  .middleware([ownerMiddleware])
  .validator((request: SeatRequest): SeatRequest => {
    const { ids, purchase } = request ?? {}
    return Array.isArray(ids) &&
      typeof purchase === 'boolean' &&
      (!purchase || ids.length === 1) &&
      ids.length <= seatBatchSize &&
      ids.every((id) => typeof id === 'string')
      ? purchase
        ? { ids: [ids[0]!], purchase }
        : { ids, purchase }
      : { ids: [], purchase: false }
  })
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { freshSeatMaps } = await import('#/platform/cinema-schedules')
    return freshSeatMaps(data)
  })
