// The movies of a Trakt Raw Export (`importar/zip_trakt.py`): the ratings,
// the history and the watchlist JSONs of the ZIP, each item a film with its
// ids, the instant (in UTC) and, for a rating, the Nota on the 0.5 to 5
// scale. The watchlist is `watchlist.json` (`lists/watchlist.json` in some
// exports) or `lists-watchlist.json`, its items dated by `listed_at`, as
// the API's watchlist gives them (#280).
//
// The Séries de TV and their episodes (#514) come from the same files and
// from their own (`ratings-shows`, `ratings-episodes`, `watched-shows`,
// `watchlist-shows`), read apart by `readTraktTv`: the film rows stay as
// the Python reader gave them.
import { pyIsoInstantUtc } from '../compat/datetime.ts'
import { engineError } from '../runtime/EngineError.ts'
import { pyJsonLoads, type PyJson } from './py-json.ts'
import { Zip, ZipError } from './zip.ts'

/** A film as the export names it; any id may be missing. */
export interface TraktFilm {
  readonly name: string | null
  readonly imdb: string | null
  readonly tmdb: string | null
  /** An int in Python, of any size. */
  readonly trakt: bigint | null
}

export interface TraktRow {
  readonly film: TraktFilm
  /** `2025-02-03T19:00:00.000000+00:00`. */
  readonly instant: string
  readonly rating: number | null
  /** On the watchlist, not seen (#280). */
  readonly watchlist: boolean
  /** A history row's id on Trakt, which removes that one play (#1745). */
  readonly play?: bigint
}

// Python's `\d` is any decimal digit.
const FILE =
  /^(ratings(?:-movies|-shows|-episodes)?|(?:watched-)?history|watched-(?:movies|shows)|(?:lists-)?watchlist(?:-movies|-shows)?)(?:-\p{Nd}+)?\.json$/u

type DateField = 'rated_at' | 'watched_at' | 'last_watched_at' | 'listed_at'

const DATE_FIELDS: Readonly<Record<string, DateField>> = {
  ratings: 'rated_at',
  'ratings-movies': 'rated_at',
  'ratings-shows': 'rated_at',
  'ratings-episodes': 'rated_at',
  history: 'watched_at',
  'watched-history': 'watched_at',
  'watched-movies': 'last_watched_at',
  'watched-shows': 'last_watched_at',
  watchlist: 'listed_at',
  'watchlist-movies': 'listed_at',
  'watchlist-shows': 'listed_at',
  'lists-watchlist': 'listed_at',
  'lists-watchlist-movies': 'listed_at',
  'lists-watchlist-shows': 'listed_at',
}

/** `PurePosixPath(path).name`. */
export const posixName = (path: string): string =>
  path
    .split('/')
    .filter((part) => part !== '' && part !== '.')
    .at(-1) ?? ''

/** A member the Trakt reader takes: a ratings or history JSON. */
export const isTraktFile = (path: string): boolean =>
  !path.endsWith('/') && FILE.test(posixName(path))

const invalid = (message: string) => engineError('invalid_file', message)

const isObject = (value: PyJson | undefined): value is Map<string, PyJson> =>
  value instanceof Map

/** `str(value)` matching `[1-9][0-9]*`: a str as it is, or a positive int
 * (a float's repr always has a "." or an "e"). */
const tmdbId = (value: PyJson | undefined): string | null => {
  const text =
    typeof value === 'string'
      ? value
      : typeof value === 'bigint'
        ? String(value)
        : null
  return text !== null && /^[1-9][0-9]*$/.test(text) ? text : null
}

/** The ids `ids` of a movie, show or episode object, and its title. */
const idsOf = (data: Map<string, PyJson>): TraktFilm => {
  const found = data.get('ids')
  const ids = isObject(found) ? found : new Map<string, PyJson>()
  const imdb = ids.get('imdb')
  const title = data.get('title')
  const trakt = ids.get('trakt')
  return {
    name: typeof title === 'string' ? title : null,
    imdb: typeof imdb === 'string' && /^tt[0-9]+$/.test(imdb) ? imdb : null,
    tmdb: tmdbId(ids.get('tmdb')),
    trakt: typeof trakt === 'bigint' ? trakt : null,
  }
}

const rowsOf = (
  content: Buffer,
  file: string,
  field: DateField,
): TraktRow[] => {
  const loaded = pyJsonLoads(content)
  if (loaded === null) throw invalid(`${file}: JSON inválido`)
  if (!Array.isArray(loaded.value))
    throw invalid(`${file}: o JSON deve conter uma lista`)
  const rows: TraktRow[] = []
  loaded.value.forEach((item, index) => {
    const where = `${file}, item ${index + 1}`
    if (!isObject(item)) throw invalid(`${where}: era esperado um objeto`)
    const kind = item.get('type')
    if (kind !== undefined && kind !== null && kind !== 'movie') return
    let data = item.get('movie')
    if (!isObject(data)) {
      if (!item.has('movie') && kind !== 'movie') return
      // A film removed from Trakt may come without its metadata.
      data = new Map()
    }
    const film = idsOf(data)
    let rating: number | null = null
    if (field === 'rated_at') {
      const value = item.get('rating')
      if (typeof value !== 'bigint' || value < 1n || value > 10n)
        throw invalid(`${where}: nota fora da escala inteira de 1 a 10`)
      rating = Number(value) / 2
    }
    const at = item.get(field)
    const instant = typeof at === 'string' ? pyIsoInstantUtc(at) : null
    if (instant === null) throw invalid(`${where}: data inválida em ${field}`)
    const play = item.get('id')
    rows.push({
      film,
      instant,
      rating,
      watchlist: field === 'listed_at',
      ...(field === 'watched_at' && typeof play === 'bigint' && { play }),
    })
  })
  return rows
}

/** The members the reader takes, each with its date field. */
const traktFiles = (content: Uint8Array) =>
  new Zip(Buffer.from(content)).members().flatMap((member) => {
    const match = FILE.exec(posixName(member.name))
    return match !== null && !member.name.endsWith('/')
      ? [{ member, field: DATE_FIELDS[match[1] ?? ''] ?? 'rated_at' }]
      : []
  })

/** Whether a Trakt export that reads has a watchlist file, even an empty
 * one. */
export const hasTraktWatchlist = (content: Uint8Array): boolean =>
  traktFiles(content).some(({ field }) => field === 'listed_at')

/** The rows of a Trakt export (`zip_trakt.ler`): `name` is the file's name,
 * for the messages. The watched-movies summary counts only when the export
 * has no history. Throws the `EngineError` Python raised. */
export const readTraktExport = (
  name: string,
  content: Uint8Array,
): TraktRow[] => {
  try {
    const files = traktFiles(content)
    if (files.length === 0)
      throw invalid(`${name}: ZIP sem notas ou histórico do Trakt`)
    const history = files.some(({ field }) => field === 'watched_at')
    return files
      .filter(({ field }) => !(history && field === 'last_watched_at'))
      .flatMap(({ member, field }) => rowsOf(member.read(), member.name, field))
  } catch (error) {
    if (error instanceof ZipError)
      throw invalid(`${name}: ZIP do Trakt inválido`)
    if (
      error instanceof Error &&
      error.message.startsWith('NotImplementedError')
    )
      throw invalid(`${name}: ZIP do Trakt inválido`)
    throw error
  }
}

/** An episode as the export names it: its IMDb id when it has one, and its
 * place in the show. */
interface TraktEpisode {
  readonly name: string | null
  readonly imdb: string | null
  readonly season: number | null
  readonly number: number | null
}

/** A watched or rated episode of a Série de TV (#514). */
export interface TraktEpisodeRow {
  readonly show: TraktFilm
  readonly episode: TraktEpisode
  /** When she watched or rated it, in UTC. */
  readonly instant: string
  /** Her episode rating, 1 to 10: not a Nota. */
  readonly rating: number | null
}

/** The shows and episodes of an export: the show rows are Notas (0.5 to 5)
 * and watchlist entries, like a film's. */
interface TraktTv {
  readonly shows: readonly TraktRow[]
  readonly episodes: readonly TraktEpisodeRow[]
}

const objectOf = (value: PyJson | undefined): Map<string, PyJson> =>
  isObject(value) ? value : new Map()

const smallInt = (value: PyJson | undefined): number | null =>
  typeof value === 'bigint' && value >= 0n && value < 100_000n
    ? Number(value)
    : null

const instantOf = (value: PyJson | undefined): string | null =>
  typeof value === 'string' ? pyIsoInstantUtc(value) : null

const episodeOf = (data: Map<string, PyJson>): TraktEpisode => {
  const { name, imdb } = idsOf(data)
  return {
    name,
    imdb,
    season: smallInt(data.get('season')),
    number: smallInt(data.get('number')),
  }
}

/** A rating from 1 to 10, or null when the item has none that fits. */
const ratingOf = (item: Map<string, PyJson>): number | null => {
  const value = item.get('rating')
  return typeof value === 'bigint' && value >= 1n && value <= 10n
    ? Number(value)
    : null
}

/** The episodes of a `watched-shows` item, each at its last watch. */
const watchedShow = (item: Map<string, PyJson>): TraktEpisodeRow[] => {
  const show = idsOf(objectOf(item.get('show')))
  const seasons = item.get('seasons')
  if (!Array.isArray(seasons)) return []
  return seasons.flatMap((season) => {
    const episodes = objectOf(season).get('episodes')
    if (!Array.isArray(episodes)) return []
    return episodes.flatMap((found) => {
      const data = objectOf(found)
      const instant =
        instantOf(data.get('last_watched_at')) ??
        instantOf(item.get('last_watched_at'))
      if (instant === null) return []
      const episode: TraktEpisode = {
        name: null,
        imdb: null,
        season: smallInt(objectOf(season).get('number')),
        number: smallInt(data.get('number')),
      }
      return [{ show, episode, instant, rating: null }]
    })
  })
}

/** An item of a ratings, history or watchlist file: a show row, an episode
 * row, or nothing. A broken item is skipped, not refused: the films of the
 * export still come in. */
const tvItem = (item: Map<string, PyJson>, field: DateField): TraktTv => {
  const none: TraktTv = { shows: [], episodes: [] }
  if (field === 'last_watched_at')
    return item.has('show') ? { shows: [], episodes: watchedShow(item) } : none
  const kind = item.get('type')
  const instant = instantOf(item.get(field))
  if (instant === null || !isObject(item.get('show'))) return none
  const show = idsOf(objectOf(item.get('show')))
  const rating = field === 'rated_at' ? ratingOf(item) : null
  if (field === 'rated_at' && rating === null) return none
  if (kind === 'show' && field !== 'watched_at') {
    const watchlist = field === 'listed_at'
    const row: TraktRow = {
      film: show,
      instant,
      rating: rating === null ? null : rating / 2,
      watchlist,
    }
    return { shows: [row], episodes: [] }
  }
  const data = item.get('episode')
  if (kind !== 'episode' || field === 'listed_at' || !isObject(data))
    return none
  const episode = episodeOf(data)
  return { shows: [], episodes: [{ show, episode, instant, rating }] }
}

const tvOf = (content: Buffer, field: DateField): TraktTv => {
  const loaded = pyJsonLoads(content)
  const items =
    loaded !== null && Array.isArray(loaded.value) ? loaded.value : []
  const read = items.filter(isObject).map((item) => tvItem(item, field))
  return {
    shows: read.flatMap((r) => r.shows),
    episodes: read.flatMap((r) => r.episodes),
  }
}

/** The shows and episodes of a Trakt export that `readTraktExport` reads
 * (#514). The `watched-shows` summary counts only when the export has no
 * history, as the films' does. */
export const readTraktTv = (content: Uint8Array): TraktTv => {
  const files = traktFiles(content)
  const history = files.some(({ field }) => field === 'watched_at')
  const read = files
    .filter(({ field }) => !(history && field === 'last_watched_at'))
    .map(({ member, field }) => tvOf(member.read(), field))
  return {
    shows: read.flatMap((r) => r.shows),
    episodes: read.flatMap((r) => r.episodes),
  }
}

/** A kept snapshot of a Trakt profile, its lists by key: throws the
 * `EngineError` of a file that does not read. */
export const snapshotLists = (
  name: string,
  content: Uint8Array,
): Record<string, unknown> => {
  let snapshot: unknown
  try {
    snapshot = JSON.parse(Buffer.from(content).toString('utf8'))
  } catch {
    throw invalid(`${name}: JSON inválido`)
  }
  if (typeof snapshot !== 'object' || snapshot === null)
    throw invalid(`${name}: o JSON deve conter um objeto`)
  return snapshot as Record<string, unknown>
}

/** The rows of a kept snapshot of a Trakt profile read by the API (#269):
 * one JSON object with `user` (`me` or the public username) and the lists
 * `history`, `ratings` and `watchlist`, read as the export's files. */
export const readTraktSnapshot = (
  name: string,
  content: Uint8Array,
): TraktRow[] => {
  const lists = snapshotLists(name, content)
  const read = (key: string, field: DateField) =>
    rowsOf(
      Buffer.from(JSON.stringify(lists[key] ?? [])),
      `${name}: ${key}`,
      field,
    )
  return [
    ...read('history', 'watched_at'),
    ...read('ratings', 'rated_at'),
    ...read('watchlist', 'listed_at'),
  ]
}

/** The snapshot's lists of the Séries de TV (#515), each as the export file
 * of the same items. */
const SNAPSHOT_TV: ReadonlyArray<readonly [string, DateField]> = [
  ['episodeHistory', 'watched_at'],
  ['showRatings', 'rated_at'],
  ['episodeRatings', 'rated_at'],
  ['showWatchlist', 'listed_at'],
]

/** The shows and episodes of a kept snapshot, read as `readTraktTv` reads
 * an export's (#515), and whether it has the show watchlist: a snapshot
 * read before #515, or whose watchlist did not answer, has none. */
export const readTraktSnapshotTv = (
  name: string,
  content: Uint8Array,
): TraktTv & { readonly hasWatchlist: boolean } => {
  const lists = snapshotLists(name, content)
  const read = SNAPSHOT_TV.map(([key, field]) => {
    const items = lists[key]
    return Array.isArray(items)
      ? tvOf(Buffer.from(JSON.stringify(items)), field)
      : { shows: [], episodes: [] }
  })
  return {
    shows: read.flatMap((r) => r.shows),
    episodes: read.flatMap((r) => r.episodes),
    hasWatchlist: Array.isArray(lists['showWatchlist']),
  }
}
