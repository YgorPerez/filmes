import { DataStore } from '../data/DataStore.ts'
import { Effect } from 'effect'
import type { Transport } from '../sources/Source.ts'
import {
  type WatchedEpisode,
  episodeLines,
  syncEpisodes,
  readHistory,
  writeHistory,
  ratingOnMark,
  rerated,
  withoutWatch,
} from './facts.ts'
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
import { onlineRating, finderSource } from '../people/Person.ts'
import { resolvePerson, savePerson } from '../people/people.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import {
  Sqlite,
  type Connection,
  type Row,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import {
  type EpisodeAirDate,
  episodeCalendar,
  episodeNameSql,
  labelOfEpisode,
} from '../catalog/episode-names.ts'
import {
  placeholdersIn,
  seasonsIn,
  type PlaceholderServices,
} from '../catalog/placeholder-seasons.ts'
import { currentEpisodes } from './move.ts'
import { sendEpisodesToTrakt } from './trakt.ts'
import { displayTitleSql, displayTitlesOf } from '../catalog/title.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'

// Progress follows the furthest numbered episode, excluding specials and unaired pilots.

/** An Episódio of the Catalog. */
export interface EpisodeJson extends EpisodeAirDate {
  readonly episode: string
  readonly season: number | null
  readonly number: number | null
  /** "T1E2", or null when the IMDb has no season or number. */
  readonly code: string | null
  readonly title: string
  /** It only stands for a season to come (#4950): `showEpisodes` gives it to
   * who asks for the `whole` show. */
  readonly placeholder?: true
}

export interface ShowProgress extends FinishedShow {
  readonly next: EpisodeJson
}
export interface FinishedShow {
  readonly show: string
  readonly title: string
  readonly last: EpisodeJson
  readonly watched: number
  readonly date: string
}

export interface ProgressResult {
  readonly person: string
  /** Her shows in progress, the latest watched first. */
  readonly shows: readonly ShowProgress[]
  /** The shows she finished, the latest watched first (#520). */
  readonly finished: readonly FinishedShow[]
}

const codeOf = (season: number | null, number: number | null) =>
  season === null || number === null ? null : `T${season}E${number}`

const episodeJson = (row: Row): EpisodeJson => {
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

/** One catalogue read per shelf, the placeholders of seasons to come
 * included: what finds an Episódio by its id. Episode zero and season zero are specials. */
const episodeCatalog = Effect.fnUntraced(function* (
  db: Connection,
  shows: string[],
) {
  const rows = yield* db.all(
    `SELECT serie_id, id, temporada, numero, ${episodeNameSql('episodios')} AS titulo FROM episodios
     WHERE serie_id IN (SELECT value FROM json_each(?)) AND temporada > 0 AND numero > 0
     ORDER BY serie_id, temporada, numero, id`,
    JSON.stringify(shows),
  )
  const grouped = Map.groupBy(rows, (row) => text(row, 'serie_id'))
  return (show: string) => (grouped.get(show) ?? []).map(episodeJson)
})

/** `episodeCatalog` with what is only a placeholder marked (#4950), unless
 * one of `people` marked it as watched. */
export const markedCatalog = Effect.fnUntraced(function* (
  db: Connection,
  shows: string[],
  people: readonly string[],
) {
  const read = yield* episodeCatalog(db, shows)
  const lists = new Map(shows.map((show) => [show, read(show)]))
  const hidden = yield* placeholdersIn(
    db,
    new Map([...lists].map(([show, list]) => [show, seasonsIn(list)])),
    people,
  )
  return (show: string) =>
    (lists.get(show) ?? []).map((e): EpisodeJson =>
      hidden.has(e.episode) ? { ...e, placeholder: true } : e,
    )
})

export const isShown = (e: EpisodeJson) => !e.placeholder

/** What a screen lists of each show for `people`, and where a Progresso
 * goes on: `episodeCatalog` without the placeholders. */
const shownCatalog = (
  db: Connection,
  shows: string[],
  people: readonly string[],
) =>
  Effect.map(
    markedCatalog(db, shows, people),
    (read) => (show: string) => read(show).filter(isShown),
  )

/** `shownCatalog` of one show. */
export const shownEpisodes = (
  db: Connection,
  show: string,
  people: readonly string[],
) => Effect.map(shownCatalog(db, [show], people), (read) => read(show))

/** The shown Episódios up to `end`, which counts even as a placeholder;
 * undefined when it is not a numbered one of the show. */
export const episodesUpTo = Effect.fnUntraced(function* (
  db: Connection,
  show: string,
  end: string,
  people: readonly string[],
) {
  const all = (yield* markedCatalog(db, [show], people))(show)
  const at = all.findIndex((e) => e.episode === end)
  if (at < 0) return undefined
  return all.slice(0, at + 1).filter((e) => isShown(e) || e.episode === end)
})

export const orderedEpisodes = (db: Connection, show: string) =>
  Effect.map(episodeCatalog(db, [show]), (read) => read(show))

/** The release (#3377) her Progresso of a show is in: the one of her latest episode, and of those of the same day the one
 * she has more of. */
const releaseWatched = (marks: readonly Row[]) => {
  const rank = (rows: readonly Row[]) =>
    `${rows.map((row) => text(row, 'data')).reduce((a, b) => (a > b ? a : b))} ${String(rows.length).padStart(6, '0')}`
  return [...Map.groupBy(marks, (row) => text(row, 'lancamento'))].reduce(
    (a, b) => (rank(b[1]) > rank(a[1]) ? b : a),
  )[0]
}

/** Her Progresso in each show, once for a work the IMDb lists twice, in the release she watches; `within` asks for it in
 * that release instead. An episode of one release counts in the other when their match is certain. */
const progressIn = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
  within?: string,
) {
  const { episodeIds, shown, shownEpisode } = db.releases()
  const marks = yield* db.all(
    `SELECT v.serie_id, COALESCE(e.serie_id, v.serie_id) AS lancamento, v.episodio_id, v.data
     FROM episodios_vistos v LEFT JOIN episodios e ON e.id = v.episodio_id
     WHERE v.pessoa = ?`,
    slug,
  )
  const watched = [...Map.groupBy(marks, (row) => text(row, 'serie_id'))].map(
    ([work, rows]) => ({
      show:
        within !== undefined && shown(within) === work
          ? within
          : releaseWatched(rows),
      seen: new Set(
        rows.flatMap((row) => episodeIds(text(row, 'episodio_id'))),
      ),
      count: new Set(rows.map((row) => shownEpisode(text(row, 'episodio_id'))))
        .size,
      date: rows
        .map((row) => text(row, 'data'))
        .reduce((a, b) => (a > b ? a : b)),
    }),
  )
  const titles = yield* displayTitlesOf(
    db,
    watched.map((w) => w.show),
  )
  const catalog = yield* shownCatalog(
    db,
    watched.map((w) => w.show),
    [slug],
  )
  const shows: ShowProgress[] = []
  const finished: FinishedShow[] = []
  for (const { show, seen, count, date } of watched.toSorted(
    (a, b) => b.date.localeCompare(a.date) || a.show.localeCompare(b.show),
  )) {
    const episodes = catalog(show)
    const at = episodes.findLastIndex((e) => seen.has(e.episode))
    if (at < 0) continue
    const last = episodes[at],
      next = episodes[at + 1]
    const title = titles.get(show)
    if (title === undefined) continue
    const base = { show, title, last, watched: count, date }
    if (next) shows.push({ ...base, next })
    else finished.push(base)
  }
  return { shows, finished }
})

/** Her shows in progress, each with the next episode. */
export const progress = (input: {
  readonly person: string
}): Effect.Effect<
  ProgressResult,
  EngineError | SqliteError,
  PersonServices | PlaceholderServices
> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const read = yield* (yield* Sqlite).read((db) =>
      progressIn(db, person.slug),
    )
    return { person: person.slug, ...read }
  })

const editableEpisode = (source: string) =>
  source === finderSource || source === 'conversa com o Dono'

function groupEpisodeHistory(rows: readonly Row[], ratings: readonly Row[]) {
  const values = new Map(ratings.map((row) => [text(row, 'filme_id'), row]))
  return Array.from(
    Map.groupBy(rows, (r) => text(r, 'serie_id')),
    ([show, marks]) => {
      const first = marks[0]
      const rating = values.get(show)
      const value = rating && numOrNull(rating, 'nota')
      return {
        show,
        title: String(first.title ?? show),
        rating: value == null ? null : value * 2,
        derived:
          !!rating && text(rating, 'fato_id').startsWith('notas_de_episodios:'),
        seasons: Array.from(
          Map.groupBy(marks, (r) => numOrNull(r, 'temporada')),
          ([season, entries]) => ({
            season,
            episodes: entries.map((r) => {
              const source = text(r, 'fonte')
              const episode = text(r, 'episodio_id')
              return {
                episode,
                title: String(
                  r.episode_title || (r.numero == null ? episode : ''),
                ),
                code: codeOf(season, numOrNull(r, 'numero')),
                source,
                editable: editableEpisode(source),
                date: r.sem_data ? null : text(r, 'data'),
                rating: numOrNull(r, 'nota'),
              }
            }),
          }),
        ),
      }
    },
  )
}

/** Private marks only. A missing catalog number must not hide a saved mark. */
export const episodeHistory = (person: string) =>
  Effect.gen(function* () {
    const db = yield* Sqlite
    return yield* db.read(
      Effect.fnUntraced(function* (connection: Connection) {
        const rows = yield* connection.all(
          `SELECT v.serie_id, v.episodio_id, v.data, v.sem_data, v.fonte, v.nota,
                  e.temporada, e.numero, ${episodeNameSql('e')} AS episode_title, ${displayTitleSql('f')} AS title
           FROM episodios_vistos v
           LEFT JOIN episodios e ON e.id = v.episodio_id
           LEFT JOIN filmes f ON f.id = v.serie_id
           WHERE v.pessoa = ? ORDER BY title, v.serie_id, e.temporada, e.numero, v.episodio_id`,
          person,
        )
        // Keep the latest rating per series, preferring an explicit Nota.
        const ratings = yield* connection.all(
          `SELECT filme_id, fato_id, nota FROM notas
           WHERE pessoa = ? AND filme_id IN (SELECT serie_id FROM episodios_vistos WHERE pessoa = ?)
           ORDER BY fato_id LIKE 'notas_de_episodios:%' DESC, data, fato_id`,
          person,
          person,
        )
        return groupEpisodeHistory(rows, ratings)
      }),
    )
  })

export interface ShowEpisodesResult {
  readonly show: string
  readonly title: string
  /** In watching order: seasons from 1, numbered (#520's marking sheet). */
  readonly episodes: readonly EpisodeJson[]
}

/** The episodes of a Série de TV, the ones a Pessoa marks one after the
 * other. */
export const showEpisodes = Effect.fnUntraced(function* (input: {
  readonly show: string
  /** With the air date of each. */
  readonly airDates?: boolean
  /** Who it is for: a season to come that one of them marked is there. */
  readonly people?: readonly string[]
  /** The placeholders too, each saying so, to find one by its id. */
  readonly whole?: boolean
}) {
  const { show, people = [], whole } = input
  const catalog = yield* (yield* Sqlite).read((db) =>
    Effect.gen(function* () {
      const title = yield* showTitle(db, show)
      const all = (yield* markedCatalog(db, [show], people))(show)
      return { show, title, episodes: whole ? all : all.filter(isShown) }
    }),
  )
  if (!input.airDates) return catalog
  const seasons = new Set(catalog.episodes.flatMap((e) => e.season ?? []))
  const dated = yield* episodeCalendar(show, [...seasons])
  return { ...catalog, episodes: catalog.episodes.map(dated) }
})

export interface MarkEpisodesInput extends WrittenBy {
  /** Opaque digest of the authorized actor, target and client operation. */
  readonly receipt?: string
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

const showTitle = Effect.fnUntraced(function* (db: Connection, show: string) {
  const row = yield* db.get(
    `SELECT ${displayTitleSql('filmes')} AS titulo FROM filmes WHERE id = ? AND kind = 'show'`,
    show,
  )
  if (!row)
    return yield* engineError(
      'unknown_target',
      `'${show}' não é uma Série de TV do Catálogo`,
    )
  return text(row, 'titulo')
})

const allEpisodes = (db: Connection, show: string) =>
  Effect.map(
    db.all(
      `SELECT id, temporada, numero, ${episodeNameSql('episodios')} AS titulo FROM episodios WHERE serie_id = ?`,
      show,
    ),
    (rows) => new Map(rows.map((r) => [text(r, 'id'), episodeJson(r)])),
  )

/** The episodes the input names, in watching order for `upTo`. */
const chosen = (db: Connection, slug: string, input: MarkEpisodesInput) =>
  Effect.gen(function* () {
    const all = yield* allEpisodes(db, input.show)
    const current = yield* currentEpisodes(
      db,
      input.episodes ?? [input.upTo ?? ''],
    )
    const find = (id: string) => {
      const found = all.get(current(id))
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
      return yield* Effect.forEach(
        [...new Set(input.episodes.map(current))],
        find,
      )
    }
    const end = yield* find(input.upTo!)
    const range = yield* episodesUpTo(db, input.show, end.episode, [slug])
    return range ?? [end]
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

const changesRating = (
  line: WatchedEpisode,
  rating: number | null,
): rating is number => rating !== null && rating !== line.rating

// Keep receipts in the same document transaction as history. An empty entry
// remains a completed request even after undo. Never persist device credentials.
const receiptsFor = Effect.fnUntraced(function* (slug: string) {
  const store = yield* DataStore
  const path = 'episode-receipts/' + slug + '.json'
  const raw = yield* store.read(path)
  const entries: Record<string, string[]> = raw
    ? (JSON.parse(raw) as Record<string, string[]>)
    : {}
  const save = () => store.write(path, JSON.stringify(entries) + '\n')
  return { entries, save }
})

function replayMark(episodes: readonly EpisodeJson[], prior: string[]) {
  const ids = new Set(prior)
  return {
    marked: episodes.filter((e) => ids.has(e.episode)),
    already: episodes.filter((e) => !ids.has(e.episode)),
    history: [],
    ratings: [],
  }
}

/** What a mark over a rating alone keeps of it. */
const overRating = (
  prior: WatchedEpisode,
  rating: number | null,
  date: string,
) => ({
  ...ratingOnMark(prior, rating),
  ...(rating !== null && { ratedOn: date }),
})

function addMarks(
  releases: OtherReleases,
  lines: WatchedEpisode[],
  episodes: readonly EpisodeJson[],
  rating: number | null,
  entry: Omit<WatchedEpisode, 'episode' | 'episodeLabel' | 'rating'>,
) {
  const held = episodeLines(releases, lines)
  const marked: EpisodeJson[] = []
  const already: EpisodeJson[] = []
  const history: WatchedEpisode[] = []
  const ratings: WatchedEpisode[] = []
  for (const e of episodes) {
    const at = held.at(e.episode)
    let line: WatchedEpisode
    if (at === undefined || lines[at]!.ratingOnly) {
      line = {
        ...entry,
        rating,
        ...(at !== undefined && overRating(lines[at]!, rating, entry.date)),
        episode: e.episode,
        episodeLabel: labelOfEpisode(e),
      }
      if (at === undefined) held.add(line)
      else lines[at] = line
      marked.push(e)
      history.push(line)
    } else {
      already.push(e)
      const before = lines[at]!
      if (!changesRating(before, rating)) continue
      line = rerated(before, rating, { finderOn: entry.date })
      lines[at] = line
    }
    if (rating !== null) ratings.push(line)
  }

  return { marked, already, history, ratings }
}

const markingReceipt = Effect.fnUntraced(function* (
  slug: string,
  receipt?: string,
) {
  if (receipt === undefined) return
  if (!/^[a-f0-9]{64}$/.test(receipt))
    return yield* invalidUsage('recibo inválido')
  const book = yield* receiptsFor(slug)
  return {
    prior: book.entries[receipt],
    record(marked: readonly EpisodeJson[]) {
      book.entries[receipt] = marked.map((e) => e.episode)
      return book.save()
    },
  }
})

const writeMarking = (input: MarkEpisodesInput) =>
  writePerson(input, `episódios ${input.person}: ${input.show}`, (maybeDb) =>
    Effect.gen(function* () {
      const db = yield* required(maybeDb)
      const person = yield* resolvePerson(input.person)
      const showLabel = yield* showTitle(db, input.show)
      const episodes = yield* chosen(db, person.slug, input)
      const rating = yield* ratingOf(input.rating, episodes.length)
      const source = yield* sourceOf(input.source ?? 'conversa com o Dono')
      const date = yield* dateOf(input.date)
      const lines = [...(yield* readHistory(person.slug))]
      const show = input.show
      const undated = input.date === undefined
      const receipt = yield* markingReceipt(person.slug, input.receipt)
      const prior = receipt?.prior
      const { marked, already, history, ratings } = prior
        ? replayMark(episodes, prior)
        : addMarks(db.releases(), lines, episodes, rating, {
            date,
            undated,
            source,
            show,
            showLabel,
          })
      const [rated] = ratings
      if (rated?.source === finderSource)
        yield* savePerson(yield* onlineRating(person, rated.episode))
      if (!prior) {
        if (receipt) yield* receipt.record(marked)
        yield* writeHistory(person.slug, lines)
        yield* syncEpisodes(db, person.slug)
      }
      const { shows } = yield* progressIn(db, person.slug, show)
      const progress = shows.find((s) => s.show === show) ?? null
      const result = { person: person.slug, show, marked, already, progress }
      return { result, person, due: { history, ratings } }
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
  Effect.map(
    unmarkIn(input, [input.episode], `desmarcar ${input.episode}`),
    (out) => ({
      person: out.person,
      episode: input.episode,
      removed: out.removed.length > 0,
    }),
  )

export interface UnmarkEpisodesInput extends WrittenBy {
  readonly receipt?: string
  readonly person: string
  /** The episodes (tt...), as a marking gave them: undoing it (#520). */
  readonly episodes: readonly string[]
}

export interface UnmarkEpisodesResult {
  readonly person: string
  /** The ones that were marked, in her history's order. */
  readonly removed: readonly string[]
}

/** Takes the episodes out of her history in one write. */
export const unmarkEpisodes = (
  input: UnmarkEpisodesInput,
): Effect.Effect<UnmarkEpisodesResult, PersonWriteError, PersonServices> =>
  input.episodes.length === 0
    ? invalidUsage('episodes não pode ser vazio')
    : unmarkIn(
        input,
        input.episodes,
        `desmarcar ${String(input.episodes.length)} episódios`,
      )

/** Recheck the origin in the same transaction as the correction. */
export const correctEpisode = (input: UnmarkEpisodeInput) =>
  unmarkIn(input, [input.episode], `desmarcar ${input.episode}`, true)

function revokeAdditions(
  entries: Record<string, string[]>,
  gone: ReadonlySet<string>,
) {
  let changed = false
  for (const [key, ids] of Object.entries(entries)) {
    const remaining = ids.filter((id) => !gone.has(id))
    if (remaining.length !== ids.length) {
      entries[key] = remaining
      changed = true
    }
  }
  return changed
}

const unmarkIn = (
  by: WrittenBy & { readonly person: string; readonly receipt?: string },
  asked: readonly string[],
  what: string,
  personal = false,
) =>
  writePerson(by, `episódios ${by.person}: ${what}`, (maybeDb) =>
    Effect.gen(function* () {
      const db = yield* required(maybeDb)
      const current = yield* currentEpisodes(db, asked)
      const episodes = [...new Set(asked.map(current))]
      const person = yield* resolvePerson(by.person)
      const history = yield* readHistory(person.slug)
      const book = yield* receiptsFor(person.slug)
      const allowed = new Set(
        by.receipt ? (book.entries[by.receipt] ?? []) : episodes,
      )
      const undone = episodes.filter((id) => allowed.has(id))
      // The line may be under another release's id (#3377), but not the one a receipt marked.
      const { episodeIds } = db.releases()
      const ids = new Set(by.receipt ? undone : undone.flatMap(episodeIds))
      const lines = history.filter(
        (h) =>
          !h.ratingOnly &&
          ids.has(h.episode) &&
          (!personal || editableEpisode(h.source)),
      )
      if (personal && lines.length === 0)
        return yield* invalidUsage(
          'Não é possível desmarcar este episódio aqui.',
        )
      const gone = new Set(lines.map((h) => h.episode))
      const removed = [
        ...new Set(
          lines.flatMap((h) =>
            episodeIds(h.episode).filter((id) => undone.includes(id)),
          ),
        ),
      ]
      if (removed.length > 0) {
        if (revokeAdditions(book.entries, gone)) yield* book.save()
        yield* writeHistory(
          person.slug,
          history.flatMap((h) => (gone.has(h.episode) ? withoutWatch(h) : [h])),
        )
        yield* syncEpisodes(db, person.slug)
      }
      return { person: person.slug, removed }
    }),
  )
