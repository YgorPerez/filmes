import { Effect } from 'effect'
import { DataStore } from '../data/DataStore.ts'
import type { Person } from '../people/Person.ts'
import { readPersonBySlug, savePerson } from '../people/people.ts'
import { text } from '../sqlite/row.ts'
import { type Connection, Sqlite } from '../sqlite/Sqlite.ts'
import { isProvisional, movesOf } from './added.ts'
import { oweTrakt, type TraktDue } from './trakt-due.ts'
import {
  type WatchedEpisode,
  readHistory,
  syncEpisodes,
  writeHistory,
} from './facts.ts'

// The move of what people have under an Episódio's id to another one (#4083), when an IMDb id takes the place of a
// provisional one. Every document that names an Episódio is here; a new one goes in `documentsNaming` and `moveEpisodes`:
//
//     episodes/<slug>.md             her marks and ratings, a line each
//     episode-notices/<slug>.json    episodes already claimed by the noon run
//     episode-receipts/<slug>.json   the marks a request made, for its retry and its undo
//     trakt-due/<slug>.json          the marks and ratings her Trakt has not had (`trakt-due.ts`)
//     people/<slug>.md               where she stopped (`playback_positions`) and when she rated (`playback_ratings`)
//     households/<slug>.md           where the Casa stopped in a show
//     sessions/<id>.md               the last episode of the night (`feedback.up_to`)
//
// The derived rows (`episodios_vistos`, the Notas they give) come from the documents. It runs as often as it likes: a
// document with no old id is not touched.

const MARKDOWN = ['episodes', 'people', 'households', 'sessions'] as const
const RECEIPTS = 'episode-receipts'
const DUE = 'trakt-due'
const NOTICES = 'episode-notices'

const ID = /\btt\d{7,10}\b/gu

/** The documents that name one of the ids `wanted` takes, by path. */
export const documentsNaming = (wanted: (id: string) => boolean) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const found = new Map<string, string>()
    const look = (path: string, body: string | null) => {
      if (body?.match(ID)?.some(wanted)) found.set(path, body)
    }
    const readEach = Effect.fnUntraced(function* (folder: string) {
      for (const path of yield* store.list(folder))
        look(path, yield* store.read(path))
    })
    if (store.markdown === undefined) yield* Effect.forEach(MARKDOWN, readEach)
    else
      for (const [path, body] of yield* store.markdown(MARKDOWN))
        look(path, body)
    yield* readEach(RECEIPTS)
    yield* readEach(DUE)
    yield* readEach(NOTICES)
    return found
  })

/** The provisional ids a document names. */
export const provisionalIn = (body: string): ReadonlyArray<string> =>
  (body.match(ID) ?? []).filter(isProvisional)

type Moves = ReadonlyMap<string, string>
const now = (moves: Moves) => (id: string) => moves.get(id) ?? id

/** One line of the two an Episódio had: the first viewing, and the newest
 * rating, as a mark on what she already saw keeps them. */
const union = (a: WatchedEpisode, b: WatchedEpisode): WatchedEpisode => {
  // A rating alone is no viewing: it is the first one only when both are.
  const day = (e: WatchedEpisode) =>
    `${e.ratingOnly ? 2 : e.undated ? 1 : 0}${e.date}`
  const first = day(b) < day(a) ? b : a
  const rated = [a, b].filter((e) => e.rating !== null)
  const newest = rated.reduce<WatchedEpisode | undefined>(
    (last, e) => (last !== undefined && last.date > e.date ? last : e),
    undefined,
  )
  if (newest === undefined || newest === first) return first
  // What the lines say of a rating goes with it.
  const { rating, ratingService, ratedOn, replacedRating } = newest
  const { beforeWatch: _prior, beforeRatingService: _owner, ...watch } = first
  return { ...watch, rating, ratingService, ratedOn, replacedRating }
}

/** The Fontes of the imports: what they brought is no marking, and Trakt does
 * not get it. */
const IMPORTED = /^(Trakt|TV Time) de /u

/** Whether the id of `line` is now one Trakt knows, after one it did not. */
const reachesTrakt = (line: WatchedEpisode, episode: string) =>
  isProvisional(line.episode) &&
  !isProvisional(episode) &&
  !IMPORTED.test(line.source)

/** Her history under the new ids, and what Trakt has not had yet: the marks
 * that were on a provisional id alone, and the ratings. One whose IMDb id also
 * had a mark was sent with that one, but not the rating it lacked. */
const movedLines = (lines: ReadonlyArray<WatchedEpisode>, moves: Moves) => {
  const out: WatchedEpisode[] = []
  const at = new Map<string, number>()
  const had = new Map(lines.map((line) => [line.episode, line]))
  const reached = new Set<string>()
  for (const line of lines) {
    const episode = now(moves)(line.episode)
    if (reachesTrakt(line, episode)) reached.add(episode)
    const moved = { ...line, episode }
    const place = at.get(episode)
    if (place === undefined) at.set(episode, out.push(moved) - 1)
    else out[place] = union(out[place]!, moved)
  }
  const ids = (due: ReadonlyArray<WatchedEpisode>) => due.map((e) => e.episode)
  const arrived = out.filter((line) => reached.has(line.episode))
  const due: TraktDue = {
    // A rating alone was no mark: Trakt has not had the watch.
    history: ids(
      arrived.filter(
        (line) =>
          !line.ratingOnly &&
          (!had.has(line.episode) || had.get(line.episode)?.ratingOnly),
      ),
    ),
    ratings: ids(
      arrived.filter(
        (line) =>
          line.rating !== null && line.rating !== had.get(line.episode)?.rating,
      ),
    ),
  }
  return { lines: out, due }
}

type Point = NonNullable<Person['playbackPositions']>[number]

type Places = NonNullable<Point['places']>

/** One place for each Episódio: the newest. */
const movedPlaces = (places: Places, moves: Moves) => {
  const kept = new Map<string, Places[number]>()
  for (const place of places) {
    const moved = { ...place, episode: now(moves)(place.episode) }
    const other = kept.get(moved.episode)
    if (other === undefined || (moved.at ?? 0) > (other.at ?? 0))
      kept.set(moved.episode, moved)
  }
  return [...kept.values()]
}

/** The places of a show under the new ids, each Episódio once: the last time
 * she played it, and none for the one she is at. */
const movedPoint = (point: Point, moves: Moves): Point => {
  if (point.episode === undefined) return point
  const episode = now(moves)(point.episode)
  return {
    ...point,
    episode,
    ...(point.places && {
      places: movedPlaces(point.places, moves).filter(
        (place) => place.episode !== episode,
      ),
    }),
  }
}

const movedPerson = (person: Person, moves: Moves): Person => {
  const ratings = new Map<string, number>()
  for (const [key, at] of person.playbackRatings ?? []) {
    const id = now(moves)(key)
    ratings.set(id, Math.max(at, ratings.get(id) ?? at))
  }
  return {
    ...person,
    playbackRatings: ratings,
    ...(person.playbackPositions && {
      playbackPositions: person.playbackPositions.map((point) =>
        movedPoint(point, moves),
      ),
    }),
  }
}

const slugOf = (path: string) =>
  path.replace(/^.*\//u, '').replace(/\.\w+$/u, '')

/** The ids of a document's text under the new ones, for one that has each id
 * as a value alone. */
const renamed = (body: string, moves: Moves) =>
  body.replace(ID, (id) => now(moves)(id))

const movedReceipts = (body: string, moves: Moves) =>
  `${JSON.stringify(
    Object.fromEntries(
      Object.entries(JSON.parse(body) as Record<string, string[]>).map(
        ([key, ids]) => [key, [...new Set(ids.map(now(moves)))]],
      ),
    ),
  )}\n`

/** Moves what `documents` name from the old ids to the new ones, inside the
 * caller's write, and writes down what each Pessoa's Trakt is now owed. */
export const moveEpisodes = (
  db: Connection,
  documents: ReadonlyMap<string, string>,
  moves: Moves,
) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    for (const [path, body] of documents) {
      if (!body.match(ID)?.some((id) => moves.has(id))) continue
      const slug = slugOf(path)
      switch (path.split('/')[0]) {
        case 'episodes': {
          const moved = movedLines(yield* readHistory(slug), moves)
          yield* writeHistory(slug, moved.lines)
          yield* syncEpisodes(db, slug)
          yield* oweTrakt(slug, moved.due)
          break
        }
        case 'people':
          yield* savePerson(movedPerson(yield* readPersonBySlug(slug), moves))
          break
        case NOTICES: {
          const dates = JSON.parse(body) as Record<string, string>
          for (const [old, id] of moves) {
            const day = dates[old]
            if (!day || old === id) continue
            if (day > (dates[id] ?? '')) dates[id] = day
            delete dates[old]
          }
          yield* store.write(path, JSON.stringify(dates) + '\n')
          break
        }
        case RECEIPTS:
          yield* store.write(path, movedReceipts(body, moves))
          break
        case DUE:
          // As it is now: her history may have added to it above.
          yield* store.write(
            path,
            renamed((yield* store.read(path)) ?? body, moves),
          )
          break
        default:
          yield* store.write(path, renamed(body, moves))
      }
    }
  })

/** What an Episódio's id is now, for the ids a request says: a page left
 * open, or a device that was offline, may still have the provisional one. */
export const currentEpisodes = (db: Connection, ids: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const provisional = ids.filter(isProvisional)
    if (provisional.length === 0) return (id: string) => id
    const there = new Set(
      (yield* db.all(
        'SELECT id FROM episodios WHERE id IN (SELECT value FROM json_each(?))',
        JSON.stringify(provisional),
      )).map((row) => text(row, 'id')),
    )
    if (provisional.every((id) => there.has(id))) return (id: string) => id
    const listed = yield* (yield* DataStore).keptAdditions
    return now(new Map(listed.flatMap((e) => [...movesOf(e.episodes ?? [])])))
  })

/** What an Episódio's id is now, for a request outside the engine. */
export const currentEpisode = (id: string) =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.map(currentEpisodes(db, [id]), (current) => current(id)),
    ),
  )

/** The ids each Episódio of `show` went by before, for what a request outside
 * the engine kept under one of them. */
export const formerEpisodes = (show: string) =>
  Effect.map(
    Effect.flatMap(DataStore, (store) => store.keptAdditions),
    (listed): ReadonlyMap<string, ReadonlyArray<string>> => {
      const entry = listed.find((e) => e.tconst === show)
      const moves = [...movesOf(entry?.episodes ?? [])]
      return new Map(
        [...Map.groupBy(moves, ([, now]) => now)].map(([now, pairs]) => [
          now,
          pairs.map(([old]) => old),
        ]),
      )
    },
  )
