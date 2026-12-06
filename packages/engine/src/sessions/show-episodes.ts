// The episodes of a Sessão of Séries de TV (#523): when the chosen title
// is a show, the Feedback marks the episodes watched that night in every
// Presente's episode history, with the Sessão as their Fonte. They go from
// the episode after the furthest one all Presentes share (the first one,
// when they share none) up to the one the Dono says they stopped at (that
// start one, when he says none). The night's reaction of each Presente,
// when it is a Nota, becomes her rating of that last episode.
//
// The Sessão's lines are the ones with its Fonte: recording the Feedback
// again (a correction) takes them out of every history, the old Presentes'
// too, before marking anew. An episode she had already marked keeps its
// line, date and rating.

import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { episodeJson, type EpisodeJson } from '../episodes/actions.ts'
import { syncEpisodes } from '../episodes/facts.ts'
import {
  readHistory,
  writeHistory,
  type WatchedEpisode,
} from '../episodes/history.ts'
import type { EpisodesDue } from '../episodes/trakt.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import { isMapping, isSequence, pyStrValue, pyTruthy } from '../data/yaml.ts'
import { readSession } from './file.ts'

/** The Fonte of the episodes a Sessão marks. */
const sessionEpisodeSource = (id: string) => `Sessão ${id}`

/** Whether the title is a Série de TV of the Catalog. */
export const isShow = (db: Connection, id: string) =>
  Effect.map(
    db.get("SELECT 1 AS found FROM filmes WHERE id = ? AND kind = 'show'", id),
    (row) => row !== undefined,
  )

/** The show's episodes one watches in a row: seasons from 1, numbered. */
const watchingOrder = (db: Connection, show: string) =>
  Effect.map(
    db.all(
      `SELECT id, temporada, numero, titulo FROM episodios
       WHERE serie_id = ? AND temporada > 0 AND numero IS NOT NULL
       ORDER BY temporada, numero, id`,
      show,
    ),
    (rows) => rows.map(episodeJson),
  )

/** Her history without the Sessão's own lines. */
const historyBesides = (person: string, source: string) =>
  Effect.map(readHistory(person), (lines) =>
    lines.filter((line) => line.source !== source),
  )

/** The episode after the furthest one every history has; the last one
 * when they all finished; null for a show with no episodes. */
const startOf = (
  ordered: readonly EpisodeJson[],
  histories: readonly (readonly WatchedEpisode[])[],
): EpisodeJson | null => {
  const seen = histories.map((h) => new Set(h.map((line) => line.episode)))
  const at = ordered.findLastIndex((e) =>
    seen.every((episodes) => episodes.has(e.episode)),
  )
  return ordered[at + 1] ?? ordered.at(-1) ?? null
}

/** The episodes a Contar of the Sessão offers for each show, and the one
 * it starts at for these Presentes. */
const episodesToTell = (
  db: Connection,
  id: string,
  shows: readonly string[],
  attendees: readonly string[],
) =>
  Effect.gen(function* () {
    const source = sessionEpisodeSource(id)
    const histories = yield* Effect.forEach(attendees, (p) =>
      historyBesides(p, source),
    )
    const out: Record<string, ShowEpisodes> = {}
    for (const show of new Set(shows)) {
      if (!(yield* isShow(db, show))) continue
      const episodes = yield* watchingOrder(db, show)
      out[show] = {
        episodes,
        start: startOf(episodes, histories)?.episode ?? null,
      }
    }
    return out
  })

/** A show's episodes in the Contar of a Sessão. */
export interface ShowEpisodes {
  /** In watching order, specials left out. */
  readonly episodes: readonly EpisodeJson[]
  /** The episode the night starts at, for these Presentes. */
  readonly start: string | null
}

/** What the night marks: the show, the episode they stopped at, and each
 * Presente's rating of it, 1 to 10. */
export interface NightEpisodes {
  readonly show: { readonly id: string; readonly title: string }
  readonly upTo: string | undefined
  readonly ratings: ReadonlyMap<string, number>
}

/** The night's episodes, from the shared start to `upTo`. */
const nightRange = (
  ordered: readonly EpisodeJson[],
  start: EpisodeJson | null,
  upTo: string | undefined,
) =>
  Effect.gen(function* () {
    const from = start === null ? -1 : ordered.indexOf(start)
    if (upTo === undefined) return start === null ? [] : [start]
    const to = ordered.findIndex((e) => e.episode === upTo)
    if (to === -1)
      return yield* engineError(
        'invalid_usage',
        `'${upTo}' não é um episódio numerado da série`,
      )
    return to < from ? [ordered[to]!] : ordered.slice(from, to + 1)
  })

const lineOf = (
  night: NightEpisodes,
  e: EpisodeJson,
  date: string,
  source: string,
  rating: number | null,
): WatchedEpisode => ({
  date,
  undated: false,
  source,
  show: night.show.id,
  showLabel: night.show.title,
  episode: e.episode,
  episodeLabel: e.code === null ? e.title : `${e.code} ${e.title}`,
  rating,
})

/** Rewrites the Sessão's episodes: out of the histories of `people` (the
 * Presentes before and after a correction), then the `night`'s into the
 * `attendees`' (none without a show). Returns the episodes marked and what
 * each Presente has to send to her Trakt: only what she did not have. */
export const writeNightEpisodes = (
  db: Connection,
  input: {
    readonly id: string
    readonly people: readonly string[]
    readonly attendees: readonly string[]
    readonly night: NightEpisodes | null
    readonly date: string
  },
): Effect.Effect<
  {
    readonly marked: readonly EpisodeJson[]
    readonly due: ReadonlyMap<string, EpisodesDue>
  },
  EngineError | SqliteError,
  DataStore
> =>
  Effect.gen(function* () {
    const { id, night, date } = input
    const source = sessionEpisodeSource(id)
    const people = [...new Set([...input.people, ...input.attendees])]
    const before = new Map<string, readonly WatchedEpisode[]>()
    for (const person of people) before.set(person, yield* readHistory(person))
    const kept = new Map(
      [...before].map(([person, lines]) => [
        person,
        lines.filter((line) => line.source !== source),
      ]),
    )
    let marked: readonly EpisodeJson[] = []
    if (night !== null) {
      const ordered = yield* watchingOrder(db, night.show.id)
      const start = startOf(
        ordered,
        input.attendees.map((p) => kept.get(p) ?? []),
      )
      marked = yield* nightRange(ordered, start, night.upTo)
    }
    const due = new Map<string, EpisodesDue>()
    for (const person of people) {
      const old = before.get(person) ?? []
      const lines = [...(kept.get(person) ?? [])]
      const added: WatchedEpisode[] = []
      if (night !== null && input.attendees.includes(person))
        for (const e of marked) {
          if (lines.some((line) => line.episode === e.episode)) continue
          const rating =
            e === marked.at(-1) ? (night.ratings.get(person) ?? null) : null
          const line = lineOf(night, e, date, source, rating)
          lines.push(line)
          added.push(line)
        }
      if (lines.length === old.length && added.length === 0) continue
      yield* writeHistory(person, lines)
      yield* syncEpisodes(db, person)
      const had = new Map(old.map((line) => [line.episode, line]))
      due.set(person, {
        history: added.filter((line) => !had.has(line.episode)),
        ratings: added.filter(
          (line) =>
            line.rating !== null &&
            had.get(line.episode)?.rating !== line.rating,
        ),
      })
    }
    return { marked, due }
  })

/** The episodes the Contar of a Sessão offers (#523), for each Série de TV
 * of `shows` (by default, its Recomendação's and the chosen one), with the
 * episode the night starts at for `attendees` (by default, its
 * Presentes'). The Sessão's own marks do not count, so a correction starts
 * where the first Contar did. */
export const feedbackEpisodes = (input: {
  readonly session: string
  readonly shows?: readonly string[]
  readonly attendees?: readonly string[]
}): Effect.Effect<
  { readonly shows: Readonly<Record<string, ShowEpisodes>> },
  EngineError | SqliteError,
  EngineServices
> =>
  Effect.gen(function* () {
    const { frontmatter } = yield* readSession(input.session)
    const listed = (key: string, field: string) => {
      const value = frontmatter.get(key)
      return isSequence(value)
        ? value.map((v) =>
            pyStrValue(isMapping(v) ? (v.get(field) ?? null) : v),
          )
        : []
    }
    const chosen = frontmatter.get('chosen')
    const shows = input.shows ?? [
      ...listed('recommendation', 'id'),
      ...(pyTruthy(chosen) ? [pyStrValue(chosen ?? null)] : []),
    ]
    const attendees = input.attendees ?? listed('attendees', '')
    const sqlite = yield* Sqlite
    return {
      shows: yield* sqlite.read((db) =>
        episodesToTell(db, input.session, shows, attendees),
      ),
    }
  })
