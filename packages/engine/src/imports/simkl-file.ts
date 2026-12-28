import { Effect } from 'effect'
import { isIsoDate } from '../compat/text.ts'
import { DataStore, type Author } from '../data/DataStore.ts'
import { resolvePerson } from '../people/people.ts'
import type { Person } from '../people/Person.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Run } from '../runtime/Run.ts'
import { field, list } from '../sources/json.ts'
import { SIMKL_NUMBERS, simklShowChanges } from '../sources/simkl-service.ts'
import { readSimklBackup, saveSimkl, type SimklImportInput } from './backups.ts'
import {
  entryIdentity,
  readServiceList,
  readUnmatched,
  type ServiceEntry,
} from './service-list.ts'
import { matchEntries } from './service-match.ts'
import { bringEntries, type Placing } from './service-sync.ts'
import { titlesOf } from './service-titles.ts'
import { attempt, storedImports, replaceStoredImport } from './stored.ts'

// In older backups without a Simkl number, IMDb and TV databases can
// identify the entire series. Keep each anime part until it is placed.
const ANIME_NUMBERS = [
  'simkl',
  'mal',
  'anilist',
  'anidb',
  'kitsu',
  'imdb',
  'tmdb',
  'tvdb',
] as const

// The numbers that name one series alone. Several parts of an anime can
// share the IMDb, TMDB or TheTVDB number.
const SERIES_NUMBERS = {
  show: SIMKL_NUMBERS,
  anime: ANIME_NUMBERS.slice(0, 5),
}

const ownNumbers = ({ key, ids, anime }: ServiceEntry) => [
  key,
  ...SERIES_NUMBERS[anime ? 'anime' : 'show'].flatMap((base) =>
    ids[base] === undefined ? [] : [base + ':' + ids[base]],
  ),
]

function seriesOf(json: unknown, today: string) {
  const entries: ServiceEntry[] = []
  const adults: ServiceEntry[] = []
  const bare: ServiceEntry[] = []
  const items: unknown[] = []
  const ignored = new Set<unknown>()
  const excluded = new Set<unknown>()
  for (const kind of ['shows', 'anime']) {
    for (const item of list(field(json, kind))) {
      if (field(item, 'anime_type') === 'movie') continue
      const show = field(item, 'show')
      const entryOf = (row: unknown) =>
        titlesOf(
          { numbers: kind === 'anime' ? ANIME_NUMBERS : SIMKL_NUMBERS },
          {
            changes: simklShowChanges(row, kind === 'anime'),
            whole: true,
            cursor: null,
          },
          new Map(),
          today,
          'file',
        ).entries[0]
      const entry = entryOf(item)
      // A row with nothing of hers still says which numbers are one series.
      const named = entry ?? entryOf({ show, status: 'watching' })
      if (
        [item, show].some(
          (row) =>
            field(row, 'adult') === true || field(row, 'is_adult') === true,
        )
      ) {
        excluded.add(item)
        if (named) adults.push(named)
        continue
      }
      if (field(item, 'is_rewatch') === true || !entry) ignored.add(item)
      if (entry) {
        items.push(item)
        entries.push(entry)
      } else if (named) bare.push(named)
    }
  }
  return { entries, items, adults, bare, excluded, ignored }
}

// The kept copy is also part of her export. Apply the same privacy rules
// to the series in it as to the waiting list, including inside a ZIP.
function keptContent(
  content: Uint8Array,
  json: unknown,
  { items, excluded, ignored }: ReturnType<typeof seriesOf>,
  placing: readonly Placing[],
) {
  if (
    !excluded.size &&
    !ignored.size &&
    placing.every(({ match }) => match.kind === 'kept' && match.named)
  )
    return content
  const matches = new Map(placing.map((one, i) => [items[i], one]))
  const safe = (item: unknown) => {
    if (excluded.has(item) || ignored.has(item)) return []
    const one = matches.get(item)
    if (!one) return field(item, 'anime_type') === 'movie' ? [item] : []
    if (one.match.kind === 'adult') return []
    if (one.match.named) return [item]
    return [
      {
        status: field(item, 'status'),
        last_watched_at: field(item, 'last_watched_at'),
        user_rated_at: field(item, 'user_rated_at'),
        added_to_watchlist_at: field(item, 'added_to_watchlist_at'),
        user_rating: field(item, 'user_rating'),
        seasons: field(item, 'seasons'),
        show: { ids: one.entry.ids },
      },
    ]
  }
  return Buffer.from(
    JSON.stringify({
      movies: list(field(json, 'movies')),
      shows: list(field(json, 'shows')).flatMap(safe),
      anime: list(field(json, 'anime')).flatMap(safe),
    }),
  )
}

const placeSeries = Effect.fnUntraced(function* (
  entries: readonly ServiceEntry[],
  author: Author,
) {
  const matches = yield* matchEntries(entries, author)
  return entries.map((entry, i) => ({ entry, match: matches[i]! }))
})

const adultsOf = (placing: readonly Placing[]) =>
  placing.flatMap(({ entry, match }) => (match.kind === 'adult' ? [entry] : []))

type Numbers = ReadonlySet<string>

const imdbOf = (numbers: Numbers) =>
  [...numbers].filter((number) => number.startsWith('imdb:'))

// A wrong number shared by two shows does not make them one when their
// IMDb numbers differ.
function sameSeries(a: Numbers, b: Numbers) {
  if (![...b].some((number) => a.has(number))) return false
  const [one, other] = [imdbOf(a), imdbOf(b)]
  return !one.length || !other.length || other.some((number) => a.has(number))
}

function byNumber(series: Iterable<Numbers>) {
  const index = new Map<string, Numbers[]>()
  for (const one of series)
    for (const number of one) {
      const there = index.get(number)
      if (there) there.push(one)
      else index.set(number, [one])
    }
  return index
}

// One row may say what another row or copy of the same series does not,
// and two of them may share a number only with a third. Simkl's own number
// is never wrong about it, so the rows that share it are one from the start.
function sameSeriesAs(
  adults: readonly ServiceEntry[],
  known: readonly ServiceEntry[],
) {
  const bySimkl = new Map<string, Set<string>>()
  const numbersOf = (entry: ServiceEntry): Numbers =>
    bySimkl.get(entry.ids['simkl'] ?? '') ?? new Set(ownNumbers(entry))
  const rows = [...adults, ...known]
  for (const entry of rows) {
    const { simkl } = entry.ids
    if (simkl === undefined) continue
    const numbers = bySimkl.get(simkl) ?? new Set()
    for (const number of ownNumbers(entry)) numbers.add(number)
    bySimkl.set(simkl, numbers)
  }
  const index = byNumber(new Set(rows.map(numbersOf)))
  const groups: Set<string>[] = []
  const followed = new Set<Numbers>()
  for (const seed of new Set(adults.map(numbersOf))) {
    if (followed.has(seed)) continue
    // A Set also visits what is added to it on the way.
    const group = new Set(seed)
    for (const number of group)
      for (const series of index.get(number) ?? [])
        if (sameSeries(group, series)) {
          followed.add(series)
          for (const one of series) group.add(one)
        }
    groups.push(group)
  }
  const adult = byNumber(groups)
  return (entry: ServiceEntry) => {
    const numbers = numbersOf(entry)
    return [...numbers].some((number) =>
      adult.get(number)?.some((group) => sameSeries(group, numbers)),
    )
  }
}

const hideAdults = (
  placing: readonly Placing[],
  isAdult: (entry: ServiceEntry) => boolean,
) =>
  placing.map((one): Placing =>
    isAdult(one.entry) ? { entry: one.entry, match: { kind: 'adult' } } : one,
  )

// A Map keeps the first insertion position on replacement. The order of
// the last occurrences decides between aliases once titles are placed.
function remember<A>(latest: Map<string, A>, key: string, value: A) {
  latest.delete(key)
  latest.set(key, value)
}

/** Removing one backup leaves the last other copy of each show. The one
 * that goes may be the only one to know that a series is adult. */
export const remainingSimklSeries = Effect.fnUntraced(function* (
  person: Person,
  removed: Person,
  author: Author,
) {
  const { today } = yield* Run
  const backups = yield* storedImports(
    person,
    'simkl',
    (path, content, importedOn, file) =>
      attempt(() => {
        const json = readSimklBackup(path, content).json
        const series = seriesOf(
          json,
          isIsoDate(importedOn) ? importedOn : today,
        )
        return { file, content, json, series }
      }),
  )
  // Classify every copy, including older versions hidden by a later file.
  // Keep network lookups outside the transaction that applies the removal.
  const matched = yield* placeSeries(
    backups.flatMap((b) => b.series.entries),
    author,
  )
  // She may remove a copy that no longer reads. It has nothing to tell.
  const going = yield* storedImports(removed, 'simkl', (path, content) =>
    attempt(() => seriesOf(readSimklBackup(path, content).json, today)),
  ).pipe(Effect.orElseSucceed(() => []))
  const adults = [
    ...going.flatMap((one) => one.adults),
    ...adultsOf(
      yield* placeSeries(
        going.flatMap((one) => one.entries),
        author,
      ),
    ),
    ...backups.flatMap((b) => b.series.adults),
    ...adultsOf(matched),
  ]
  const found = hideAdults(
    matched,
    sameSeriesAs(
      adults,
      [...going, ...backups.map((b) => b.series)].flatMap((one) => [
        ...one.entries,
        ...one.bare,
      ]),
    ),
  )
  const latest = new Map<string, Placing>()
  let offset = 0
  const rewrites: { file: string; clean: Uint8Array }[] = []
  for (const { file, content, json, series } of backups) {
    const placing = found.slice(offset, offset + series.entries.length)
    offset += placing.length
    for (const [i, one] of placing.entries())
      if (!series.ignored.has(series.items[i]))
        remember(latest, one.entry.key, one)
    if (
      !series.excluded.size &&
      !(adults.length && series.ignored.size) &&
      !placing.some((one) => one.match.kind === 'adult')
    )
      continue
    rewrites.push({ file, clean: keptContent(content, json, series, placing) })
  }
  const sanitize = Effect.gen(function* () {
    let updated = person
    for (const { file, clean } of rewrites) {
      const kept = yield* replaceStoredImport(
        updated,
        'simkl',
        file,
        clean,
        'json',
      )
      updated = kept.person
    }
    return updated
  })
  return { series: [...latest.values()], sanitize }
})

function bringSeries(
  incoming: readonly Placing[],
  omitted: number,
  isAdult: (entry: ServiceEntry) => boolean,
) {
  return Effect.fnUntraced(function* (
    db: Connection,
    person: Person,
    replay: { file: string; date: string } | undefined,
  ) {
    const list = yield* readServiceList(person.slug, 'simkl')
    const identity = entryIdentity(db)
    const known = new Set(list.map(identity))
    let adult = omitted
    let placing = incoming
    if (replay) {
      const bytes = yield* (yield* DataStore).readBytes(replay.file)
      if (!bytes) return yield* engineError('invalid_data', 'Backup ausente')
      const retained = yield* attempt(() => {
        const { json } = readSimklBackup(replay.file, bytes)
        const { entries, items, ignored } = seriesOf(json, replay.date)
        return new Map(
          entries.flatMap((entry, i) =>
            ignored.has(items[i]) ? [] : [[entry.key, entry] as const],
          ),
        )
      })
      // Movie-only imports kept the whole backup. Fill missing series
      // without replaying an older copy over newer progress or removals.
      const files = list.filter((entry) => entry.via === 'file')
      const placed = new Set(files.map(identity))
      const keys = new Set(files.map((entry) => entry.key))
      for (const { service, entry } of yield* readUnmatched(person.slug))
        if (service === 'simkl' && entry.via === 'file') keys.add(entry.key)
      placing = incoming.flatMap<Placing>(({ entry, match }) => {
        // Remove a previously unknown row from the waiting list as well.
        if (match.kind === 'adult') return [{ entry, match }]
        const saved = retained.get(entry.key)
        if (!saved || keys.has(entry.key)) return []
        if (match.placed && placed.has(identity({ ...entry, ...match.placed })))
          return []
        const since = isIsoDate(replay.date) ? replay.date : entry.since
        return [{ entry: { ...saved, since }, match }]
      })
    }
    let shows = 0
    let outside = 0
    let unresolvedEpisodes = 0
    for (const { entry, match } of placing) {
      if (match.kind === 'adult') adult++
      else {
        if (!match.placed) outside++
        else {
          const key = identity({ ...entry, ...match.placed })
          if (!known.has(key)) shows++
          known.add(key)
        }
        unresolvedEpisodes += match.left?.watched.length ?? 0
      }
    }
    // Another backup may have brought the same series before it was adult,
    // under a number this one does not have.
    const waiting = (yield* readUnmatched(person.slug)).flatMap((one) =>
      one.service === 'simkl' ? [one.entry] : [],
    )
    const gone = new Set(
      [...list, ...waiting]
        .filter((entry) => entry.via === 'file' && isAdult(entry))
        .map((entry) => entry.key),
    )
    const episodes =
      placing.length || gone.size
        ? (yield* bringEntries(db, person, 'simkl', 'file', placing, gone))
            .episodes
        : 0
    return { shows, episodes, outside, adult, unresolvedEpisodes }
  })
}

export const importSimkl = Effect.fnUntraced(function* (
  input: SimklImportInput,
) {
  const { rows, json } = yield* attempt(() =>
    readSimklBackup(input.original, input.content),
  )
  const { today } = yield* Run
  const series = seriesOf(json, today)
  const matched = yield* placeSeries(series.entries, input.author)
  const adults = [...series.adults, ...adultsOf(matched)]
  const known = [...series.entries, ...series.bare]
  // Older copies may name the same series by other numbers, or know that a
  // series nobody could classify here is adult. Look them up now: no
  // network inside the transaction that cleans them.
  if (
    adults.length ||
    matched.some(({ match }) => match.kind === 'kept' && !match.named)
  ) {
    const stored = yield* storedImports(
      yield* resolvePerson(input.person),
      'simkl',
      (path, bytes) =>
        attempt(() => seriesOf(readSimklBackup(path, bytes).json, today)),
    )
    known.push(...stored.flatMap((one) => [...one.entries, ...one.bare]))
    adults.push(
      ...stored.flatMap((one) => one.adults),
      ...adultsOf(
        yield* placeSeries(
          stored.flatMap((one) => one.entries),
          input.author,
        ),
      ),
    )
  }
  const isAdult = sameSeriesAs(adults, known)
  const placing = hideAdults(matched, isAdult)
  const content = keptContent(input.content, json, series, placing)
  // Match every row before dropping rewatches. Even a repeated key may
  // carry a different title in the export.
  const latest = new Map<string, Placing>()
  let omitted = series.excluded.size
  for (const [i, one] of placing.entries()) {
    if (series.ignored.has(series.items[i])) {
      if (one.match.kind === 'adult') omitted++
    } else remember(latest, one.entry.key, one)
  }
  // Only remove rows from an already filtered copy. Rebuilding it from
  // the upload could restore previously redacted names or adult series.
  const redact = (bytes: Uint8Array) => {
    const saved = readSimklBackup('SimklBackup.json', bytes).json
    const previous = seriesOf(saved, today)
    for (const [i, entry] of previous.entries.entries())
      if (isAdult(entry)) previous.excluded.add(previous.items[i])
    // An ignored row brings nothing, and may name the series.
    if (!previous.excluded.size && !previous.ignored.size) return bytes
    const keep = (item: unknown) =>
      !previous.excluded.has(item) && !previous.ignored.has(item)
    return Buffer.from(
      JSON.stringify({
        movies: list(field(saved, 'movies')),
        shows: list(field(saved, 'shows')).filter(keep),
        anime: list(field(saved, 'anime')).filter(keep),
      }),
    )
  }
  return yield* saveSimkl(
    input,
    content,
    rows,
    bringSeries([...latest.values()], omitted, isAdult),
    adults.length ? redact : undefined,
  )
})
