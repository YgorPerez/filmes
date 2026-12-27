import { searchCatalog, searchKey } from '@filmes/engine'
import { cinemaSchedules } from './cinema-schedules'
import { appEngine } from './engine'

// Neither venue gives an IMDb ID or release year. Search the whole catalog,
// including films that could never be recommended to this group.
export async function cinemaMatches() {
  const schedules = await cinemaSchedules()
  const current = schedules
    .flatMap((schedule) => schedule.showtimes)
    .filter((item) => item.preSale === false)
  const matches: Record<string, string> = {}
  for (const [title, times] of Map.groupBy(current, (item) => item.title)) {
    const result = await appEngine().run(
      searchCatalog({ query: title, kinds: ['film'], limit: 2 }),
    )
    if (result.exitCode !== 0) {
      console.warn('Cinema catalog search unavailable', result.exitCode)
      continue
    }
    const [film, other] = result.output.films
    if (!film?.exact || film.otherCountry || other?.exact) continue
    const original = searchKey(film.originalTitle ?? film.title)
    if (
      times.some(
        (item) =>
          item.originalTitle && searchKey(item.originalTitle) !== original,
      )
    )
      continue
    matches[film.id] = title
  }
  return matches
}
