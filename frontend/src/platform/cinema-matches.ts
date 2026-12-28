import { searchCatalog, searchKey } from '@filmes/engine'
import type { Showtime } from '@filmes/finder/cinema-schedules'
import { cinemaSchedules } from './cinema-schedules'
import { appEngine } from './engine'

// Neither venue gives an IMDb ID or release year. Search the whole catalog,
// including films that could never be recommended to this group.
export async function cinemaMatches(scope: 'current' | 'all') {
  const schedules = await cinemaSchedules()
  const published = schedules
    .flatMap((schedule) => schedule.showtimes)
    .filter((item) => scope === 'all' || item.preSale === false)
  const titles = Map.groupBy(published, (item) => item.title)
  const matches = await Promise.all(Array.from(titles, catalogMatch))
  return Object.fromEntries(matches.filter((match) => match !== null))
}

async function catalogMatch([title, times]: [string, Showtime[]]) {
  const result = await appEngine().run(
    searchCatalog({ query: title, kinds: ['film'], limit: 2 }),
  )
  if (result.exitCode !== 0) {
    console.warn('Cinema catalog search unavailable', result.exitCode)
    return null
  }
  const [film, other] = result.output.films
  if (!film?.exact || film.otherCountry || other?.exact) return null
  const original = searchKey(film.originalTitle ?? film.title)
  if (
    times.some(
      (item) =>
        item.originalTitle && searchKey(item.originalTitle) !== original,
    )
  )
    return null
  return [film.id, title] as const
}
