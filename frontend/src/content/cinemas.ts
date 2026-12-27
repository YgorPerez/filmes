import { createServerFn } from '@tanstack/react-start'
import { ownerMiddleware, requireOwner } from './owner'

export type Cinema = {
  id: 'mooca' | 'guarulhos'
  name: string
  url: string
}

export type Showtime = {
  id: string
  cinema: Cinema
  title: string
  originalTitle: string | null
  day: string
  time: string
  room: string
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
