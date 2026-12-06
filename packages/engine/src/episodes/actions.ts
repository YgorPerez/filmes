// What a Pessoa does with her episode history (#513): mark the episodes of
// a Série de TV she watched (one, a list, or everything up to one), unmark
// one, and read her Progresso [progress]. A write goes through `DataStore`
// like a Pessoa's: her history file, the sync of her rows and one commit.
//
// Progresso: the furthest watched episode by (season, number), season 0
// (the specials) and unnumbered episodes left out, and the episode after it
// in `episodios`. A show with no next episode is finished; one with only
// specials watched has not started. Neither is in progress.

import { Effect } from 'effect'
import { pyReprStr } from '../compat/text.ts'
import {
  dateOf,
  invalidUsage,
  required,
  sourceOf,
  writePerson,
  type PersonServices,
  type PersonWriteError,
  type WrittenBy,
} from '../people/actions.ts'
import { resolvePerson } from '../people/people.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import type { Transport } from '../sources/Source.ts'
import { num, numOrNull, text } from '../sqlite/row.ts'
import {
  Sqlite,
  type Connection,
  type Row,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { syncEpisodes } from './facts.ts'
import { readHistory, writeHistory, type WatchedEpisode } from './history.ts'
import { sendEpisodesToTrakt, type EpisodesDue } from './trakt.ts'

/** An Episódio of the Catalog. */
export interface EpisodeJson {
  readonly episode: string
  readonly season: number | null
  readonly number: number | null
  /** "T1E2", or null when the IMDb has no season or number. */
  readonly code: string | null
  readonly title: string
}

/** A show in progress. */
export interface ShowProgress {
  readonly show: string
  readonly title: string
  readonly last: EpisodeJson
  readonly next: EpisodeJson
  /** Episodes she watched, specials included. */
  readonly watched: number
  /** Her latest episode's date. */
  readonly date: string
}

export interface ProgressResult {
  readonly person: string
  /** Her shows in progress, the latest watched first. */
  readonly shows: readonly ShowProgress[]
}

const codeOf = (season: number | null, number: number | null) =>
  season === null || number === null ? null : `T${season}E${number}`

export const episodeJson = (row: Row): EpisodeJson => {
  const season = numOrNull(row, 'temporada')
  const number = numOrNull(row, 'numero')
  return {
    episode: text(row, 'id'),
    season,
    number,
    code: codeOf(season, number),
    title: text(row, 'titulo'),
  }
}

/** The show's episodes in watching order: seasons from 1, numbered. */
const showEpisodes = (db: Connection, show: string) =>
  Effect.map(
    db.all(
      `SELECT id, temporada, numero, titulo FROM episodios
       WHERE serie_id = ? AND temporada > 0 AND numero IS NOT NULL
       ORDER BY temporada, numero, id`,
      show,
    ),
    (rows) => rows.map(episodeJson),
  )

const showProgress = (db: Connection, slug: string, row: Row) =>
  Effect.gen(function* () {
    const show = text(row, 'serie_id')
    const seen = new Set(
      (yield* db.all(
        'SELECT episodio_id FROM episodios_vistos WHERE pessoa = ? AND serie_id = ?',
        slug,
        show,
      )).map((r) => text(r, 'episodio_id')),
    )
    const episodes = yield* showEpisodes(db, show)
    const at = episodes.findLastIndex((e) => seen.has(e.episode))
    const last = episodes[at]
    const next = episodes[at + 1]
    if (at === -1 || last === undefined || next === undefined) return []
    return [
      {
        show,
        title: text(row, 'titulo'),
        last,
        next,
        watched: num(row, 'vistos'),
        date: text(row, 'data'),
      } satisfies ShowProgress,
    ]
  })

const progressIn = (db: Connection, slug: string) =>
  Effect.gen(function* () {
    const rows = yield* db.all(
      `SELECT v.serie_id, f.titulo, count(*) AS vistos, max(v.data) AS data
       FROM episodios_vistos v JOIN filmes f ON f.id = v.serie_id
       WHERE v.pessoa = ? GROUP BY v.serie_id ORDER BY data DESC, v.serie_id`,
      slug,
    )
    const shows = yield* Effect.forEach(rows, (row) =>
      showProgress(db, slug, row),
    )
    return shows.flat()
  })

/** Her shows in progress, each with the next episode. */
export const progress = (input: {
  readonly person: string
}): Effect.Effect<ProgressResult, EngineError | SqliteError, PersonServices> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const shows = yield* (yield* Sqlite).read((db) =>
      progressIn(db, person.slug),
    )
    return { person: person.slug, shows }
  })

export interface MarkEpisodesInput extends WrittenBy {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  /** The Série de TV (tt...). */
  readonly show: string
  /** Marks every episode up to this one, in watching order. */
  readonly upTo?: string
  /** Or these episodes. */
  readonly episodes?: readonly string[]
  /** YYYY-MM-DD; without it, the episodes are marked "sem data". */
  readonly date?: string
  /** Her episode rating, 1 to 10; only when one episode is marked. */
  readonly rating?: number
  readonly source?: string
}

export interface MarkEpisodesResult {
  readonly person: string
  readonly show: string
  /** The episodes marked now. */
  readonly marked: readonly EpisodeJson[]
  /** The ones she had already marked (a rating given still updates). */
  readonly already: readonly EpisodeJson[]
  /** The show's progress after the marking; null when finished or not
   * started. */
  readonly progress: ShowProgress | null
}

const showTitle = (db: Connection, show: string) =>
  Effect.flatMap(
    db.get("SELECT titulo FROM filmes WHERE id = ? AND kind = 'show'", show),
    (row) =>
      row === undefined
        ? Effect.fail(
            engineError(
              'unknown_target',
              `'${show}' não é uma Série de TV do Catálogo`,
            ),
          )
        : Effect.succeed(text(row, 'titulo')),
  )

const allEpisodes = (db: Connection, show: string) =>
  Effect.map(
    db.all(
      'SELECT id, temporada, numero, titulo FROM episodios WHERE serie_id = ?',
      show,
    ),
    (rows) => new Map(rows.map((r) => [text(r, 'id'), episodeJson(r)])),
  )

/** The episodes the input names, in watching order for `upTo`. */
const chosen = (db: Connection, input: MarkEpisodesInput) =>
  Effect.gen(function* () {
    const known = yield* allEpisodes(db, input.show)
    const find = (id: string) => {
      const found = known.get(id)
      return found === undefined
        ? Effect.fail(
            invalidUsage(`${pyReprStr(id)} não é um episódio de ${input.show}`),
          )
        : Effect.succeed(found)
    }
    if ((input.upTo === undefined) === (input.episodes === undefined))
      return yield* invalidUsage('diga upTo ou episodes, um dos dois')
    if (input.episodes !== undefined) {
      if (input.episodes.length === 0)
        return yield* invalidUsage('episodes não pode ser vazio')
      return yield* Effect.forEach([...new Set(input.episodes)], find)
    }
    const end = yield* find(input.upTo!)
    const ordered = yield* showEpisodes(db, input.show)
    const at = ordered.findIndex((e) => e.episode === end.episode)
    return at === -1 ? [end] : ordered.slice(0, at + 1)
  })

const ratingOf = (rating: number | undefined, count: number) => {
  if (rating === undefined) return Effect.succeed(null)
  if (count !== 1)
    return Effect.fail(invalidUsage('a nota vale para um episódio só'))
  if (!Number.isInteger(rating) || rating < 1 || rating > 10)
    return Effect.fail(
      invalidUsage(`nota do episódio de 1 a 10: ${String(rating)}`),
    )
  return Effect.succeed(rating)
}

/** Marks the episodes as watched by the Pessoa, then sends what is new to
 * her Trakt (#533). */
export const markEpisodes = (
  input: MarkEpisodesInput,
): Effect.Effect<
  MarkEpisodesResult,
  PersonWriteError,
  PersonServices | Transport
> =>
  Effect.gen(function* () {
    const { result, person, due } = yield* writeMarking(input)
    const warnings = yield* sendEpisodesToTrakt(person, due)
    return warnings.length > 0 ? { ...result, warnings } : result
  })

const writeMarking = (input: MarkEpisodesInput) =>
  writePerson(input, `episódios ${input.person}: ${input.show}`, (maybeDb) =>
    Effect.gen(function* () {
      const db = yield* required(maybeDb)
      const person = yield* resolvePerson(input.person)
      const showLabel = yield* showTitle(db, input.show)
      const episodes = yield* chosen(db, input)
      const rating = yield* ratingOf(input.rating, episodes.length)
      const source = yield* sourceOf(input.source ?? 'conversa com o Dono')
      const date = yield* dateOf(input.date)
      const lines = [...(yield* readHistory(person.slug))]
      const marked: EpisodeJson[] = []
      const already: EpisodeJson[] = []
      const history: WatchedEpisode[] = []
      const ratings: WatchedEpisode[] = []
      for (const e of episodes) {
        const at = lines.findIndex((h) => h.episode === e.episode)
        const line: WatchedEpisode = {
          date,
          undated: input.date === undefined,
          source,
          show: input.show,
          showLabel,
          episode: e.episode,
          episodeLabel: e.code === null ? e.title : `${e.code} ${e.title}`,
          rating,
        }
        if (at === -1) {
          lines.push(line)
          marked.push(e)
          history.push(line)
          if (rating !== null) ratings.push(line)
          continue
        }
        already.push(e)
        const before = lines[at]!
        if (rating === null || before.rating === rating) continue
        lines[at] = { ...before, rating }
        ratings.push(lines[at]!)
      }
      yield* writeHistory(person.slug, lines)
      yield* syncEpisodes(db, person.slug)
      const shows = yield* progressIn(db, person.slug)
      const result: MarkEpisodesResult = {
        person: person.slug,
        show: input.show,
        marked,
        already,
        progress: shows.find((s) => s.show === input.show) ?? null,
      }
      const due: EpisodesDue = { history, ratings }
      return { result, person, due }
    }),
  )

export interface UnmarkEpisodeInput extends WrittenBy {
  readonly person: string
  /** The episode (tt...). */
  readonly episode: string
}

export interface UnmarkEpisodeResult {
  readonly person: string
  readonly episode: string
  /** It was marked. */
  readonly removed: boolean
}

/** Takes the episode out of her history. */
export const unmarkEpisode = (
  input: UnmarkEpisodeInput,
): Effect.Effect<UnmarkEpisodeResult, PersonWriteError, PersonServices> =>
  writePerson(
    input,
    `episódios ${input.person}: desmarcar ${input.episode}`,
    (maybeDb) =>
      Effect.gen(function* () {
        const db = yield* required(maybeDb)
        const person = yield* resolvePerson(input.person)
        const history = yield* readHistory(person.slug)
        const rest = history.filter((h) => h.episode !== input.episode)
        const removed = rest.length !== history.length
        if (removed) {
          yield* writeHistory(person.slug, rest)
          yield* syncEpisodes(db, person.slug)
        }
        return { person: person.slug, episode: input.episode, removed }
      }),
  )
