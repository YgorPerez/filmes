import { valueOrCode } from './engine-log'
import { UPCOMING } from '@filmes/finder/home'
import { titleCards, type CardSource } from './title-cards'
import type { TitleCard } from '@filmes/finder/title-card'
import { warmShelves } from './warm-titles'
import {
  addDays,
  episodeCalendar,
  forChildren,
  requestToday,
  setupGuide,
  type Engine,
} from '@filmes/engine'

/** The same labels for the first page, its continuation and either Finder
 * client. The rating scale's minimum never controls access to a shelf. */
export async function shelfContext(engine: Engine, person: string) {
  const result = await engine.run(setupGuide({ person, connected: false }), {
    owner: person,
  })
  const setup = result.exitCode === 0 ? result.output : null
  const invite =
    setup?.ratings === 0 &&
    setup.steps.some(
      (step) => step.step === 'taste' && !step.done && !step.skipped,
    )
  function title(slug: string, original: string) {
    if (!setup?.ratings) {
      if (slug === 'para-voce') return 'Filmes do catálogo'
      if (slug === 'series') return 'Séries do catálogo'
    }
    return original
  }
  return { invite, title }
}

export type ShelfRow = {
  readonly slug: string
  readonly title: string
  readonly films: readonly CardSource[]
}

// Cover seven days even on Sunday. Read the second week only after the
// first so the calendar can reuse its monthly source files.
async function upcomingEpisodes(
  engine: Engine,
  viewer: string,
  timeZone = 'America/Sao_Paulo',
  attendees?: readonly string[],
) {
  const owner = { owner: viewer }
  const day = valueOrCode('home day', await engine.run(requestToday, owner))
  if (!day) return []
  // Keep the São Paulo time of day, even when Today pins another date.
  const clock = Date.now()
  const actualDay = new Date(clock).toLocaleDateString('sv-SE', {
    timeZone: 'America/Sao_Paulo',
  })
  const now = clock + (Date.parse(day) - Date.parse(actualDay))
  let today: string
  try {
    today = new Date(now).toLocaleDateString('sv-SE', { timeZone })
  } catch {
    // Only the category is safe to log for a device-supplied zone.
    console.error('home calendar: invalid time zone')
    return []
  }
  const through = addDays(today, 6)
  const week = (date: string) =>
    engine.run(
      episodeCalendar({ viewer, followed: true, view: 'week', date, timeZone }),
      owner,
    )
  const first = valueOrCode('home calendar', await week(today))
  if (!first) return []
  const items = [...first.items]
  if (first.to < through) {
    const next = valueOrCode('home calendar', await week(through))
    if (next) items.push(...next.items)
  }
  const episodes = new Map(items.map((item) => [item.id, item]))
  const shows = new Set<string>()
  const upcoming = [...episodes.values()].flatMap((item) => {
    const { show, date, number, season, airsAt } = item
    if (
      item.watched ||
      date < today ||
      date > through ||
      (airsAt && Date.parse(airsAt) <= now) ||
      shows.has(show)
    )
      return []
    shows.add(show)
    const simkl = item.source === 'simkl' && item.url
    return [
      {
        id: show,
        airing: { date, number, season, airsAt, ...(simkl && { simkl }) },
      },
    ]
  })
  if (!attendees || attendees.length < 2 || !upcoming.length) return upcoming
  const allowed = await engine.run(forChildren(attendees, upcoming), owner)
  return valueOrCode('home calendar age limit', allowed) ?? []
}

/** Resolve a repeated title once, keeping its first prediction even on a release row. */
export async function homeRows<Row extends ShelfRow, Film>(
  engine: Engine,
  person: string,
  rows: readonly Row[],
  present: (film: Row['films'][number], card?: TitleCard) => Film[],
  attendees?: readonly string[],
  /** Null leaves Próximos episódios out. */
  timeZone?: string | null,
) {
  const films = new Map<string, CardSource>()
  for (const row of rows)
    for (const film of row.films) {
      const first = films.get(film.id)
      if (!first || (!first.predicted && film.predicted))
        films.set(film.id, film)
    }
  const upcoming =
    timeZone === null
      ? []
      : await upcomingEpisodes(engine, person, timeZone, attendees)
  for (const film of upcoming) if (!films.has(film.id)) films.set(film.id, film)
  const [context, cards] = await Promise.all([
    shelfContext(engine, person),
    titleCards(engine, person, [...films.values()]),
  ])
  const byId = new Map(cards.map((card) => [card.id, card]))
  // What has just opened, or not yet, seldom has a source to play (#4087).
  warmShelves(
    engine,
    person,
    rows.filter((row) => row.slug !== 'estreias'),
    byId,
  )
  const episodes = upcoming.flatMap(({ id, airing }) => {
    const card = byId.get(id)
    return card ? [{ ...card, airing }] : []
  })
  const shelves = rows.map(({ films, ...row }) => ({
    ...row,
    title: context.title(row.slug, row.title),
    films: films.flatMap((film) => present(film, byId.get(film.id))),
  }))
  const row = {
    key: 'episodes' as const,
    slug: UPCOMING,
    title: 'Próximos episódios',
    total: episodes.length,
    films: episodes,
  }
  return {
    invite: context.invite,
    shelves: episodes.length ? [...shelves, row] : shelves,
  }
}
