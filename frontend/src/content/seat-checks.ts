import { showtimeKey, type Showtime } from '@filmes/finder/cinema-schedules'
export const seatBatchSize = 4
// Shared by every batch, including schedule resolution and queue time.
export const seatComparisonTimeout = 48_000
export const seatRequestTimeout = seatComparisonTimeout + 4000

export type SeatRequest =
  | { purchase: true; ids: [string] }
  | { purchase: false; ids: string[] }

// Bind cached checks and purchase rechecks to exactly what was displayed.
// The server compares the key as a whole and never reads details from it.
export function seatCheckKey(item: Showtime) {
  const { title, originalTitle, day, time, room, features } = item
  return (
    showtimeKey(item) +
    '|' +
    JSON.stringify([title, originalTitle, day, time, room, features])
  )
}

export function listingKey(key: string) {
  return key.split('|', 1)[0]!
}
