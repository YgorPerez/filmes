import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

export type Cinema = {
  id: 'mooca' | 'guarulhos'
  name: string
  url: string
}

// Only complete maps. Rows run from the screen back, columns have a
// common pitch and origin, nulls preserve every aisle and gap.
export type SeatMap = {
  checkedAt: string
  screenCenter: number
  screenWidth: number
  rows: ({
    label: string
    status: 'available' | 'restricted' | 'occupied'
    dBox: boolean | null
  } | null)[][]
}

export type Showtime = {
  id: string
  cinema: Cinema
  title: string
  originalTitle: string | null
  day: string
  time: string
  room: string
  // Absent if maps are unsupported, null if a recheck failed.
  seatMap?: SeatMap | null
  features: string[]
  price: number | null
  fee?: number | null
  checkout: string | null
  preSale: boolean | null
}

export type CinemaSchedule = {
  cinema: Cinema
  days: string[]
  failedDays: string[]
  unavailable: boolean
  showtimes: Showtime[]
}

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
