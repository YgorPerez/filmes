import { Effect } from 'effect'
import { isIsoDate } from '../compat/text.ts'
import { DataStore, type Author } from '../data/DataStore.ts'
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
import { bringEntries, titlesOf, type Placing } from './service-sync.ts'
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

function seriesOf(json: unknown, today: string) {
  const entries: ServiceEntry[] = []
  const items: unknown[] = []
  const ignored = new Set<unknown>()
  const excluded = new Set<unknown>()
  for (const kind of ['shows', 'anime']) {
    for (const item of list(field(json, kind))) {
      if (field(item, 'anime_type') === 'movie') continue
      const show = field(item, 'show')
      if (
        [item, show].some(
          (row) =>
            field(row, 'adult') === true || field(row, 'is_adult') === true,
        )
      ) {
        excluded.add(item)
        continue
      }
      const changes = simklShowChanges(item, kind === 'anime')
      const [entry] = titlesOf(
        { numbers: kind === 'anime' ? ANIME_NUMBERS : SIMKL_NUMBERS },
        { changes, whole: true, cursor: null },
        new Map(),
        today,
        'file',
      ).entries
      if (field(item, 'is_rewatch') === true || !entry) ignored.add(item)
      if (entry) {
        items.push(item)
        entries.push(entry)
      }
    }
  }
  return { entries, items, excluded, ignored }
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

// A Map keeps the first insertion position on replacement. The order of
// the last occurrences decides between aliases once titles are placed.
function remember<A>(latest: Map<string, A>, key: string, value: A) {
  latest.delete(key)
  latest.set(key, value)
}

/** Removing one backup leaves the last other copy of each show. */
export const remainingSimklSeries = Effect.fnUntraced(function* (
  person: Person,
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
  const found = yield* placeSeries(
    backups.flatMap((b) => b.series.entries),
    author,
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

function bringSeries(incoming: readonly Placing[], omitted: number) {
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
    const episodes = placing.length
      ? (yield* bringEntries(db, person, 'simkl', 'file', placing)).episodes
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
  const placing = yield* placeSeries(series.entries, input.author)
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
  const adults = new Set(
    placing
      .filter((one) => one.match.kind === 'adult')
      .map((one) => one.entry.key),
  )
  // Only remove rows from an already filtered copy. Rebuilding it from
  // the upload could restore previously redacted names or adult series.
  const redact = (bytes: Uint8Array) => {
    const saved = readSimklBackup('SimklBackup.json', bytes).json
    const previous = seriesOf(saved, today)
    for (const [i, entry] of previous.entries.entries())
      if (adults.has(entry.key)) previous.excluded.add(previous.items[i])
    if (!previous.excluded.size) return bytes
    const keep = (item: unknown) => !previous.excluded.has(item)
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
    bringSeries([...latest.values()], omitted),
    adults.size ? redact : undefined,
  )
})
