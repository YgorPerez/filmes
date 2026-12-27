import { DataStore } from '../data/DataStore.ts'
import { Effect } from 'effect'
import { unknownToTrakt } from '../sessions/history.ts'
import {
  ACCESS_REVOKED,
  type ServiceChange,
} from '../sources/connected-service.ts'
import { traktService } from '../sources/trakt-service.ts'
import {
  guardTraktSend,
  TraktAccess,
  traktRevokedWarning,
  type Transport,
} from '../sources/Source.ts'
import {
  type WatchedEpisode,
  episodeLines,
  readHistory,
  saveHistory,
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
import { readShowStates } from './show-states.ts'
import { onlineRating, finderSource } from '../people/Person.ts'
import {
  readPersonBySlug,
  resolvePerson,
  savePerson,
} from '../people/people.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import {
  Sqlite,
  type Connection,
  type Row,
  type SqliteError,
} from '../sqlite/Sqlite.ts'
import { episodeNameSql, labelOfEpisode } from '../catalog/episode-names.ts'
import { displayTitleSql, displayTitlesOf } from '../catalog/title.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'

// The Envio ao Trakt of episodes (#533): after a marking's commit, the episodes it added go to the history of the
// Pessoa's Trakt, and the episode ratings it gave or changed to its ratings, when she connected and consented. The
// failure rules are the Feedback's: a failure warns and the marking stays, an episode Trakt does not know is left
// out with a warning, a refused grant asks her to reconnect. Nothing is taken back.

const FAILED = 'Os episódios foram marcados. O envio ao Trakt falhou.'

/** What a marking has to send: the episodes it added, and the ones whose
 * rating it gave or changed. */
export interface EpisodesDue {
  readonly history: readonly WatchedEpisode[]
  readonly ratings: readonly WatchedEpisode[]
}

// An episode marked "sem data" was not watched on the day it was marked: Trakt places it on the episode's release
// instead.
const dayOf = (e: WatchedEpisode) => (e.undated ? null : e.date)

const titleOf = (e: WatchedEpisode) => ({
  kind: 'episode' as const,
  ids: { imdb: e.episode },
})

/** The due episodes as a connected service takes them (#4193). */
const changesOf = ({ history, ratings }: EpisodesDue): ServiceChange[] => [
  ...history.map((e) => ({
    change: 'watched' as const,
    title: titleOf(e),
    at: dayOf(e),
  })),
  ...ratings.flatMap((e) =>
    e.rating === null
      ? []
      : [
          {
            change: 'rated' as const,
            title: titleOf(e),
            rating: e.rating,
            at: dayOf(e),
          },
        ],
  ),
]

const label = (e: WatchedEpisode) => `${e.showLabel} ${e.episodeLabel}`

/** Sends what the marking added to her Trakt; returns its warnings. */
export const sendEpisodesToTrakt = (
  person: { readonly slug: string; readonly name: string },
  due: EpisodesDue,
) =>
  Effect.gen(function* () {
    const connection = yield* TraktAccess
    if (!connection) return [] as ReadonlyArray<string>
    return yield* guardTraktSend(FAILED, (warnings) =>
      Effect.gen(function* () {
        const out = yield* traktService(connection).write(
          person.slug,
          changesOf(due),
        )
        if (out === null) return warnings
        if (out === ACCESS_REVOKED) {
          warnings.push(traktRevokedWarning(person.name))
          return warnings
        }
        const all = [...due.history, ...due.ratings]
        const missing = new Set(
          out.leftOut.map(({ title }) => title.ids.imdb ?? ''),
        )
        for (const episode of missing) {
          const e = all.find((x) => x.episode === episode)
          warnings.push(unknownToTrakt(e === undefined ? episode : label(e)))
        }
        return warnings
      }),
    )
  })

// Progress follows the furthest numbered episode, excluding specials and unaired pilots.

/** An Episódio of the Catalog. */
export interface EpisodeJson {
  readonly episodeKind?: 'canon' | 'filler' | 'mixed'
  readonly skipFiller?: true
  readonly hidden?: true
  readonly episode: string
  readonly season: number | null
  readonly number: number | null
  /** "T1E2", or null when the IMDb has no season or number. */
  readonly code: string | null
  readonly title: string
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

// One IMDb number listed twice counts once, both for display and for the guide.
export function absoluteEpisodeNumber() {
  const codes = new Set<string | null>()
  return (episode: EpisodeJson) => codes.add(episode.code).size
}

/** New playback may pass a filler. Explicitly opening or resuming it never does. */
export const followsEpisode = (
  episode: EpisodeJson,
  index: number,
  after: number,
  skipFiller: boolean | undefined,
) => index > after && !(skipFiller && episode.episodeKind === 'filler')

const episodeKinds: Readonly<Record<string, EpisodeJson['episodeKind']>> = {
  C: 'canon',
  M: 'mixed',
  F: 'filler',
}

/** One catalogue read per shelf. Episode zero and season zero are specials. */
export const episodeCatalog = Effect.fnUntraced(function* (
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
  return (show: string) => {
    const episodes = (grouped.get(show) ?? []).map(episodeJson)
    const guide = db.filler[show]
    if (!guide) return episodes
    const absolute = absoluteEpisodeNumber()
    return episodes.map((episode): EpisodeJson => {
      const episodeKind = episodeKinds[guide.charAt(absolute(episode) - 1)]
      return episodeKind ? { ...episode, episodeKind } : episode
    })
  }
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
  hideSpoilers?: boolean,
  skipFiller?: readonly string[],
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
  const catalog = yield* episodeCatalog(
    db,
    watched.map((w) => w.show),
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
      next = episodes.find((e, i) =>
        followsEpisode(e, i, at, skipFiller?.includes(show)),
      )
    const title = titles.get(show)
    if (title === undefined) continue
    const base = { show, title, last, watched: count, date }
    if (next) shows.push({ ...base, next: hideSpoilers ? covered(next) : next })
    else finished.push(base)
  }
  return { shows, finished }
})

/** Her shows in progress, each with the next episode. One she paused or left is not (#4190). */
export const progress = (input: {
  readonly person: string
}): Effect.Effect<ProgressResult, EngineError | SqliteError, PersonServices> =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const stopped = yield* readShowStates(person.slug)
    return yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const { same } = db.releases()
        const { shows, finished } = yield* progressIn(
          db,
          person.slug,
          person.audioProfile?.hideSpoilers,
          person.audioProfile?.skipFiller,
        )
        return {
          person: person.slug,
          shows: shows.filter(
            ({ show }) => !stopped.some((mark) => same(mark.show, show)),
          ),
          finished,
        }
      }),
    )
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

const covered = <T extends EpisodeJson>(item: T): T => ({
  ...item,
  title: '',
  hidden: true,
})

export type EpisodeViewer = (
  | { readonly person: string }
  | { readonly attendees: readonly string[] }
) & {
  readonly reveal?: string
}

/** An explicit reveal lasts one read. A shared screen respects every viewer who opted in. */
export const episodeVisibility = Effect.fnUntraced(function* (
  db: Connection,
  shows: readonly string[],
  viewer?: EpisodeViewer,
) {
  const people = !viewer
    ? []
    : 'person' in viewer
      ? [viewer.person]
      : viewer.attendees
  const histories: Set<string>[] = []
  let skip = shows.length === 1 && people.length > 0
  for (const slug of new Set(people)) {
    const person = yield* readPersonBySlug(slug)
    skip = skip && !!person.audioProfile?.skipFiller?.includes(shows[0]!)
    if (!person.audioProfile?.hideSpoilers) continue
    const marks = yield* db.all(
      `SELECT episodio_id FROM episodios_vistos WHERE pessoa = ?
       AND serie_id IN (SELECT shown_title(value) FROM json_each(?))`,
      person.slug,
      JSON.stringify(shows),
    )
    histories.push(
      new Set(
        marks.flatMap((row) =>
          db.releases().episodeIds(text(row, 'episodio_id')),
        ),
      ),
    )
  }
  return <T extends EpisodeJson>(item: T): T => {
    if (skip && item.episodeKind === 'filler')
      item = { ...item, skipFiller: true }
    return item.episode === viewer?.reveal ||
      histories.every((seen) => seen.has(item.episode))
      ? item
      : covered(item)
  }
})

/** The episodes of a Série de TV, the ones a Pessoa marks one after the
 * other. */
export const showEpisodes = (input: {
  readonly show: string
  readonly viewer?: EpisodeViewer
}): Effect.Effect<
  ShowEpisodesResult,
  EngineError | SqliteError,
  Sqlite | DataStore
> =>
  Effect.flatMap(Sqlite, (sqlite) =>
    sqlite.read((db) =>
      Effect.gen(function* () {
        const title = yield* showTitle(db, input.show)
        const episodes = yield* orderedEpisodes(db, input.show)
        const visible = yield* episodeVisibility(db, [input.show], input.viewer)
        return { show: input.show, title, episodes: episodes.map(visible) }
      }),
    ),
  )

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

export const showTitle = Effect.fnUntraced(function* (
  db: Connection,
  show: string,
) {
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
const chosen = (db: Connection, input: MarkEpisodesInput, skipFiller = false) =>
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
    const ordered = yield* orderedEpisodes(db, input.show)
    const at = ordered.findIndex((e) => e.episode === end.episode)
    return at === -1
      ? [end]
      : ordered
          .slice(0, at + 1)
          .filter(
            (e, i) => i === at || !skipFiller || e.episodeKind !== 'filler',
          )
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

const changesRating = (line: WatchedEpisode, rating: number | null) =>
  rating !== null && rating !== line.rating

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
    if (at === undefined) {
      line = {
        ...entry,
        rating,
        episode: e.episode,
        episodeLabel: labelOfEpisode(e),
      }
      held.add(line)
      marked.push(e)
      history.push(line)
    } else {
      already.push(e)
      const before = lines[at]!
      if (!changesRating(before, rating)) continue
      line = { ...before, rating }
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
      const episodes = yield* chosen(
        db,
        input,
        person.audioProfile?.skipFiller?.includes(input.show),
      )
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
        yield* saveHistory(db, person.slug, lines)
      }
      const { shows } = yield* progressIn(
        db,
        person.slug,
        person.audioProfile?.hideSpoilers,
        person.audioProfile?.skipFiller,
        show,
      )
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
  episodes: readonly string[],
  what: string,
  personal = false,
) =>
  writePerson(by, `episódios ${by.person}: ${what}`, (maybeDb) =>
    Effect.gen(function* () {
      const db = yield* required(maybeDb)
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
        (h) => ids.has(h.episode) && (!personal || editableEpisode(h.source)),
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
        yield* saveHistory(
          db,
          person.slug,
          history.filter((h) => !gone.has(h.episode)),
        )
      }
      return { person: person.slug, removed }
    }),
  )
