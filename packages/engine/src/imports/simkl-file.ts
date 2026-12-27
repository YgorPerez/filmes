import { Effect } from 'effect'
import type { Author } from '../data/DataStore.ts'
import type { Person } from '../people/Person.ts'
import type { Connection } from '../sqlite/Sqlite.ts'
import { Run } from '../runtime/Run.ts'
import { field, list } from '../sources/json.ts'
import { SIMKL_NUMBERS, simklShowChanges } from '../sources/simkl-service.ts'
import { readSimklBackup, saveSimkl, type SimklImportInput } from './backups.ts'
import { readServiceList, type ServiceEntry } from './service-list.ts'
import { matchEntries } from './service-match.ts'
import { bringEntries, titlesOf, type Placing } from './service-sync.ts'
import { attempt, storedImports } from './stored.ts'

function seriesOf(json: unknown, today: string) {
  const entries = new Map<string, ServiceEntry>()
  const keys = new Map<unknown, string>()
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
        { numbers: SIMKL_NUMBERS },
        { changes, whole: true, cursor: null },
        new Map(),
        today,
        'file',
      ).entries
      if (!entry) continue
      entries.set(entry.key, entry)
      keys.set(item, entry.key)
    }
  }
  return { entries: [...entries.values()], keys, excluded }
}

// The kept copy is also part of her export. Apply the same privacy rules
// to the series in it as to the waiting list, including inside a ZIP.
function keptContent(
  content: Uint8Array,
  json: unknown,
  { keys, excluded }: ReturnType<typeof seriesOf>,
  placing: readonly Placing[],
) {
  if (
    !excluded.size &&
    placing.every(({ match }) => match.kind === 'kept' && match.named)
  )
    return content
  const matches = new Map(placing.map((one) => [one.entry.key, one]))
  const safe = (item: unknown) => {
    if (excluded.has(item)) return []
    const one = matches.get(keys.get(item) ?? '')
    if (!one) return [item]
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

/** Removing one backup leaves the last other copy of each show. */
export const remainingSimklSeries = Effect.fnUntraced(function* (
  person: Person,
  author: Author,
) {
  const { today } = yield* Run
  const backups = yield* storedImports(person, 'simkl', (path, content) =>
    attempt(() => seriesOf(readSimklBackup(path, content).json, today).entries),
  )
  const latest = new Map(backups.flat().map((entry) => [entry.key, entry]))
  return yield* placeSeries([...latest.values()], author)
})

function bringSeries(placing: readonly Placing[], omitted: number) {
  return Effect.fnUntraced(function* (db: Connection, person: Person) {
    const list = yield* readServiceList(person.slug, 'simkl')
    const known = new Set(list.map((entry) => entry.key))
    let shows = 0
    let outside = 0
    let adult = omitted
    let unresolvedEpisodes = 0
    for (const { entry, match } of placing) {
      if (match.kind === 'adult') adult++
      else {
        if (!match.placed) outside++
        else if (!known.has(entry.key)) shows++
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
  return yield* saveSimkl(
    { ...input, content },
    rows,
    bringSeries(placing, series.excluded.size),
  )
})
