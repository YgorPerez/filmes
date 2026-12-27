import { Effect } from 'effect'
import { addDays } from '../compat/days.ts'
import { weekdayDateText } from '../evidence/wording.ts'
import { readPeople } from '../people/people.ts'
import { Run } from '../runtime/Run.ts'
import { type Airings, Tmdb } from '../sources/Tmdb.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { type Connection, Sqlite } from '../sqlite/Sqlite.ts'
import type { CardViewer } from './households.ts'

// What a card says of the new Episódios of a Série de TV (#3961): "Nova temporada", or the day of the next one. Only
// for a Série someone watching follows, and has not seen that far.
//
// The dates are TMDB's, kept with the show's extras. The home only reads the kept ones; `refreshFollowedShows` asks
// for them again each day, in the background. TMDB gives a day without an hour, compared with Today, Brazil's.

/** For how many days a Temporada is new, its first one apart. */
const NEW_SEASON_DAYS = 30

/** A day still to come may change: older than this, an answer no longer says
 * it. One that passed stays. */
const TRUSTED_DAYS = 7

/** The Séries de TV each Pessoa has started or has in a list, by the entry
 * shown. The `CROSS JOIN` starts from what they have: SQLite would read
 * every title of the Catálogo instead (#3963). */
const FOLLOWED = `
  SELECT m.pessoa, m.filme_id FROM (
    SELECT pessoa, filme_id FROM ja_vistos
    UNION SELECT pessoa, filme_id FROM watchlist
    UNION SELECT l.owner, shown_title(i.film)
      FROM film_list_items i JOIN film_lists l ON l.id = i.list
  ) m CROSS JOIN filmes f ON f.id = m.filme_id AND f.kind = 'show'`

/** Whether she is somewhere in the title, the player's or her own way. */
const playing = (
  viewer: CardViewer,
  shown: (id: string) => string,
): ReadonlyArray<string> =>
  (viewer.playbackPositions ?? [])
    .filter((p) => !p.dismissed && (p.position > 0 || p.episode))
    .map((p) => shown(p.film))

const followedBy = Effect.fnUntraced(function* (
  db: Connection,
  viewer: CardViewer,
  shows: ReadonlyArray<string>,
) {
  const rows = yield* db.all(
    `${FOLLOWED} WHERE m.pessoa = ? AND m.filme_id IN (SELECT value FROM json_each(?))`,
    viewer.slug,
    JSON.stringify(shows),
  )
  return new Set([
    ...rows.map((row) => text(row, 'filme_id')),
    ...playing(viewer, db.releases().shown),
  ])
})

/** How far she is in each show: the furthest Episódio, and the last day she
 * said she saw the show whole. */
const seenBy = Effect.fnUntraced(function* (
  db: Connection,
  person: string,
  shows: ReadonlyArray<string>,
) {
  const ids = JSON.stringify(shows)
  const episodes = yield* db.all(
    `SELECT v.serie_id, e.temporada, e.numero FROM episodios_vistos v
     JOIN episodios e ON e.id = v.episodio_id
     WHERE v.pessoa = ? AND v.serie_id IN (SELECT value FROM json_each(?))`,
    person,
    ids,
  )
  const whole = yield* db.all(
    `SELECT filme_id, max(data) AS data FROM ja_visto
     WHERE pessoa = ? AND filme_id IN (SELECT value FROM json_each(?)) GROUP BY filme_id`,
    person,
    ids,
  )
  const marks = Map.groupBy(episodes, (row) => text(row, 'serie_id'))
  const days = new Map(
    whole.map((row) => [text(row, 'filme_id'), text(row, 'data')]),
  )
  return (show: string, at: { season: number; number: number; day: string }) =>
    (days.get(show) ?? '') >= at.day ||
    (marks.get(show) ?? []).some((row) => {
      const season = numOrNull(row, 'temporada') ?? 0
      return (
        season > at.season ||
        (season === at.season && (numOrNull(row, 'numero') ?? 0) >= at.number)
      )
    })
})

/** What there is to say of a show today, the first that someone has not seen
 * winning. */
const newsOf = ({ premieres, episodes, fetchedOn }: Airings, today: string) => {
  const opened = premieres
    .filter(
      ({ season, day }) =>
        season > 1 && day <= today && day >= addDays(today, -NEW_SEASON_DAYS),
    )
    .toSorted((a, b) => b.season - a.season)
    .slice(0, 1)
    .map((at) => ({ ...at, number: 1, text: 'Nova temporada' }))
  const trusted = fetchedOn >= addDays(today, -TRUSTED_DAYS)
  const coming = episodes
    .filter(({ day }) => trusted && day >= today)
    .toSorted((a, b) => a.day.localeCompare(b.day))
    .slice(0, 1)
    .map((at) => ({
      ...at,
      text: `${at.season > 1 && at.number === 1 ? 'Nova temporada' : 'Próximo episódio'}: ${weekdayDateText(at.day)}`,
    }))
  return [...opened, ...coming]
}

/** What the card of each of the titles `ids` says of its new Episódios for
 * who is watching, by the entry shown; asks no source. */
export const newEpisodes = Effect.fnUntraced(function* (
  ids: ReadonlyArray<string>,
  viewers: ReadonlyArray<CardViewer>,
) {
  const { today } = yield* Run
  const sqlite = yield* Sqlite
  const followers = yield* sqlite.read((db) =>
    Effect.gen(function* () {
      const shows = [...new Set(ids.map(db.releases().shown))]
      return yield* Effect.forEach(viewers, (viewer) =>
        Effect.map(followedBy(db, viewer, shows), (followed) => ({
          person: viewer.slug,
          shows: shows.filter((show) => followed.has(show)),
        })),
      )
    }),
  )
  const airings = yield* (yield* Tmdb).cachedAirings([
    ...new Set(followers.flatMap(({ shows }) => shows)),
  ])
  const news = [...airings].flatMap(([show, dates]) =>
    newsOf(dates, today).map((at) => ({ show, ...at })),
  )
  const said = new Map<string, string>()
  if (news.length === 0) return said
  yield* sqlite.read((db) =>
    Effect.gen(function* () {
      const unseen = yield* Effect.forEach(followers, ({ person, shows }) =>
        Effect.map(
          seenBy(db, person, shows),
          (seen) => (item: (typeof news)[number]) =>
            shows.includes(item.show) && !seen(item.show, item),
        ),
      )
      for (const item of news)
        if (
          !said.has(item.show) &&
          unseen.some((hasNotSeen) => hasNotSeen(item))
        )
          said.set(item.show, item.text)
    }),
  )
  return said
})

/** Reads again from TMDB the dates of the Séries de TV someone follows, for
 * the app to run each day. Answers with how many Séries. */
export const refreshFollowedShows = Effect.gen(function* () {
  const people = yield* readPeople
  const shows = yield* (yield* Sqlite).read((db) =>
    Effect.gen(function* () {
      const { shown } = db.releases()
      const played = people.flatMap((person) => playing(person, shown))
      const rows = yield* db.all(
        `SELECT filme_id FROM (${FOLLOWED})
         UNION SELECT id FROM filmes
           WHERE kind = 'show' AND id IN (SELECT value FROM json_each(?))
         ORDER BY 1`,
        JSON.stringify(played),
      )
      return rows.map((row) => text(row, 'filme_id'))
    }),
  )
  const tmdb = yield* Tmdb
  yield* Effect.forEach(
    shows,
    (show) =>
      Effect.gen(function* () {
        yield* tmdb.refreshAirings(show)
        const failure = yield* (yield* Run).failure
        // The kind alone.
        if (failure) yield* Effect.logWarning(`show dates: ${failure}`)
      }).pipe(
        // A run of its own: a source that fails is off until its end.
        Effect.provide(Run.layer),
        Effect.catchCause((cause) =>
          Effect.logWarning(
            `show dates: ${cause.reasons[0]?._tag ?? 'unknown'}`,
          ),
        ),
      ),
    { discard: true },
  )
  return shows.length
})
