import {
  seatBatchSize,
  seatRequestTimeout,
  type SeatRequest,
} from './seat-checks'
import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

export const readCinemaSchedules = createServerFn({ method: 'GET' })
  .middleware([ownerMiddleware])
  // Film tabs opened before the split into prompt and full reads send a boolean.
  .validator((asked: boolean | { all: boolean; prompt: boolean }) =>
    typeof asked === 'boolean'
      ? { all: asked, prompt: false }
      : { all: asked?.all === true, prompt: asked?.prompt === true },
  )
  .handler(async ({ context, data }) => {
    requireOwner(context.owner)
    const { cinemaSchedules } = await import('#/platform/cinema-schedules')
    const schedules = await cinemaSchedules({ prompt: data.prompt })
    if (!data.all) return { schedules, titles: undefined }
    const { cinemaTitles } = await import('#/platform/cinema-matches')
    const groups = await cinemaTitles(schedules, 'all')
    return { schedules, titles: Object.fromEntries(groups) }
  })

const refreshSeats = createServerFn({ method: 'POST' })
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

export const requestCinemaSeats = (data: SeatRequest, cancel?: AbortSignal) => {
  const timeout = AbortSignal.timeout(seatRequestTimeout)
  return refreshSeats({
    data,
    signal: cancel ? AbortSignal.any([timeout, cancel]) : timeout,
  })
}
