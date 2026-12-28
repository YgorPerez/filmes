import { Effect } from 'effect'
import type { DataStore } from '../data/DataStore.ts'
import { isMapping, pyStrValue, type YamlValue } from '../data/yaml.ts'
import { LETTERBOXD_RSS_KIND } from '../imports/letterboxd.ts'
import { TRAKT_API_KIND } from '../imports/stored.ts'
import { readPersonBySlug } from '../people/people.ts'
import type { Environment, EngineError } from '../runtime/EngineError.ts'
import type { Sqlite, SqliteError } from '../sqlite/Sqlite.ts'
import {
  wholeHistory,
  type HistoryItem,
  type HistorySourceKind,
} from './history.ts'
import type { SocialItem } from './visibility.ts'

// Bloco do Feed [feed block] (#2960, map #2937, D32): what one Pessoa saw close together. Every watch of her Histórico
// belongs to one block, named by an id that no other watch can change, so a page of the Feed never repeats nor splits one,
// and its Curtidas and comments stay:
//
// - `import-<source>-<day>`: what an import brought, whatever the days she watched. A Fato does not say when it entered, so
//   the day is the one of her import record: the earliest import of that source on or after the watch;
// - `semana-<monday>`: everything else, by the week she watched, or that it entered for "não lembro".
//
// The Letterboxd RSS and the connected Trakt read again and again: only their first read is an import, and what they bring
// later gathers by the week.

/** Where each kind of import record puts its watches. */
const SOURCES: Readonly<Record<string, HistorySourceKind>> = {
  letterboxd: 'letterboxd',
  [LETTERBOXD_RSS_KIND]: 'letterboxd',
  trakt: 'trakt',
  [TRAKT_API_KIND]: 'trakt',
  imdb: 'imdb',
  simkl: 'simkl',
  myanimelist: 'myanimelist',
  kitsu: 'kitsu',
  anilist: 'anilist',
  tvtime: 'tvtime',
  csv: 'csv',
  netflix: 'netflix',
}

/** The kinds read again by themselves. */
const FOLLOWED: ReadonlySet<string> = new Set([
  LETTERBOXD_RSS_KIND,
  TRAKT_API_KIND,
])

type ImportDays = ReadonlyMap<HistorySourceKind, readonly string[]>

/** The days she imported each source, earliest first. */
const importDays = (records: readonly YamlValue[]): ImportDays => {
  const days = new Map<HistorySourceKind, Set<string>>()
  const followed = new Map<string, string>()
  const add = (kind: string, day: string) => {
    const source = SOURCES[kind]
    if (source !== undefined)
      days.set(source, (days.get(source) ?? new Set()).add(day))
  }
  for (const record of records.filter(isMapping)) {
    const kind = pyStrValue(record.get('kind') ?? null)
    // A Trakt snapshot takes the place of the one before and keeps its `since`.
    const day = pyStrValue(record.get('since') ?? record.get('date') ?? null)
    if (!FOLLOWED.has(kind)) add(kind, day)
    else if (day < (followed.get(kind) ?? '9')) followed.set(kind, day)
  }
  for (const [kind, day] of followed) add(kind, day)
  return new Map(
    [...days].map(([source, all]) => [source, [...all].toSorted()]),
  )
}

/** Where a watch sits on the timeline: the day she watched, or the day it entered. */
export const timelineDay = (item: HistoryItem) => item.day ?? item.recorded

/** The Monday of the week of `day`. */
const mondayOf = (day: string) => {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return date.toISOString().slice(0, 10)
}

/** The block of each watch of hers, by her import records. */
export const blockIdsOf = (records: readonly YamlValue[]) => {
  const days = importDays(records)
  return (item: HistoryItem) => {
    const at = timelineDay(item)
    const { kind } = item.source
    const imported = days.get(kind)?.find((day) => at <= day)
    return imported === undefined
      ? `semana-${mondayOf(at)}`
      : `import-${kind}-${imported}`
  }
}

/** The same, for the Pessoa with this slug. */
export const blockIds = (person: string) =>
  Effect.map(readPersonBySlug(person), (found) => blockIdsOf(found.imports))

type Services = DataStore | Environment | Sqlite

/** Every block of hers as the visibility rule sees it, whoever looks: public while someone else sees a film in it. */
export const blockItems = (
  person: string,
): Effect.Effect<
  ReadonlyMap<string, SocialItem>,
  EngineError | SqliteError,
  Services
> =>
  Effect.gen(function* () {
    const own = yield* wholeHistory(person, person)
    if (own.length === 0) return new Map()
    const blockOf = yield* blockIds(person)
    const shown = yield* wholeHistory(person, person, 'follower')
    const items = new Map<string, SocialItem>()
    for (const watch of own)
      items.set(blockOf(watch), {
        owner: person,
        visibility: 'private',
        hidden: false,
      })
    for (const watch of shown)
      items.set(blockOf(watch), {
        owner: person,
        visibility: 'public',
        hidden: false,
      })
    return items
  })
