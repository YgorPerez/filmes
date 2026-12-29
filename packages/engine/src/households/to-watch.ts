import { secondOf } from '../catalog/title.ts'
import type { SecondTitle } from '../catalog/title.ts'
import { Effect, Option, Schema } from 'effect'
import {
  comparePredicted,
  PAGE_COLUMNS,
  SORT_KEY,
  UNPREDICTED_KEY,
} from '../catalog/browse.ts'
import {
  storedPredictions,
  type StoredPrediction,
} from '../catalog/predicted.ts'
import { isShownSql, shownIdSql } from '../catalog/shown-entry.ts'
import { titleKindOf, type TitleKindMark } from '../catalog/title-kind.ts'
import { keepsKind, type KindSides } from '../catalog/title-word.ts'
import { progress } from '../episodes/actions.ts'
import { engineError } from '../runtime/EngineError.ts'
import { num, numOrNull, text, textOrNull } from '../sqlite/row.ts'
import { otherReleases, Sqlite, type Row } from '../sqlite/Sqlite.ts'
import { forChildren } from './child-limit.ts'
import {
  readShowStates,
  type ShowState,
  type ShowStateMark,
} from '../episodes/show-states.ts'
import { continues } from './continuing.ts'
import type { startedTitles, ProfileAsked } from './history.ts'

// Para ver [to watch] (#3539, #3682): what a Pessoa still has to watch, in one list. It joins two rules that live
// elsewhere, her current Watchlist (what she has not Já visto of it, as Explorar's `ON_WATCHLIST`) and Continuar assistindo (`startedTitles` and `continues`), and a
// title in both is a started one. It adds two things to them:
//
// - A Série de TV with an episode seen is Já vista, which takes it off the Watchlist. Here one of her list stays while
//   it has an episode to continue with, also when she took it out of Continuar assistindo.
// - A Já visto she gave since she last played a title closes it, so the mark takes the card away. One from before does
//   not: she is seeing it again.
//
// The whole list is read and ordered here, then cut: it has hundreds of titles, not a Catálogo. A cursor is a place in
// the order, not an index, so a title that leaves between two pages neither repeats nor skips another.

/** `paused` and `left` are the shows she put aside (#4190), each only there: `all` is what she still means to watch. */
export const TO_WATCH_SITUATIONS = [
  'all',
  'started',
  'list',
  'paused',
  'left',
] as const
export type ToWatchSituation = (typeof TO_WATCH_SITUATIONS)[number]

/** `recent` is the default: the latest of when she played it and when it entered her list. The others are Explorar's. */
export const TO_WATCH_SORTS = [
  'recent',
  'predicted',
  'shortest',
  'title',
] as const
export type ToWatchSort = (typeof TO_WATCH_SORTS)[number]

/** Titles a page when the request names no limit, and the most it may. */
const TO_WATCH_LIMIT = 24
const TO_WATCH_LIMIT_MAX = 60

export interface ToWatchRequest {
  /** Whose: a profile of a Casa, through its device or browser; absent, the profile in use. */
  readonly profile?: ProfileAsked
  readonly situation?: ToWatchSituation
  /** The kinds, as in Explorar: the union of the included ones minus the excluded ones. */
  readonly kinds?: KindSides
  readonly sort?: ToWatchSort
  /** 1 to 60. */
  readonly limit?: number
  /** The `next` of the page before, in the same order. */
  readonly cursor?: string
}

type Viewing = Effect.Success<ReturnType<typeof startedTitles>>
type Started = Omit<Viewing['started'][number], 'household'> & {
  readonly household?: string
}

export interface ToWatchTitle extends TitleKindMark, SecondTitle {
  /** The entry shown; of a started title, the release she plays. */
  readonly id: string
  readonly title: string
  readonly year: number | null
  readonly imdbRating: number | null
  /** Where she stopped, only on a started title. */
  readonly started?: Pick<
    Started,
    'household' | 'position' | 'lengthMs' | 'episode'
  >
  /** Only on a show she paused or left. */
  readonly state?: ShowState
  /** Under the `predicted` order, her Nota prevista. */
  readonly predicted?: { readonly value: number; readonly confidence: number }
}

export interface ToWatchPage {
  readonly titles: readonly ToWatchTitle[]
  /** How many titles there are under the filters, on every page. */
  readonly total: number
  readonly next: string | null
  /** How many shows she paused or left, under any filter; absent with none. */
  readonly aside?: number
  /** The `predicted` order before her first set is there: the page is by votes, and so are the ones after it. */
  readonly computing?: true
}

/** A place in the order: its key, the votes and the id. */
type Place = readonly [key: string | number, votes: number, id: string]

/** The orders a cursor names; `votes` is the `predicted` one while her set is computed. */
const WALKED = [...TO_WATCH_SORTS, 'votes'] as const
type Walked = (typeof WALKED)[number]

const TextKey = Schema.Struct({
  walked: Schema.Literals(['recent', 'title']),
  place: Schema.Tuple([Schema.String, Schema.Int, Schema.String]),
})
const NumberKey = Schema.Struct({
  walked: Schema.Literals(['predicted', 'shortest', 'votes']),
  place: Schema.Tuple([Schema.Finite, Schema.Int, Schema.String]),
})
const Cursor = Schema.fromJsonString(Schema.Union([TextKey, NumberKey]))
const readCursor = Schema.decodeUnknownOption(Cursor)

interface Position {
  readonly walked: Walked
  readonly place: Place
}

const invalid = (message: string) => engineError('invalid_usage', message)

const encodeCursor = (position: Position) =>
  Buffer.from(JSON.stringify(position)).toString('base64url')

/** Where the page of `sort` before this one ended; none for any other text. */
const decodeCursor = (
  cursor: string,
  sort: ToWatchSort,
): Option.Option<Position> =>
  Option.filter(
    readCursor(Buffer.from(cursor, 'base64url').toString('utf8')),
    ({ walked }) =>
      walked === sort || (walked === 'votes' && sort === 'predicted'),
  )

const byId = (a: Place, b: Place) => (a[2] < b[2] ? -1 : a[2] > b[2] ? 1 : 0)
const byKey = (a: Place, b: Place) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)

/** Each order, a total one, with Explorar's ties. */
const COMPARE: Readonly<Record<Walked, (a: Place, b: Place) => number>> = {
  recent: (a, b) => byKey(b, a) || b[1] - a[1] || byId(a, b),
  votes: (a, b) => b[1] - a[1] || byId(a, b),
  predicted: (a, b) =>
    comparePredicted(
      { key: a[0], tie: a[1], id: a[2] },
      { key: b[0], tie: b[1], id: b[2] },
    ),
  shortest: (a, b) => byKey(a, b) || byId(a, b),
  title: (a, b) => byKey(a, b) || byId(a, b),
}

/** The titles of her list and the ones she started, with what the rules and the orders read. `last_mark` is the day of
 * her latest Já visto of the title; of a series, only of one she gave the whole of it, not of its episodes nor of what an
 * import says of a series half seen. Her marks are read once, not once a title: there are thousands. */
const TITLES = `
  WITH asked AS (SELECT value AS id FROM json_each(?)),
  listed AS MATERIALIZED (
    SELECT filme_id AS id, max(data) AS day FROM watchlist WHERE pessoa = ? GROUP BY filme_id),
  marks AS MATERIALIZED (
    SELECT filme_id AS id, max(data) AS day, max(CASE WHEN fato_id LIKE 'vistos:%' THEN data END) AS whole
    FROM ja_vistos WHERE pessoa = ? GROUP BY filme_id),
  titles AS (SELECT id FROM asked UNION SELECT id FROM listed WHERE ${isShownSql('id')})
  SELECT ${PAGE_COLUMNS}, ${SORT_KEY.shortest.key} AS short_key, ${SORT_KEY.title.key} AS title_key,
    ${shownIdSql('f.id')} AS work, l.day AS listed_on, m.id IS NULL AS unseen,
    CASE WHEN f.kind = 'film' THEN m.day ELSE m.whole END AS last_mark,
    EXISTS (SELECT 1 FROM notas n WHERE n.pessoa = ? AND n.filme_id = ${shownIdSql('f.id')}) AS rated
  FROM titles t JOIN filmes f ON f.id = t.id
  LEFT JOIN listed l ON l.id = ${shownIdSql('f.id')}
  LEFT JOIN marks m ON m.id = ${shownIdSql('f.id')}`

/** Whether a Já visto of hers came after she last played, or marked, the title. */
const closed = (mark: string | null, played: string | undefined) =>
  mark !== null && played !== undefined && mark >= played

/** A title of the page, with what orders it. */
interface Entry {
  readonly id: string
  readonly row: Row
  readonly started: Started | undefined
  readonly stopped: ShowStateMark | undefined
  /** The latest of when she played it and when it entered her list, as text that sorts. */
  readonly touched: string
}

/** A day alone sorts under any instant of that day. */
const moment = (day: string, at = 0) => `${day} ${String(at).padStart(15, '0')}`

const touchedOn = (
  started: Started | undefined,
  listedOn: string | null,
): string => {
  const played = started?.stopped
  const times = [
    played ? moment(played.day, played.at) : '',
    listedOn === null ? '' : moment(listedOn),
  ]
  return times.reduce((a, b) => (a > b ? a : b))
}

const percentOf = ({ position, lengthMs }: Started) =>
  lengthMs ? Math.min(100, (position * 100) / lengthMs) : 0

const entryOf = (
  row: Row,
  started?: Started,
  stopped?: ShowStateMark,
  situation?: ToWatchSituation,
): Entry => ({
  id: text(row, 'id'),
  row,
  started,
  stopped,
  // One she put aside is as old as that.
  touched: stopped
    ? moment(stopped.date, stopped.at)
    : touchedOn(
        started,
        situation === 'started' ? null : textOrNull(row, 'listed_on'),
      ),
})

const startedEntries = (
  rows: readonly Row[],
  continuing: readonly Started[],
  lastEpisode: ReadonlyMap<string, string>,
  situation: ToWatchSituation,
) => {
  const rowOf = new Map(rows.map((row) => [text(row, 'id'), row]))
  return continuing.flatMap((title) => {
    const row = rowOf.get(title.id)
    if (!row) return []
    // A newer episode mark moves the series without replacing a partial episode.
    const day = lastEpisode.get(text(row, 'work'))
    const latest =
      day && day > (title.stopped?.day ?? '')
        ? { ...title, stopped: { day, at: 0 } }
        : title
    if (closed(textOrNull(row, 'last_mark'), latest.stopped?.day)) return []
    return [entryOf(row, latest, undefined, situation)]
  })
}

/** Whether the title is on her list and still to watch: not Já visto, or a série with an episode after `lastEpisode`,
 * the day she saw the last one of hers. */
const stillListed = (row: Row, lastEpisode: string | undefined) =>
  row.listed_on !== null &&
  text(row, 'id') === text(row, 'work') &&
  (num(row, 'unseen') === 1 ||
    (lastEpisode !== undefined &&
      !closed(textOrNull(row, 'last_mark'), lastEpisode)))

/** What she still has to watch, each work once, in no order; the shows she paused or left are there as that alone. */
const entriesOf = Effect.fnUntraced(function* (
  viewer: Viewing['viewer'],
  continuing: readonly Started[],
  situation: ToWatchSituation,
) {
  const person = viewer.slug
  const { shown } = yield* otherReleases
  const stopped = new Map(
    (yield* readShowStates(person)).map((mark) => [shown(mark.show), mark]),
  )
  const { shows } = yield* progress({ person })
  const lastEpisode = new Map(shows.map((s) => [shown(s.show), s.date]))
  // A manual tracker may have no Casa. Never recover a dismissed position or borrow one from another Casa.
  const known = new Set([
    ...continuing.map((t) => shown(t.id)),
    ...(viewer.playbackPositions ?? []).map((p) => shown(p.film)),
  ])
  const candidates: Started[] = [...continuing]
  for (const { show, title, next, date } of shows) {
    if (!next.code || known.has(shown(show))) continue
    candidates.push({
      id: show,
      title,
      position: 0,
      episode: { ...next, code: next.code },
      stopped: { day: date, at: 0 },
    })
  }
  const rows = yield* (yield* Sqlite).read((db) =>
    db.all(
      TITLES,
      JSON.stringify([
        ...candidates.map((title) => title.id),
        ...stopped.keys(),
      ]),
      person,
      person,
      person,
    ),
  )
  const aside = rows.flatMap((row) => {
    const mark = stopped.get(text(row, 'id'))
    return mark ? [entryOf(row, undefined, mark)] : []
  })
  const started = startedEntries(rows, candidates, lastEpisode, situation)
  const listed = rows
    .filter((row) => stillListed(row, lastEpisode.get(text(row, 'id'))))
    .map((row) => entryOf(row))
  const entries = new Map<string, Entry>()
  for (const entry of [...aside, ...started, ...listed])
    if (!entries.has(text(entry.row, 'work')))
      entries.set(text(entry.row, 'work'), entry)
  return [...entries.values()]
})

/** Each entry's place in the order, by what the order reads. */
const placeOf = (
  walked: Walked,
  { id, row, touched }: Entry,
  predicted: StoredPrediction | undefined,
): Place => {
  const keys: Readonly<Record<Walked, string | number>> = {
    recent: touched,
    votes: 0,
    predicted: predicted?.safe ?? UNPREDICTED_KEY,
    shortest: num(row, 'short_key'),
    title: text(row, 'title_key'),
  }
  return [keys[walked], num(row, 'votos'), id]
}

const titleOf = (
  { id, row, started, stopped }: Entry,
  predicted: StoredPrediction | undefined,
): ToWatchTitle => ({
  id,
  title: text(row, 'titulo'),
  ...secondOf(row),
  year: numOrNull(row, 'ano'),
  imdbRating: numOrNull(row, 'nota_imdb'),
  ...titleKindOf(row),
  ...(stopped && { state: stopped.state }),
  ...(started && {
    started: {
      ...(started.household && { household: started.household }),
      position: started.position,
      ...(started.lengthMs !== undefined && { lengthMs: started.lengthMs }),
      ...(started.episode && { episode: started.episode }),
    },
  }),
  ...(predicted && {
    predicted: { value: predicted.value, confidence: predicted.confidence },
  }),
})

/** Whether the entry is of the situation asked. */
const isIn = (situation: ToWatchSituation, { started, stopped }: Entry) =>
  stopped
    ? situation === stopped.state
    : situation === 'all' || situation === (started ? 'started' : 'list')

const checked = Effect.fnUntraced(function* (request: ToWatchRequest) {
  const { situation = 'all', sort = 'recent', limit = TO_WATCH_LIMIT } = request
  if (!TO_WATCH_SITUATIONS.includes(situation))
    return yield* invalid(
      `a situação é uma de: ${TO_WATCH_SITUATIONS.join(', ')}`,
    )
  if (!TO_WATCH_SORTS.includes(sort))
    return yield* invalid(`a ordem é uma de: ${TO_WATCH_SORTS.join(', ')}`)
  if (!Number.isInteger(limit) || limit < 1 || limit > TO_WATCH_LIMIT_MAX)
    return yield* invalid(`o limite da página vai de 1 a ${TO_WATCH_LIMIT_MAX}`)
  const { cursor } = request
  const after =
    cursor === undefined ? null : Option.getOrNull(decodeCursor(cursor, sort))
  if (cursor !== undefined && after === null)
    return yield* invalid('o cursor não é de uma página desta ordem')
  return { situation, sort, limit, after }
})

/** The order to walk, and her Notas previstas when it goes by them. A page that began by votes goes on so. */
const orderOf = Effect.fnUntraced(function* (
  person: string,
  sort: ToWatchSort,
  after: Position | null,
) {
  if (sort !== 'predicted') return { walked: sort, films: undefined }
  const set =
    after?.walked === 'votes' ? undefined : yield* storedPredictions(person)
  return set === undefined
    ? { walked: 'votes' as const, films: undefined }
    : { walked: sort, films: set.films }
})

// Preserve checkpoints outside the row for downloads and details. Only eligible
// cards change places, in the same viewing order as Começados.
export const homeProgress = Effect.fnUntraced(function* (
  viewer: Viewing['viewer'],
  started: Viewing['started'],
  attendees: readonly string[],
) {
  const continuing = started.filter((t) => continues(t, percentOf(t)))
  const entries = yield* entriesOf(viewer, continuing, 'started')
  const allowed = yield* forChildren(
    attendees,
    entries.filter((e) => e.started),
  )
  const ordered = allowed.toSorted((a, b) =>
    COMPARE.recent(
      placeOf('recent', a, undefined),
      placeOf('recent', b, undefined),
    ),
  )
  const byId = new Map(started.map((t) => [t.id, t]))
  const cards = ordered.map(
    (entry) =>
      byId.get(entry.id) ?? {
        ...entry.started!,
        kind: 'show' as const,
      },
  )
  const kept = new Set(cards.map((t) => t.id))
  let at = 0
  const records = started.map((t) => {
    if (kept.has(t.id)) return cards[at++]!
    return continues(t, percentOf(t)) ? { ...t, dismissed: true } : t
  })
  return [...records, ...cards.slice(at)]
})

/** One page of Para ver of the Pessoa who asks. The episode to watch is independent of source availability.
 * Fails `invalid_usage` on a value out of its list, a cursor of another order, and a profile its access
 * may not open. */
export const watchPage = Effect.fnUntraced(function* (
  read: typeof startedTitles,
  request: ToWatchRequest = {},
) {
  const { situation, sort, limit, after } = yield* checked(request)
  const { viewer, attendees, started } = yield* read(request.profile ?? null)
  const continuing = started.filter((t) => continues(t, percentOf(t)))
  const { walked, films } = yield* orderOf(viewer.slug, sort, after)
  // A title she has rated has no Nota prevista (#1588).
  const predictedOf = ({ id, row }: Entry) =>
    num(row, 'rated') === 1 ? undefined : films?.get(id)
  const every = yield* entriesOf(viewer, continuing, situation)
  const wanted = every.filter(
    (entry) =>
      isIn(situation, entry) &&
      keepsKind(titleKindOf(entry.row), request.kinds ?? {}),
  )
  const kept = yield* forChildren(attendees, wanted)
  const aside = (yield* forChildren(
    attendees,
    every.filter(({ stopped }) => stopped),
  )).length
  const compare = COMPARE[walked]
  const ordered = kept
    .map((entry) => {
      const predicted = predictedOf(entry)
      return { entry, predicted, place: placeOf(walked, entry, predicted) }
    })
    .sort((a, b) => compare(a.place, b.place))
  const left =
    after === null
      ? ordered
      : ordered.filter(({ place }) => compare(place, after.place) > 0)
  const page = left.slice(0, limit)
  const last = page.at(-1)
  return {
    titles: page.map(({ entry, predicted }) => titleOf(entry, predicted)),
    total: kept.length,
    ...(aside > 0 && { aside }),
    next:
      left.length > limit && last
        ? encodeCursor({ walked, place: last.place })
        : null,
    ...(walked === 'votes' && { computing: true as const }),
  } satisfies ToWatchPage
})
