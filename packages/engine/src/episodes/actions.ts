import { defaultNameSql } from '../catalog/title-names.ts'
import { targetLabel } from '../people/facts.ts'
import { stillAiring } from '../catalog/episode-calendar.ts'
import { Effect } from 'effect'
import { SERVICE_NAMES } from '../sources/service-ids.ts'
import type { Transport } from '../sources/Source.ts'
import {
  alsoFrom,
  type WatchedEpisode,
  episodeLines,
  readHistory,
  undoWatch,
  ratingOnMark,
  replacedRating,
  receiptsFor,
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
import {
  onlineRating,
  finderSource,
  restoreProgress,
  type Person,
} from '../people/Person.ts'
import {
  readPersonBySlug,
  resolvePerson,
  savePerson,
} from '../people/people.ts'
import { engineError } from '../runtime/EngineError.ts'
import { numOrNull, text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type Row } from '../sqlite/Sqlite.ts'
import {
  type EpisodeAirDate,
  episodeAirDates,
  episodeNameSql,
  labelOfEpisode,
} from '../catalog/episode-names.ts'
import {
  type SecondTitle,
  titlesSql,
  secondOf,
  namesOf,
} from '../catalog/title.ts'
import { placeholdersIn, seasonsIn } from '../catalog/placeholder-seasons.ts'
import { currentEpisodes } from './move.ts'
import { sendEpisodesToTrakt } from './trakt.ts'
import { titleKindOf, titleKindSql } from '../catalog/title-kind.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'

// Progress follows the furthest numbered episode, excluding specials and unaired pilots.

/** An Episódio of the Catalog. */
export interface EpisodeJson extends EpisodeAirDate {
  readonly episodeKind?: 'canon' | 'filler' | 'mixed'
  readonly skipFiller?: true
  readonly hidden?: true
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
export interface FinishedShow extends SecondTitle {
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
function absoluteEpisodeNumber() {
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

/** `ordered` with the number of each one in the whole show (#4189). One the IMDb lists twice under a number counts once. */
export function withAbsolute<T extends EpisodeJson>(ordered: readonly T[]) {
  const absolute = absoluteEpisodeNumber()
  return ordered.map((episode) => ({ ...episode, absolute: absolute(episode) }))
}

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
  const titles = yield* namesOf(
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
      next = episodes.find((e, i) =>
        followsEpisode(e, i, at, skipFiller?.includes(show)),
      )
    const named = titles.get(show)
    if (named === undefined) continue
    const base = { show, ...named, last, watched: count, date }
    if (next) shows.push({ ...base, next: hideSpoilers ? covered(next) : next })
    else finished.push(base)
  }
  return { shows, finished }
})

/** Her `progress`, and apart the shows on air whose last episode so far she watched: neither in progress nor finished. */
export const progressNow = (input: {
  readonly person: string
  readonly home?: boolean
}) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(input.person)
    const stopped = yield* readShowStates(person.slug)
    const result = yield* (yield* Sqlite).read((db) =>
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
            ({ show }) =>
              !stopped.some((mark) => same(mark.show, show)) &&
              (!input.home ||
                !person.hiddenProgress?.includes(db.releases().shown(show))),
          ),
          finished,
        }
      }),
    )
    const active = yield* stillAiring(result.finished.map(({ show }) => show))
    const [finished, caughtUp] = [false, true].map((onAir) =>
      result.finished.filter(({ show }) => active.has(show) === onAir),
    ) as [FinishedShow[], FinishedShow[]]
    return {
      progress: { ...result, finished } satisfies ProgressResult,
      caughtUp,
    }
  })

/** Her shows in progress, each with the next episode. One she paused or left is not (#4190). */
export const progress = (input: {
  readonly person: string
  readonly home?: boolean
}) => Effect.map(progressNow(input), (now) => now.progress)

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
        ...secondOf(first, 'title'),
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
        // Ratings without a watch stay visible here, outside episodios_vistos and progress.
        const ratingsOnly = (yield* readHistory(person)).filter(
          (line) => line.ratingOnly,
        )
        const rows = yield* connection.all(
          `WITH marks AS (
             SELECT serie_id, episodio_id, data, sem_data, fonte, nota FROM episodios_vistos WHERE pessoa = ?
             UNION ALL
             SELECT shown_title(value ->> 'show'), value ->> 'episode', value ->> 'date', 1,
                    value ->> 'source', value ->> 'rating' FROM json_each(?)
           )
           SELECT v.serie_id, v.episodio_id, v.data, v.sem_data, v.fonte, v.nota,
                  e.temporada, e.numero, ${episodeNameSql('e')} AS episode_title, ${titlesSql('f', 'title')}
           FROM marks v
           LEFT JOIN episodios e ON e.id = v.episodio_id
           LEFT JOIN filmes f ON f.id = v.serie_id
           ORDER BY title, v.serie_id, e.temporada, e.numero, v.episodio_id`,
          person,
          JSON.stringify(ratingsOnly),
        )
        // Keep the latest rating per series, preferring an explicit Nota.
        const ratings = yield* connection.all(
          `SELECT filme_id, fato_id, nota FROM notas
           WHERE pessoa = ? AND filme_id IN (SELECT value FROM json_each(?))
           ORDER BY fato_id LIKE 'notas_de_episodios:%' DESC, data, fato_id`,
          person,
          JSON.stringify([
            ...new Set(rows.map((row) => text(row, 'serie_id'))),
          ]),
        )
        return groupEpisodeHistory(rows, ratings)
      }),
    )
  })

export interface NumberedEpisode extends EpisodeJson {
  /** Only on an anime: its number in the whole show, without the specials
   * (#4189). */
  readonly absolute?: number
}

export interface ShowEpisodesResult extends SecondTitle {
  readonly show: string
  readonly title: string
  /** In watching order: seasons from 1, numbered (#520's marking sheet). */
  readonly episodes: readonly NumberedEpisode[]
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

const viewersOf = (viewer?: EpisodeViewer) =>
  !viewer ? [] : 'person' in viewer ? [viewer.person] : viewer.attendees

/** An explicit reveal lasts one read. A shared screen respects every viewer who opted in. */
export const episodeVisibility = Effect.fnUntraced(function* (
  db: Connection,
  shows: readonly string[],
  viewer?: EpisodeViewer,
) {
  const people = viewersOf(viewer)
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
export const showEpisodes = Effect.fnUntraced(function* (input: {
  readonly show: string
  /** Who it is for: a season to come that one of them marked is there. */
  readonly viewer?: EpisodeViewer
  /** With the air date of each. */
  readonly airDates?: boolean
  /** The placeholders too, each saying so, to find one by its id. */
  readonly whole?: boolean
}) {
  const { show, viewer, whole } = input
  const catalog = yield* (yield* Sqlite).read((db) =>
    Effect.gen(function* () {
      const named = yield* showTitle(db, show)
      const all = (yield* markedCatalog(db, [show], viewersOf(viewer)))(show)
      const ordered = whole ? all : all.filter(isShown)
      const row = yield* db.get(
        `SELECT ${titleKindSql('filmes')} FROM filmes WHERE id = ?`,
        show,
      )
      const episodes: readonly NumberedEpisode[] = titleKindOf(row).anime
        ? withAbsolute(ordered)
        : ordered
      const visible = yield* episodeVisibility(db, [show], viewer)
      return {
        show,
        ...named,
        episodes: episodes.map(visible),
      } satisfies ShowEpisodesResult
    }),
  )
  if (!input.airDates) return catalog
  const seasons = new Set(catalog.episodes.flatMap((e) => e.season ?? []))
  const dated = yield* episodeAirDates(show, [...seasons])
  return { ...catalog, episodes: catalog.episodes.map(dated) }
})

export interface MarkEpisodesInput extends WrittenBy {
  /** Explicit tracking in Para ver finishes only the selected playback positions. */
  readonly finishPlayback?: boolean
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

/** The show's name for who made no choice (#4187): what is written down, or
 * compared with what a Fonte says. */
export const defaultShowTitle = (db: Connection, show: string) =>
  Effect.flatMap(
    db.get(
      `SELECT ${defaultNameSql('filmes')} AS titulo FROM filmes WHERE id = ? AND kind = 'show'`,
      show,
    ),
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

export const showTitle = Effect.fnUntraced(function* (
  db: Connection,
  show: string,
) {
  const row = yield* db.get(
    `SELECT ${titlesSql('filmes')} FROM filmes WHERE id = ? AND kind = 'show'`,
    show,
  )
  if (!row)
    return yield* engineError(
      'unknown_target',
      `'${show}' não é uma Série de TV do Catálogo`,
    )
  return { title: text(row, 'titulo'), ...secondOf(row) }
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
const chosen = (
  db: Connection,
  slug: string,
  input: MarkEpisodesInput,
  skipFiller = false,
) =>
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
    return (
      range?.filter(
        (e) =>
          e.episode === end.episode ||
          !skipFiller ||
          e.episodeKind !== 'filler',
      ) ?? [end]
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
    if (at === undefined || lines[at]!.ratingOnly) {
      line = {
        ...entry,
        ...ratingOnMark(at === undefined ? undefined : lines[at], rating),
        ...(rating !== null && at !== undefined && { ratedOn: entry.date }),
        episode: e.episode,
        episodeLabel: labelOfEpisode(e),
      }
      if (at === undefined) held.add(line)
      else lines[at] = line
      marked.push(e)
      history.push(line)
    } else {
      already.push(e)
      const before = alsoFrom(lines[at]!, entry.source)
      lines[at] = before
      if (!changesRating(before, rating)) continue
      line = {
        ...before,
        ratedOn: entry.date,
        replacedRating: replacedRating(before),
        rating,
        ratingService:
          before.ratingService ||
          before.source.startsWith(SERVICE_NAMES.trakt + ' de ')
            ? 'finder'
            : undefined,
      }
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

function finishPositions(
  person: Person,
  show: string,
  episodes: readonly EpisodeJson[],
) {
  const ids = new Set(episodes.map((e) => e.episode))
  const positions = person.playbackPositions
  if (!positions?.some((p) => p.film === show)) return person
  const playbackPositions = positions.map((point) => {
    if (point.film !== show) return point
    const places = point.places?.map((place) =>
      ids.has(place.episode) ? { ...place, position: 0 } : place,
    )
    if (!point.episode || !ids.has(point.episode)) return { ...point, places }
    return {
      ...point,
      places,
      completed: true,
      position: 0,
      revision: point.revision + 1,
    }
  })
  return { ...person, playbackPositions }
}

const writeMarking = (input: MarkEpisodesInput) =>
  writePerson(input, `episódios ${input.person}: ${input.show}`, (maybeDb) =>
    Effect.gen(function* () {
      const db = yield* required(maybeDb)
      const person = yield* resolvePerson(input.person)
      yield* showTitle(db, input.show)
      const showLabel = yield* targetLabel(db, input.show)
      const episodes = yield* chosen(
        db,
        person.slug,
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
      const active = history.length
        ? restoreProgress(person, db.releases().shown(show))
        : person
      const tracked =
        input.finishPlayback && !prior
          ? finishPositions(active, show, episodes)
          : active
      if (rated?.source === finderSource)
        yield* savePerson(yield* onlineRating(tracked, rated.episode))
      else if (tracked !== person) yield* savePerson(tracked)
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
      const allowed = new Set(
        by.receipt
          ? ((yield* receiptsFor(person.slug)).entries[by.receipt] ?? [])
          : episodes,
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
        yield* saveHistory(
          db,
          person.slug,
          history.flatMap((h) => (gone.has(h.episode) ? undoWatch(h) : [h])),
        )
      }
      return { person: person.slug, removed }
    }),
  )
