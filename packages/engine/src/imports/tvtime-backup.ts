// The backups former TV Time users kept (#300; TV Time shut down on
// 2026-07-15, research #288). Two circulate, and either is a ZIP:
//
// - The GDPR export (`gdpr-data.zip`, its CSVs at the top or in one
//   folder). Films are the `entity_type=movie` rows of
//   `tracking-prod-records.csv`: `type` is watch, rewatch or towatch,
//   `alpha_range_key` is `watch-alpha-<English slug>`, `release_date` is
//   `0001-01-01` when unknown, `watch_date_range_key` is
//   `watch-date-<epoch>`. No film id at all. Ratings are in
//   `ratings-live-votes.csv` (or `ratings-v2-prod-votes.csv`), joined by
//   `uuid`, with five levels in `vote_key`.
// - The TV Time Liberator export (`tv-time-export.zip`, third-party):
//   `movies.json`, each film with `id.imdb` (or "-1"), `rating` on 1 to 10
//   (the five levels doubled), `watched_at`, `created_at` and `is_watched`.
//
// Only those files, and the shows' (`tvtime-shows-backup.ts`, #517), are
// opened. The GDPR export also holds the account's credentials
// (`access_token.csv`, `auth-prod-login.csv`) and emotions with the
// ratings' very header (`emotions-live-votes.csv`); the import keeps a copy
// with the film and show files alone, and of them only the rows and the
// columns the readers take: no `user_id` (`keptTvTimeBackup`).
//
// A film becomes rows of the Letterboxd import's shape, which its loader
// takes: a GDPR film goes through the same resolution chain and queue, by
// title and year; a Liberator film names its tconst (`imdb`). Each watch
// is a diary row (a Já visto that day), the rating rides on the latest
// one, and towatch (or `is_watched: false`) is the watchlist. A Série de
// TV on her watchlist becomes a row naming the tconst the kept copy holds.
import { casefold, isalnum, pyStrip } from '../compat/text.ts'
import { CsvDictReader, CsvError } from './csv.ts'
import { appExportAsLiberator } from './tvtime-app-export.ts'
import type { LetterboxdRow } from './letterboxd-export.ts'
import {
  keptRatings,
  keptShowMembers,
  readShows,
  type ShowMembers,
  type TvTimeShows,
} from './tvtime-shows-backup.ts'
import {
  csvText,
  dayOf,
  field,
  jsonList,
  jsonMember,
  keptCsv,
  membersOf,
  MOVIES,
  ratingsReader,
  RECORDS,
  voteLevel,
  withZip,
  type BackupMembers,
} from './tvtime-zip.ts'
import { TCONST, invalid } from './imdb-ratings.ts'
import { zipStored } from './zip-write.ts'
import type { Zip } from './zip.ts'

/** The kind of a Pessoa's `imports:` records, and the start of the
 * `fato_id` of the Fatos they give. */
export const TVTIME_KIND = 'tvtime'

/** Opens the Fonte: "TV Time de <Pessoa's name>". */
const ORIGIN = 'TV Time'

const RECORD_COLUMNS = [
  'uuid',
  'type',
  'entity_type',
  'alpha_range_key',
  'release_date',
  'created_at',
  'watch_date_range_key',
] as const

/** The columns the kept copy holds: the required ones and the localized
 * title the reader prefers. */
const KEPT_RECORD_COLUMNS = [...RECORD_COLUMNS, 'movie_name'] as const

/** The fields of a Liberator film the reader takes. */
const KEPT_MOVIE_FIELDS = [
  'title',
  'year',
  'created_at',
  'watched_at',
  'is_watched',
  'rating',
] as const

/** `watch-date-<epoch>`, in seconds (or milliseconds), as a UTC day. */
const epochDay = (key: string): string | null => {
  const digits = /^watch-date-([0-9]+)$/.exec(pyStrip(key))?.[1]
  if (digits === undefined) return null
  const epoch = Number(digits)
  const date = new Date(epoch < 1e11 ? epoch * 1000 : epoch)
  return Number.isNaN(date.getTime()) ? null : dayOf(date.toISOString())
}

/** A title without case, accents or punctuation, as the resolution
 * compares them. */
const titleKey = (title: string): string =>
  Array.from(casefold(title).normalize('NFKD'))
    .filter((char) => isalnum(char))
    .join('')

/** The film's name for the resolution: TV Time's own when it is the
 * English slug's (the slug only drops case and punctuation); otherwise,
 * as for a title localized to Korean, the slug's words. */
const filmName = (alphaKey: string, localized: string): string => {
  const slug = pyStrip(alphaKey).replace(/^[a-z]+-alpha-/, '')
  const words = slug.split('-').filter(Boolean).join(' ')
  if (words === '') return localized
  return localized !== '' && titleKey(localized) === titleKey(words)
    ? localized
    : words
}

/** The year `release_date` starts with; null for TV Time's `0001-01-01`. */
const releaseYear = (value: string): number | null => {
  const year = Number(/^([0-9]{4})-/.exec(pyStrip(value))?.[1])
  return Number.isInteger(year) && year >= 1870 ? year : null
}

/** One watch: its day, whether the backup gave the watch date (not the day
 * the entry was created), and whether it was a rewatch (#609). */
interface Viewing {
  readonly day: string
  readonly dated: boolean
  readonly rewatch: boolean
}

interface Watch {
  readonly name: string
  readonly year: number | null
  readonly imdb: string | null
  /** The days she watched it, in the file's order. */
  readonly watched: Viewing[]
  /** The day she put it on the list, when she did. */
  listed: string | null
  /** On the Notas' 1 to 5. */
  rating: number | null
}

const rowsOf = (films: Iterable<Watch>): LetterboxdRow[] =>
  [...films].flatMap((film) => {
    const base = {
      name: film.name,
      year: film.year,
      review: null,
      tags: [],
      tmdb: null,
      origin: ORIGIN,
      factKind: TVTIME_KIND,
      imdb: film.imdb,
    } as const
    const latest = film.watched.reduce<string | null>(
      (last, { day }) => (last === null || day > last ? day : last),
      null,
    )
    const rows: LetterboxdRow[] = film.watched.map(
      ({ day, dated, rewatch }) => ({
        ...base,
        file: 'diary',
        date: day,
        watchedOn: dated ? day : null,
        rewatch,
        rating: day === latest ? film.rating : null,
      }),
    )
    if (film.listed !== null)
      rows.push({
        ...base,
        file: 'watchlist',
        date: film.listed,
        watchedOn: null,
        rating: null,
      })
    return rows
  })

/** The film ratings of the GDPR export's ratings files, by `uuid`. */
const gdprRatings = (
  zip: Zip,
  paths: readonly string[],
  name: string,
): Map<string, number> => {
  const ratings = new Map<string, number>()
  for (const path of paths)
    for (const { row } of ratingsReader(zip, path, name).rows()) {
      if (pyStrip(row.get('episode_id') ?? '') !== '') continue
      const uuid = pyStrip(row.get('uuid') ?? '')
      const rating = voteLevel(row.get('vote_key') ?? '')
      if (uuid !== '' && rating !== undefined) ratings.set(uuid, rating)
    }
  return ratings
}

const readGdpr = (
  zip: Zip,
  records: string,
  ratingFiles: readonly string[],
  name: string,
): LetterboxdRow[] => {
  const reader = new CsvDictReader(csvText(zip, records, name))
  const columns = new Set(reader.fieldnames ?? [])
  if (RECORD_COLUMNS.some((column) => !columns.has(column)))
    throw invalid(
      `${name}: ${RECORDS} sem as colunas ${RECORD_COLUMNS.slice(0, -1).join(', ')} e ${RECORD_COLUMNS.at(-1)}`,
    )
  const films = new Map<string, Watch>()
  for (const { row } of reader.rows()) {
    const get = (column: string) => pyStrip(row.get(column) ?? '')
    const type = get('type')
    if (get('entity_type') !== 'movie') continue
    if (type !== 'watch' && type !== 'rewatch' && type !== 'towatch') continue
    const uuid = get('uuid')
    const title = filmName(get('alpha_range_key'), get('movie_name'))
    const watchedOn = epochDay(get('watch_date_range_key'))
    const day = watchedOn ?? dayOf(get('created_at'))
    if (uuid === '' || title === '' || day === null) continue
    let film = films.get(uuid)
    if (film === undefined) {
      film = {
        name: title,
        year: releaseYear(get('release_date')),
        imdb: null,
        watched: [],
        listed: null,
        rating: null,
      }
      films.set(uuid, film)
    }
    if (type === 'towatch') film.listed = day
    else
      film.watched.push({
        day,
        dated: watchedOn !== null,
        rewatch: type === 'rewatch',
      })
  }
  for (const [uuid, rating] of gdprRatings(zip, ratingFiles, name)) {
    const film = films.get(uuid)
    if (film !== undefined) film.rating = rating
  }
  return rowsOf(films.values())
}

const readLiberator = (
  zip: Zip,
  movies: string,
  name: string,
): LetterboxdRow[] => {
  const films: Watch[] = []
  for (const entry of jsonList(zip, movies, name, 'filmes')) {
    const imdb = field(field(entry, 'id'), 'imdb')
    const title = field(entry, 'title')
    const added = dayOf(field(entry, 'created_at'))
    const rating = field(entry, 'rating')
    const year = field(entry, 'year')
    const film: Watch = {
      name: typeof title === 'string' ? pyStrip(title) : '',
      // The app export's (#796); the Liberator has none.
      year: typeof year === 'number' ? releaseYear(`${year}-`) : null,
      imdb: typeof imdb === 'string' && TCONST.test(imdb) ? imdb : null,
      watched: [],
      listed: null,
      rating:
        typeof rating === 'number' &&
        Number.isInteger(rating) &&
        rating >= 1 &&
        rating <= 10
          ? rating / 2
          : null,
    }
    if (film.name === '' && film.imdb === null) continue
    if (field(entry, 'is_watched') === true) {
      const watchedOn = dayOf(field(entry, 'watched_at'))
      const day = watchedOn ?? added
      if (day !== null)
        film.watched.push({ day, dated: watchedOn !== null, rewatch: false })
    } else film.listed = added
    if (film.watched.length > 0 || film.listed !== null) films.push(film)
  }
  return rowsOf(films)
}

/** The shows on her watchlist whose tconst a kept copy holds, as watchlist
 * rows: a raw backup gives none, the import resolves its shows first. */
const listedRows = ({ listed }: TvTimeShows): LetterboxdRow[] =>
  listed.flatMap(({ show, date }) =>
    show.resolved === null
      ? []
      : [
          {
            file: 'watchlist',
            name: show.name ?? show.resolved,
            year: null,
            date,
            watchedOn: null,
            rating: null,
            review: null,
            tags: [],
            tmdb: null,
            origin: ORIGIN,
            factKind: TVTIME_KIND,
            imdb: show.resolved,
          },
        ],
  )

const showMembers = (members: BackupMembers): ShowMembers =>
  members.kind === 'gdpr'
    ? { kind: 'gdpr', v2: members.v2, ratings: members.ratings }
    : { kind: 'liberator', shows: members.shows }

/** The backup as a ZIP: the app's own export (#796), zipped or one of its
 * files alone, becomes the Liberator's; the Liberator's `movies.json` sent
 * alone (the MCP takes only that, so the GDPR export never goes through
 * the chat) is put in one; a ZIP is as it came. A file of the app export
 * that breaks the format throws `invalid_file`. */
export const tvTimeZip = (name: string, content: Uint8Array): Uint8Array => {
  let liberator: Uint8Array | null
  try {
    liberator = appExportAsLiberator(name, content)
  } catch (error) {
    if (error instanceof CsvError) throw invalid(`${name}: ${error.message}`)
    throw error
  }
  if (liberator !== null) return liberator
  return name.toLowerCase().endsWith('.json')
    ? zipStored([{ name: MOVIES, content }])
    : content
}

/** The Séries de TV of a TV Time backup (#517): its episodes and the shows
 * on her watchlist. A file that breaks the format throws `invalid_file`. */
export const readTvTimeShows = (
  name: string,
  content: Uint8Array,
): TvTimeShows =>
  withZip(name, content, (zip) =>
    readShows(zip, showMembers(membersOf(zip, name)), name),
  )

/** The rows of a TV Time backup: `name` is the file's name, for the
 * messages. A file that breaks the format throws `invalid_file`. */
export const readTvTimeBackup = (
  name: string,
  content: Uint8Array,
): LetterboxdRow[] =>
  withZip(name, content, (zip) => {
    const members = membersOf(zip, name)
    const shows = listedRows(readShows(zip, showMembers(members), name))
    if (members.kind === 'gdpr')
      return [
        ...(members.records === undefined
          ? []
          : readGdpr(zip, members.records, members.ratings, name)),
        ...shows,
      ]
    return [
      ...(members.movies === undefined
        ? []
        : readLiberator(zip, members.movies, name)),
      ...shows,
    ]
  })

/** The GDPR export's film rows, and the ratings of those films and of the
 * episodes the v2 rows have. */
const keptGdpr = (
  zip: Zip,
  members: Extract<BackupMembers, { kind: 'gdpr' }>,
  name: string,
) => {
  const films = new Set<string>()
  const kept: { name: string; content: Uint8Array }[] = []
  if (members.records !== undefined)
    kept.push({
      name: members.records,
      content: keptCsv(
        zip,
        members.records,
        name,
        KEPT_RECORD_COLUMNS,
        (get) => {
          if (get('entity_type') !== 'movie') return false
          films.add(get('uuid'))
          return true
        },
      ),
    })
  for (const path of members.ratings)
    kept.push({
      name: path,
      content: keptRatings(zip, path, name, films, members.v2),
    })
  return kept
}

/** The Liberator's films with the IMDb id and the fields the reader takes. */
const keptLiberator = (zip: Zip, movies: string | undefined, name: string) =>
  movies === undefined
    ? []
    : [
        jsonMember(
          movies,
          jsonList(zip, movies, name, 'filmes').map((entry) => {
            const imdb = field(field(entry, 'id'), 'imdb')
            return {
              ...(imdb !== undefined && { id: { imdb } }),
              ...Object.fromEntries(
                KEPT_MOVIE_FIELDS.filter(
                  (key) => field(entry, key) !== undefined,
                ).map((key) => [key, field(entry, key)]),
              ),
            }
          }),
        ),
      ]

/** The copy the import keeps: a ZIP with only the members the readers
 * open, and of them only the films, the shows and what the readers take,
 * with the tconst of each show `resolved` has (by TheTVDB id). Credentials
 * and the account's ids never reach filmes-dados. Call it after
 * `readTvTimeBackup`, which reports a bad file. */
export const keptTvTimeBackup = (
  name: string,
  content: Uint8Array,
  resolved: ReadonlyMap<string, string> = new Map(),
): Uint8Array =>
  withZip(name, content, (zip) => {
    const members = membersOf(zip, name)
    const order = zip.names()
    return zipStored(
      [
        ...(members.kind === 'gdpr'
          ? keptGdpr(zip, members, name)
          : keptLiberator(zip, members.movies, name)),
        ...keptShowMembers(zip, showMembers(members), name, resolved),
      ].sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)),
    )
  })
