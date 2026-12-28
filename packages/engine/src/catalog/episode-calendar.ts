import { Effect } from 'effect'
import { addDays } from '../compat/days.ts'
import { isIsoDate } from '../compat/text.ts'
import { DataStore } from '../data/DataStore.ts'
import { episodeId } from '../episodes/added.ts'
import { readShowStates } from '../episodes/show-states.ts'
import { allowedTitles, profileLimit } from '../households/child-limit.ts'
import { resolvePerson } from '../people/people.ts'
import { Sqlite } from '../sqlite/Sqlite.ts'
import { text } from '../sqlite/row.ts'
import { EPISODE_DATES, type EpisodeDate } from './episode-names.ts'
import { followedShows } from './new-seasons.ts'
import { namesOf } from './title.ts'
import { animeSql } from './title-kind.ts'
import { engineError } from '../runtime/EngineError.ts'
import { cachedRead, Run } from '../runtime/Run.ts'
import { SourceCache } from '../sources/SourceCache.ts'
import { broadcasts } from '../sources/simkl-calendar.ts'
import { Tmdb } from '../sources/Tmdb.ts'
import { field } from '../sources/json.ts'
import { animeTitlesOf, calendarEpisodes } from './anime-entries.ts'

export interface EpisodeCalendarRequest {
  view: 'week' | 'season'
  date?: string
  timeZone?: string
  viewer?: string
  followed?: boolean
  kinds?: readonly ('anime' | 'show')[]
}

const windowOf = (view: EpisodeCalendarRequest['view'], date: string) => {
  const day = new Date(date + 'T00:00:00Z')
  if (view === 'week') {
    const from = addDays(date, -((day.getUTCDay() + 6) % 7))
    return { from, to: addDays(from, 6) }
  }
  day.setUTCMonth(Math.floor(day.getUTCMonth() / 3) * 3, 1)
  const from = day.toISOString().slice(0, 10)
  day.setUTCMonth(day.getUTCMonth() + 3, 0)
  return { from, to: day.toISOString().slice(0, 10) }
}

const clock = (timeZone: string) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone,
    dateStyle: 'short',
    timeStyle: 'short',
    hourCycle: 'h23',
  })

const japan = clock('Asia/Tokyo')

interface Airing {
  show: string
  episode: string | null
  season: number | null
  outsideId?: string
  number: number
  date: string
  time: string | null
  airsAt: string | null
  source: 'simkl' | 'tmdb'
  url: string | null
}

const catalogDates = (entries: Iterable<readonly [string, unknown]>) => {
  const dates: Airing[] = []
  for (const [, body] of entries)
    for (const row of body as readonly EpisodeDate[])
      dates.push({
        ...row,
        source: 'tmdb',
        time: null,
        airsAt: null,
        url: null,
      })
  return dates
}

const showDates = Effect.fnUntraced(function* (from: string, to: string) {
  const entries = yield* (yield* DataStore).keptAdditions
  const catalog = yield* (yield* SourceCache).index(
    EPISODE_DATES,
    (yield* Run).today,
    catalogDates,
  )
  const added = new Set(
    entries
      .filter((entry) => entry.episodes?.length)
      .map((entry) => entry.tconst),
  )
  const dates = catalog.filter(
    ({ show, date }) => !added.has(show) && date >= from && date <= to,
  )
  for (const { tconst, tmdbId, episodes } of entries) {
    for (const e of episodes ?? []) {
      if (e.gone || !e.date || e.date < from || e.date > to) continue
      dates.push({
        show: tconst,
        episode: episodeId(e),
        season: e.season,
        number: e.number,
        date: e.date,
        time: null,
        airsAt: null,
        source: 'tmdb',
        url: `https://www.themoviedb.org/tv/${tmdbId}/season/${e.season}/episode/${e.number}`,
      })
    }
  }
  return dates
})

const forViewer = Effect.fnUntraced(function* (
  rows: Airing[],
  viewer: string | undefined,
  onlyFollowed: boolean,
) {
  const follows = viewer ? yield* followedShows(viewer) : []
  const stopped = viewer ? yield* readShowStates(viewer) : []
  return yield* (yield* Sqlite).read((db) =>
    Effect.gen(function* () {
      const { shown, shownEpisode } = db.releases()
      const seen = viewer
        ? yield* db.all(
            'SELECT serie_id, episodio_id FROM episodios_vistos WHERE pessoa = ?',
            viewer,
          )
        : []
      const watched = new Set(
        seen.map((row) => shownEpisode(text(row, 'episodio_id'))),
      )
      const following = new Set([
        ...follows,
        ...seen.map((row) => shown(text(row, 'serie_id'))),
      ])
      for (const mark of stopped) following.delete(shown(mark.show))
      const titles = yield* namesOf(
        db,
        rows.map((row) => row.show),
      )
      const tmdb = rows.filter((row) => row.source === 'tmdb')
      const regular = new Set(
        (yield* db.all(
          `SELECT e.id, ${animeSql('f')} FROM episodios e JOIN filmes f ON e.serie_id = f.id
       WHERE e.id IN (SELECT value FROM json_each(?))`,
          JSON.stringify(tmdb.map((row) => row.episode)),
        ))
          .filter((row) => !row['anime'])
          .map((row) => text(row, 'id')),
      )
      const unique = new Map(
        rows.map((row) => [
          row.episode ? shownEpisode(row.episode) : row.outsideId!,
          row,
        ]),
      )
      return [...unique]
        .flatMap(([id, row]) => {
          const named = titles.get(row.show)
          const followed = following.has(shown(row.show))
          if (!named || (onlyFollowed && !followed)) return []
          if (
            row.source === 'tmdb' &&
            (!row.episode || !regular.has(row.episode))
          )
            return []
          return [
            {
              ...row,
              id,
              ...named,
              anime: row.source === 'simkl',
              followed,
              watched: watched.has(id),
            },
          ]
        })
        .sort(
          (a, b) =>
            a.date.localeCompare(b.date) ||
            (a.time ?? '24').localeCompare(b.time ?? '24') ||
            a.id.localeCompare(b.id),
        )
    }),
  )
})

export const episodeCalendar = Effect.fnUntraced(function* ({
  view,
  date: asked,
  viewer,
  followed = false,
  kinds = ['anime', 'show'],
  timeZone = 'America/Sao_Paulo',
}: EpisodeCalendarRequest) {
  const { today } = yield* Run
  const date = asked ?? today
  const person = viewer === undefined ? undefined : yield* resolvePerson(viewer)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isIsoDate(date))
    return yield* engineError('invalid_usage', 'Data inválida')
  const local = yield* Effect.try({
    try: () => clock(timeZone),
    catch: () => 'invalid time zone',
  }).pipe(
    Effect.catch(() => engineError('invalid_usage', 'Fuso horário inválido')),
  )
  const { from, to } = windowOf(view, date)
  const rows = kinds.includes('anime')
    ? yield* broadcasts(addDays(from, -1), addDays(to, 1))
    : []
  const airing = rows.flatMap(({ id, number, timed, instant, url }) => {
    const when = (timed ? local : japan).format(Date.parse(instant))
    const day = when.slice(0, 10)
    const inView =
      view === 'season' ? japan.format(Date.parse(instant)).slice(0, 10) : day
    if (inView < from || inView > to) return []
    return [
      {
        id,
        number,
        date: day,
        time: timed ? when.slice(-5) : null,
        airsAt: timed ? instant : null,
        url,
      },
    ]
  })
  const mapped = yield* calendarEpisodes(airing)
  const anime = airing.flatMap(
    ({ date, time, airsAt, url, id, number }): Airing[] => {
      const entry = mapped.get(id + ':' + number)
      if (!entry) return []
      if (entry.status === 'unresolved') {
        if (
          !entry.title ||
          !['no_episode', 'not_aligned'].includes(entry.reason)
        )
          return []
        return [
          {
            show: entry.title,
            episode: null,
            season: null,
            number,
            outsideId: `simkl:${id}:${number}`,
            date,
            time,
            airsAt,
            url,
            source: 'simkl',
          },
        ]
      }
      if (entry.kind !== 'show') return []
      // Keep the announcement identity even after the catalog catches up.
      const outsideId = `simkl:${id}:${number}`
      return entry.episodes.map(({ id, season, number }) => ({
        outsideId,
        show: entry.title,
        episode: id,
        season,
        number,
        date,
        time,
        airsAt,
        url,
        source: 'simkl' as const,
      }))
    },
  )
  const shows =
    view === 'week' && kinds.includes('show') ? yield* showDates(from, to) : []
  const limit = person && profileLimit(person, today)
  const all = [...shows, ...anime]
  const allowed = limit
    ? yield* allowedTitles(
        all.map((row) => row.show),
        limit.maxRating,
      )
    : null
  const items = yield* forViewer(
    allowed ? all.filter((row) => allowed.has(row.show)) : all,
    person?.slug,
    followed,
  )
  return { view, from, to, timeZone, items }
})

// A successful refresh changes completion even without a catalog or viewer
// write. Preserve the normal viewer, scope and day keys on these reads.
export const cachedWithAiring = <A, E, R>(
  name: string,
  input: unknown,
  options: Parameters<typeof cachedRead>[2],
  read: Effect.Effect<A, E, R>,
) =>
  Effect.flatMap(SourceCache, (cache) =>
    cachedRead(name, [input, cache.airingRevision()], options, read),
  )

// Progress never waits for the network. Only positive evidence of another
// broadcast overrides the usual end of the catalog's run.
export const stillAiring = Effect.fnUntraced(function* (shows: string[]) {
  const active = new Set<string>()
  if (!shows.length) return active
  const { today } = yield* Run
  const sheets = yield* (yield* Tmdb).cachedShowSeasons(shows)
  for (const [show, sheet] of sheets)
    if (
      field(sheet, 'in_production') === true ||
      field(sheet, 'status') === 'Returning Series'
    )
      active.add(show)
  const kept = yield* broadcasts(addDays(today, -1), addDays(today, 123), true)
  const local = clock('America/Sao_Paulo')
  const upcoming = kept.filter(
    ({ instant, timed }) =>
      (timed ? local : japan).format(Date.parse(instant)).slice(0, 10) >= today,
  )
  if (upcoming.length) {
    const titles = yield* animeTitlesOf('simkl', [
      ...new Set(upcoming.map((row) => row.id)),
    ])
    const finished = new Set(shows)
    const pending = upcoming.filter(({ id }) =>
      finished.has(titles?.get(id) ?? ''),
    )
    const mapped = yield* calendarEpisodes(pending)
    for (const entry of mapped.values())
      if (
        entry.status === 'unresolved' &&
        entry.title &&
        (entry.reason === 'no_episode' || entry.reason === 'not_aligned')
      )
        active.add(entry.title)
  }
  return active
})
