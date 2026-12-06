// The Séries de TV of a TV Time backup (#517, research #508). TV Time
// names a show and its episodes by TheTVDB ids, with the season and the
// number, and never rated a whole show:
//
// - The GDPR export: `tracking-prod-records-v2.csv`. The row's kind is the
//   prefix of `key` (`watch-episode-`, `rewatch-episode-`, `user-series-`;
//   `tracking-stats` is the account's totals). `s_id` is the show,
//   `s_no`/`ep_no`/`ep_id` the season, number and episode, which older
//   exports have only under `season_number`/`episode_number`/`episode_id`.
//   `created_at` is the watch. Episode ratings are the rows of the ratings
//   files with an `episode_id`, five levels doubled to 1 to 10. A
//   `user-series` row is on the watchlist when `is_for_later`, or followed,
//   not archived and with no episode watched.
// - The Liberator: `shows.json`, each show with `id.tvdb`, `id.imdb` (or
//   "-1"), `title`, `status`, `created_at` and `seasons[].episodes[]`, each
//   episode with its ids, `number`, `is_watched`, `watched_at` (null: no
//   day) and `rating` on 2 to 10. A show `not_started_yet` with no episode
//   watched is on the watchlist.
//
// The kept copy holds those rows and fields and the show's tconst the
// import resolved (`imdb`, a column of the v2 CSV and a key of the show
// in `shows.json`), so a reload puts the show on the watchlist offline;
// `key`, `uuid` and `user_id`, the account's, stay out.
import { pyStrip } from '../compat/text.ts'
import { csvRow } from '../export/csv.ts'
import { CsvDictReader } from './csv.ts'
import {
  csvText,
  dayOf,
  field,
  jsonList,
  jsonMember,
  keptCsv,
  ratingsReader,
  voteLevel,
} from './tvtime-zip.ts'
import { TCONST, invalid } from './imdb-ratings.ts'
import type { Zip } from './zip.ts'

/** A show as the backup names it. */
export interface TvTimeShow {
  readonly tvdb: string | null
  /** The Liberator's IMDb id, unchecked. */
  readonly imdb: string | null
  /** The tconst the import resolved, in a kept copy. */
  readonly resolved: string | null
  readonly name: string | null
}

export interface TvTimeEpisode {
  readonly show: TvTimeShow
  readonly season: number | null
  readonly number: number | null
  /** The Liberator's IMDb id of the episode, unchecked. */
  readonly imdb: string | null
  /** The day she watched it; null when the backup has none. */
  readonly date: string | null
  /** 1 to 10. */
  readonly rating: number | null
}

/** A show on her watchlist, from the day she followed it. */
export interface TvTimeListed {
  readonly show: TvTimeShow
  readonly date: string
}

export interface TvTimeShows {
  readonly episodes: readonly TvTimeEpisode[]
  readonly listed: readonly TvTimeListed[]
}

const NONE: TvTimeShows = { episodes: [], listed: [] }

const EPISODE_KINDS = new Set(['watch-episode', 'rewatch-episode'])
const FOLLOW = 'user-series'

const KEPT_V2_COLUMNS = [
  'kind',
  's_id',
  'imdb',
  'series_name',
  's_no',
  'ep_no',
  'ep_id',
  'is_special',
  'created_at',
  'followed_at',
  'is_for_later',
  'is_followed',
  'is_archived',
] as const

/** The ratings file's columns the kept copy holds, films' and episodes'. */
const KEPT_RATING_COLUMNS = ['uuid', 'episode_id', 'vote_key'] as const

const KEPT_SHOW_FIELDS = ['title', 'status', 'created_at'] as const
const KEPT_EPISODE_FIELDS = [
  'number',
  'special',
  'is_watched',
  'watched_at',
  'rating',
] as const

const tconstOr = (value: unknown): string | null =>
  typeof value === 'string' && TCONST.test(pyStrip(value))
    ? pyStrip(value)
    : null

const idText = (value: unknown): string | null => {
  const text =
    typeof value === 'number' && Number.isSafeInteger(value)
      ? String(value)
      : typeof value === 'string'
        ? pyStrip(value)
        : ''
  return /^[0-9]+$/.test(text) ? text : null
}

const count = (value: unknown): number | null => {
  const n = typeof value === 'string' ? Number(pyStrip(value)) : value
  return typeof n === 'number' &&
    Number.isInteger(n) &&
    n >= 0 &&
    (typeof value !== 'string' || pyStrip(value) !== '')
    ? n
    : null
}

const truthy = (value: string) => value.toLowerCase() === 'true'

// --- the GDPR export ----------------------------------------------------------

/** A v2 row, raw or kept: the first non-empty of a column and its legacy
 * name. */
const v2Row = (get: (column: string) => string) => {
  const either = (a: string, b: string) => get(a) || get(b)
  const kind =
    get('kind') ||
    /^(watch-episode|rewatch-episode|user-series)-/.exec(get('key'))?.[1] ||
    ''
  return {
    kind,
    show: {
      tvdb: idText(get('s_id')),
      imdb: null,
      resolved: tconstOr(get('imdb')),
      name: get('series_name') || null,
    } satisfies TvTimeShow,
    season: either('s_no', 'season_number'),
    number: either('ep_no', 'episode_number'),
    episode: either('ep_id', 'episode_id'),
  }
}

/** The episode ratings of the ratings files, by TheTVDB episode id. */
const episodeRatings = (
  zip: Zip,
  paths: readonly string[],
  name: string,
): Map<string, number> => {
  const ratings = new Map<string, number>()
  for (const path of paths)
    for (const { row } of ratingsReader(zip, path, name).rows()) {
      const episode = pyStrip(row.get('episode_id') ?? '')
      const level = voteLevel(row.get('vote_key') ?? '')
      if (episode !== '' && level !== undefined) ratings.set(episode, level * 2)
    }
  return ratings
}

const v2Reader = (zip: Zip, path: string, name: string) => {
  const reader = new CsvDictReader(csvText(zip, path, name))
  const columns = new Set(reader.fieldnames ?? [])
  if (!columns.has('s_id') || !(columns.has('key') || columns.has('kind')))
    throw invalid(
      `${name}: ${path.split('/').at(-1)} sem as colunas key e s_id`,
    )
  return reader
}

const readGdprShows = (
  zip: Zip,
  v2: string,
  ratingFiles: readonly string[],
  name: string,
): TvTimeShows => {
  const ratings = episodeRatings(zip, ratingFiles, name)
  const episodes: TvTimeEpisode[] = []
  const follows: {
    show: TvTimeShow
    date: string | null
    later: boolean
    followed: boolean
  }[] = []
  for (const { row } of v2Reader(zip, v2, name).rows()) {
    const get = (column: string) => pyStrip(row.get(column) ?? '')
    const r = v2Row(get)
    if (EPISODE_KINDS.has(r.kind)) {
      const date = dayOf(get('created_at'))
      if (date === null) continue
      episodes.push({
        show: r.show,
        season: count(r.season),
        number: count(r.number),
        imdb: null,
        date,
        rating: ratings.get(r.episode) ?? null,
      })
    } else if (r.kind === FOLLOW)
      follows.push({
        show: r.show,
        date: dayOf(get('followed_at')) ?? dayOf(get('created_at')),
        later: truthy(get('is_for_later')),
        followed: truthy(get('is_followed')) && !truthy(get('is_archived')),
      })
  }
  const watched = new Set(episodes.map((e) => e.show.tvdb))
  // `is_for_later` puts it on the list even with an episode watched.
  const listed = follows.flatMap(({ show, date, later, followed }) =>
    date !== null && (later || (followed && !watched.has(show.tvdb)))
      ? [{ show, date }]
      : [],
  )
  return { episodes, listed }
}

/** The v2 rows the kept copy holds, with the show's resolved tconst. */
const keptV2 = (
  zip: Zip,
  path: string,
  name: string,
  resolved: ReadonlyMap<string, string>,
): Uint8Array => {
  let text = csvRow(KEPT_V2_COLUMNS)
  for (const { row } of v2Reader(zip, path, name).rows()) {
    const get = (column: string) => pyStrip(row.get(column) ?? '')
    const r = v2Row(get)
    if (!EPISODE_KINDS.has(r.kind) && r.kind !== FOLLOW) continue
    const values: Record<(typeof KEPT_V2_COLUMNS)[number], string> = {
      kind: r.kind,
      s_id: get('s_id'),
      imdb:
        (r.show.tvdb === null ? undefined : resolved.get(r.show.tvdb)) ?? '',
      series_name: get('series_name'),
      s_no: r.season,
      ep_no: r.number,
      ep_id: r.episode,
      is_special: get('is_special'),
      created_at: get('created_at'),
      followed_at: get('followed_at'),
      is_for_later: get('is_for_later'),
      is_followed: get('is_followed'),
      is_archived: get('is_archived'),
    }
    text += csvRow(KEPT_V2_COLUMNS.map((column) => values[column]))
  }
  return Buffer.from(text, 'utf8')
}

/** The episode ids of the v2 rows, for the ratings the kept copy holds. */
const v2Episodes = (zip: Zip, path: string, name: string): Set<string> => {
  const ids = new Set<string>()
  for (const { row } of v2Reader(zip, path, name).rows()) {
    const r = v2Row((column) => pyStrip(row.get(column) ?? ''))
    if (EPISODE_KINDS.has(r.kind) && r.episode !== '') ids.add(r.episode)
  }
  return ids
}

// --- the Liberator ------------------------------------------------------------

const libShow = (entry: unknown): TvTimeShow => {
  const title = field(entry, 'title')
  return {
    tvdb: idText(field(field(entry, 'id'), 'tvdb')),
    imdb: tconstOr(field(field(entry, 'id'), 'imdb')),
    resolved: tconstOr(field(entry, 'imdb')),
    name: typeof title === 'string' && pyStrip(title) !== '' ? title : null,
  }
}

const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : [])

const libRating = (value: unknown): number | null =>
  typeof value === 'number' &&
  Number.isInteger(value) &&
  value >= 1 &&
  value <= 10
    ? value
    : null

const readLiberatorShows = (
  zip: Zip,
  path: string,
  name: string,
): TvTimeShows => {
  const episodes: TvTimeEpisode[] = []
  const listed: TvTimeListed[] = []
  for (const entry of jsonList(zip, path, name, 'séries')) {
    const show = libShow(entry)
    if (show.tvdb === null && show.imdb === null && show.resolved === null)
      continue
    let watched = false
    for (const season of list(field(entry, 'seasons')))
      for (const episode of list(field(season, 'episodes'))) {
        if (field(episode, 'is_watched') !== true) continue
        watched = true
        episodes.push({
          show,
          season: count(field(season, 'number')),
          number: count(field(episode, 'number')),
          imdb: tconstOr(field(field(episode, 'id'), 'imdb')),
          date: dayOf(field(episode, 'watched_at')),
          rating: libRating(field(episode, 'rating')),
        })
      }
    const added = dayOf(field(entry, 'created_at'))
    if (!watched && field(entry, 'status') === 'not_started_yet' && added)
      listed.push({ show, date: added })
  }
  return { episodes, listed }
}

const pick = (value: unknown, keys: readonly string[]) =>
  Object.fromEntries(
    keys
      .filter((key) => field(value, key) !== undefined)
      .map((key) => [key, field(value, key)]),
  )

const ids = (value: unknown) => pick(field(value, 'id'), ['tvdb', 'imdb'])

/** The Liberator's shows with the fields the reader takes and the resolved
 * tconst; no `uuid`. */
const keptLiberatorShows = (
  zip: Zip,
  path: string,
  name: string,
  resolved: ReadonlyMap<string, string>,
) =>
  jsonMember(
    path,
    jsonList(zip, path, name, 'séries')
      .filter((entry) => typeof entry === 'object' && entry !== null)
      .map((entry) => {
        const tvdb = libShow(entry).tvdb
        const imdb = tvdb === null ? undefined : resolved.get(tvdb)
        return {
          ...(imdb !== undefined && { imdb }),
          id: ids(entry),
          ...pick(entry, KEPT_SHOW_FIELDS),
          seasons: list(field(entry, 'seasons')).map((season) => ({
            ...pick(season, ['number']),
            episodes: list(field(season, 'episodes')).map((episode) => ({
              id: ids(episode),
              ...pick(episode, KEPT_EPISODE_FIELDS),
            })),
          })),
        }
      }),
  )

// --- the backup ---------------------------------------------------------------

export type ShowMembers =
  | {
      readonly kind: 'gdpr'
      readonly v2: string | undefined
      readonly ratings: readonly string[]
    }
  | { readonly kind: 'liberator'; readonly shows: string | undefined }

/** The backup's shows: its episodes and the shows on her watchlist. */
export const readShows = (
  zip: Zip,
  members: ShowMembers,
  name: string,
): TvTimeShows => {
  if (members.kind === 'gdpr')
    return members.v2 === undefined
      ? NONE
      : readGdprShows(zip, members.v2, members.ratings, name)
  return members.shows === undefined
    ? NONE
    : readLiberatorShows(zip, members.shows, name)
}

/** The kept members of the shows: the v2 rows, or `shows.json`. */
export const keptShowMembers = (
  zip: Zip,
  members: ShowMembers,
  name: string,
  resolved: ReadonlyMap<string, string>,
) => {
  if (members.kind === 'gdpr')
    return members.v2 === undefined
      ? []
      : [{ name: members.v2, content: keptV2(zip, members.v2, name, resolved) }]
  return members.shows === undefined
    ? []
    : [keptLiberatorShows(zip, members.shows, name, resolved)]
}

/** A ratings file kept with the films' rows `films` has and the episodes'
 * the v2 rows have. */
export const keptRatings = (
  zip: Zip,
  path: string,
  name: string,
  films: ReadonlySet<string>,
  v2: string | undefined,
): Uint8Array => {
  const episodes = v2 === undefined ? new Set() : v2Episodes(zip, v2, name)
  return keptCsv(zip, path, name, KEPT_RATING_COLUMNS, (get) =>
    get('episode_id') === ''
      ? films.has(get('uuid'))
      : episodes.has(get('episode_id')),
  )
}
