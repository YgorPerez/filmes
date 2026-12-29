import { filmsTitled, searchKey } from '@filmes/engine'
import type { CinemaSchedule } from '@filmes/finder/cinema-schedules'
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
  const result = await appEngine().run(filmsTitled([...titles.keys()]))
  const groups = new Map<string, string[]>()
  if (result.exitCode !== 0) {
    console.warn('Cinema catalog search unavailable', result.output.error.code)
    return groups
  }
  for (const [index, [title, times]] of [...titles].entries()) {
    const film = result.output[index]
    if (!film) continue
    const original = searchKey(film.originalTitle)
    if (
      times.some(
        (item) =>
          item.originalTitle && searchKey(item.originalTitle) !== original,
      )
    )
      continue
    const group = groups.get(film.id)
    if (group) group.push(title)
    else groups.set(film.id, [title])
  }
  return groups
}
