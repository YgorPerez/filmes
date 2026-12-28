import { searchCatalog, searchKey } from '@filmes/engine'
import type { CinemaSchedule, Showtime } from '@filmes/finder/cinema-schedules'
import { cinemaSchedules } from './cinema-schedules'
import { appEngine } from './engine'

// Neither venue gives an IMDb ID or release year. Search the whole catalog,
// including films that could never be recommended to this group.
export async function cinemaMatches(scope: 'current' | 'all') {
  const groups = await cinemaTitles(await cinemaSchedules(), scope)
  return Object.fromEntries(
    Array.from(groups, ([id, titles]) => [id, titles.at(-1)!] as const),
  )
}

// The gallery only needs a set of catalog IDs. No map or checkout data
// crosses the boundary, even for films in pre-sale.
export async function cinemaProgramme() {
  const schedules = await cinemaSchedules()
  const matches = await cinemaTitles(schedules, 'all')
  const partial = schedules.some(
    (s) => s.unavailable || s.failedDays.length > 0,
  )
  const warning = schedules.every((s) => s.unavailable)
    ? 'A programação dos cinemas está indisponível agora.'
    : partial
      ? 'Parte da programação não carregou. Pode haver outros filmes em exibição.'
      : undefined
  return { filmIds: [...matches.keys()], warning }
}

// Keep provider spellings intact for the checkout and seat keys. Only a
// verified catalog ID can join showtimes under different titles.
export async function cinemaTitles(
  schedules: CinemaSchedule[],
  scope: 'current' | 'all',
) {
  const published = schedules
    .flatMap((schedule) => schedule.showtimes)
    .filter((item) => scope === 'all' || item.preSale === false)
  const titles = Map.groupBy(published, (item) => item.title)
  const matches = await Promise.all(Array.from(titles, catalogMatch))
  const groups = new Map<string, string[]>()
  for (const match of matches) {
    if (!match) continue
    const [id, title] = match
    const group = groups.get(id)
    if (group) group.push(title)
    else groups.set(id, [title])
  }
  return groups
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
