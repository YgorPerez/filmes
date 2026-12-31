import { Effect } from 'effect'
import { isIsoDate, factId } from '../compat/text.ts'
import { DataStore } from '../data/DataStore.ts'
import { parsedOnce } from '../data/read-once.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type Connection } from '../sqlite/Sqlite.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'
import {
  isServiceId,
  SERVICE_NAMES,
  type ServiceId,
} from '../sources/service-ids.ts'
import {
  meanPartRating,
  partRatingSlugs,
  readPartRatings,
} from './part-ratings.ts'
import { endShowStates } from './show-states.ts'

// The episode history [episode history] of a Pessoa (#513): her file `episodes/<slug>.md` on the DataStore, one
// line per watched Episódio under `## Episódios vistos`, in Portuguese like the Pessoa's body:
//
//     - 2026-11-20 · conversa com o Dono · Vila Serena (tt9050701) · T1E1 Chegada (tt9050711) · nota 8
//     - 2026-11-20 · conversa com o Dono · Vila Serena (tt9050701) · T1E2 A Maré Volta (tt9050712) · sem data
//
// that is: the day she watched it (or, with `sem data`, the day it was marked), the Fonte, the Série de TV and the
// episode with their tconsts, and her episode rating from 1 to 10 when she gave one. An episode is one Fato however
// many times it is marked: one line per episode.

const EPISODES_FOLDER = 'episodes'

export const episodesFile = (slug: string): string =>
  `${EPISODES_FOLDER}/${slug}.md`

const TITLE = '## Episódios vistos'

/** A watched Episódio, a line of the file. */
export interface WatchedEpisode {
  /** When she watched it; the day it was marked when `undated`. */
  readonly date: string
  readonly undated: boolean
  /** A Nota without a watch, distinct from a real watch with an unknown date. */
  readonly ratingOnly?: boolean
  /** A connected service may supply the rating independently of the watch. */
  readonly ratingService?: ServiceId | 'finder' | undefined
  /** The day a Finder edit changed the score, independent of the watch date. */
  readonly ratedOn?: string | undefined
  /** Account score known at edit time, until the account changes it. */
  readonly replacedRating?: { service: ServiceId; rating: number } | undefined
  /** If this mark assigned a rating, the value to put back on undo. */
  readonly beforeWatch?: number | null
  readonly beforeRatingService?: ServiceId | 'finder' | undefined
  readonly source: string
  /** The Série de TV (tt...). */
  readonly show: string
  readonly showLabel: string
  /** The episode (tt...). */
  readonly episode: string
  readonly episodeLabel: string
  /** Her episode rating, 1 to 10. */
  readonly rating: number | null
}

const LINE = new RegExp(
  '^- (?<date>[0-9]{4}-[0-9]{2}-[0-9]{2}) · (?<source>.+?) · (?<showLabel>.+?) \\((?<show>tt[0-9]+)\\)' +
    ' · (?<episodeLabel>.+?) \\((?<episode>tt[0-9]+)\\)' +
    '(?<undated> · sem data)?(?<ratingOnly> · só nota)?(?: · nota (?<rating>[0-9]+(?:,[0-9]+)?))?' +
    '(?: · antes (?<beforeWatch>sem nota|[0-9]+(?:,[0-9]+)?)(?: de (?<beforeRatingService>[a-z]+))?)?' +
    '(?: · avaliado em (?<ratedOn>[0-9]{4}-[0-9]{2}-[0-9]{2}))?' +
    '(?: · substituiu (?<replacedRating>[0-9]+(?:,[0-9]+)?) de (?<replacedService>[a-z]+))?' +
    '(?: · nota de (?<ratingService>[a-z]+))?$',
  'u',
)

/** A label as a line keeps it: no separator inside. */
const clean = (label: string) => label.replaceAll(' · ', ' - ')

const episodeLine = (e: WatchedEpisode): string => {
  const fields = [
    e.date,
    e.source,
    `${clean(e.showLabel)} (${e.show})`,
    `${clean(e.episodeLabel)} (${e.episode})`,
  ]
  if (e.ratingOnly) fields.push('só nota')
  else if (e.undated) fields.push('sem data')
  if (e.rating !== null)
    fields.push(`nota ${String(e.rating).replace('.', ',')}`)
  if (e.beforeWatch !== undefined && !e.ratingOnly)
    fields.push(
      'antes ' +
        (e.beforeWatch === null
          ? 'sem nota'
          : String(e.beforeWatch).replace('.', ',')) +
        (e.beforeRatingService ? ' de ' + e.beforeRatingService : ''),
    )
  if (e.rating !== null && e.ratedOn) fields.push('avaliado em ' + e.ratedOn)
  if (e.replacedRating)
    fields.push(
      'substituiu ' +
        String(e.replacedRating.rating).replace('.', ',') +
        ' de ' +
        e.replacedRating.service,
    )
  if (e.rating !== null && e.ratingService)
    fields.push('nota de ' + e.ratingService)
  return `- ${fields.join(' · ')}`
}

const parseLine = (
  file: string,
  index: number,
  text: string,
): Effect.Effect<WatchedEpisode, EngineError> => {
  const g = LINE.exec(text.trimEnd())?.groups
  if (g === undefined || !isIsoDate(g.date ?? ''))
    return Effect.fail(
      engineError(
        'invalid_data',
        `${file}, linha ${index + 1}: episódio fora do formato: ${text}`,
      ),
    )
  return Effect.succeed({
    date: g.date!,
    undated: g.undated !== undefined || g.ratingOnly !== undefined,
    ...(g.ratingOnly !== undefined && { ratingOnly: true }),
    ...(g.beforeRatingService &&
      (g.beforeRatingService === 'finder' ||
        isServiceId(g.beforeRatingService)) && {
        beforeRatingService: g.beforeRatingService,
      }),
    ...(g.beforeWatch !== undefined && {
      beforeWatch:
        g.beforeWatch === 'sem nota'
          ? null
          : Number(g.beforeWatch.replace(',', '.')),
    }),
    ...(g.ratedOn && isIsoDate(g.ratedOn) && { ratedOn: g.ratedOn }),
    ...(g.replacedRating &&
      g.replacedService &&
      isServiceId(g.replacedService) && {
        replacedRating: {
          service: g.replacedService,
          rating: Number(g.replacedRating.replace(',', '.')),
        },
      }),
    ...(g.ratingService &&
      (g.ratingService === 'finder' || isServiceId(g.ratingService)) && {
        ratingService: g.ratingService,
      }),
    source: g.source!,
    show: g.show!,
    showLabel: g.showLabel!,
    episode: g.episode!,
    episodeLabel: g.episodeLabel!,
    rating: g.rating === undefined ? null : Number(g.rating.replace(',', '.')),
  })
}

export const replacedRating = (previous: WatchedEpisode | undefined) =>
  previous?.ratingService &&
  previous.ratingService !== 'finder' &&
  previous.rating !== null
    ? { service: previous.ratingService, rating: previous.rating }
    : previous?.replacedRating

export const ratingOnMark = (
  previous: WatchedEpisode | undefined,
  rating: number | null,
) =>
  rating === null
    ? {
        rating: previous?.rating ?? null,
        ratingService: previous?.ratingService,
      }
    : {
        rating,
        replacedRating: replacedRating(previous),
        beforeWatch: previous?.rating ?? null,
        beforeRatingService: previous?.ratingService,
      }

/** Undo the watch and only the rating assigned by that same action. */
export const undoWatch = (line: WatchedEpisode): WatchedEpisode[] => {
  if (line.ratingOnly) return [line]
  const { beforeWatch = line.rating, beforeRatingService, ...rest } = line
  const ratingService =
    line.beforeWatch === undefined ? line.ratingService : beforeRatingService
  return beforeWatch === null
    ? []
    : [
        {
          ...rest,
          replacedRating:
            line.beforeWatch === undefined ? line.replacedRating : undefined,
          ratedOn: line.beforeWatch === undefined ? line.ratedOn : undefined,
          rating: beforeWatch,
          ratingService,
          undated: true,
          ratingOnly: true,
        },
      ]
}

/** Her watched episodes, in the file's order; none without a file. */
export const readHistory = (
  slug: string,
): Effect.Effect<readonly WatchedEpisode[], EngineError, DataStore> =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const path = episodesFile(slug)
    const text = yield* store.read(path)
    if (text === null) return []
    return yield* parsedOnce(
      path,
      text,
      parseHistory(yield* store.locate(path), text),
    )
  })

/** The watched episodes of a history file's text; `file` names it in an
 * error. */
export const parseHistory = (
  file: string,
  text: string,
): Effect.Effect<readonly WatchedEpisode[], EngineError> => {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  return Effect.forEach(
    lines.flatMap((line, i) => (line.startsWith('- ') ? [[i, line]] : [])),
    ([i, line]) => parseLine(file, i as number, line as string),
  )
}

/** Writes her history whole; an empty one removes the file. */
export const writeHistory = (
  slug: string,
  episodes: readonly WatchedEpisode[],
): Effect.Effect<void, EngineError, DataStore> =>
  Effect.flatMap(DataStore, (store) =>
    episodes.length === 0
      ? store.remove(episodesFile(slug))
      : store.write(
          episodesFile(slug),
          `${TITLE}\n\n${episodes.map(episodeLine).join('\n')}\n`,
        ),
  )

/** The slugs that have a history file. */
const historySlugs: Effect.Effect<readonly string[], EngineError, DataStore> =
  Effect.map(
    Effect.flatMap(DataStore, (store) => store.list(EPISODES_FOLDER)),
    (paths) =>
      paths
        .map((p) => p.slice(EPISODES_FOLDER.length + 1))
        .filter((name) => name.endsWith('.md') && !name.includes('/'))
        .map((name) => name.slice(0, -3)),
  )

// One watched episode puts the show in ja_vistos. Her own rating of the show wins. Without one, the show has the mean of
// her Notas of its parts (#4189) and, without those either, the median of her episode ratings (#513), with the date and
// the source of the latest. This is the only place that says which one it is.
const DERIVED_RATING_MIN = 3

const median = (sorted: readonly number[]): number => {
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1
    ? sorted[mid]!
    : (sorted[mid - 1]! + sorted[mid]!) / 2
}

/** The latest of the episodes, by date then by line. */
const latest = (episodes: readonly WatchedEpisode[]): WatchedEpisode =>
  episodes.reduce((a, b) => (b.date >= a.date ? b : a))

// A mark on another release (#3377) is on the show the lists have, and its row keeps the episode she marked: `episodios`
// says which release that is.
const insertWatched = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
  history: readonly WatchedEpisode[],
) {
  const { shown } = db.releases()
  for (const e of history)
    yield* db.run(
      `INSERT OR IGNORE INTO episodios_vistos
         (fato_id, pessoa, serie_id, serie_fato_id, episodio_id, data, sem_data, fonte, nota)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      factId('episodios_vistos', slug, e.episode),
      slug,
      shown(e.show),
      factId('series_vistas', slug, shown(e.show)),
      e.episode,
      e.date,
      e.undated ? 1 : 0,
      e.source,
      e.rating,
    )
})

interface DerivedRating {
  /** 1 to 10. */
  readonly rating: number
  readonly date: string
  readonly source: string
}

/** What her episode ratings say of each show. An episode she rated in two releases has the newest rating. */
const byEpisodes = (
  { shown, shownEpisode }: OtherReleases,
  history: readonly WatchedEpisode[],
) => {
  const newest = new Map<string, WatchedEpisode>()
  for (const e of history) {
    if (e.rating === null) continue
    const same = newest.get(shownEpisode(e.episode))
    if (same === undefined || e.date >= same.date)
      newest.set(shownEpisode(e.episode), e)
  }
  const shows = Map.groupBy([...newest.values()], (e) => shown(e.show))
  return new Map<string, DerivedRating>(
    [...shows].flatMap(([show, episodes]) => {
      if (episodes.length < DERIVED_RATING_MIN) return []
      const { date, source } = latest(episodes)
      const ratings = episodes.map((e) => e.rating!).sort((a, b) => a - b)
      return [[show, { rating: median(ratings), date, source }] as const]
    }),
  )
}

/** The derived Notas of her shows with no Nota of their own. */
const refreshDerived = (
  db: Connection,
  slug: string,
  history: readonly WatchedEpisode[],
) =>
  Effect.gen(function* () {
    yield* db.run(
      "DELETE FROM notas WHERE pessoa = ? AND fato_id LIKE 'notas_de_episodios:%'",
      slug,
    )
    const releases = db.releases()
    const parts = Map.groupBy(yield* readPartRatings(slug), ({ show }) =>
      releases.shown(show),
    )
    const derived = byEpisodes(releases, history)
    for (const [show, ratings] of parts)
      derived.set(show, {
        rating: meanPartRating(releases, ratings),
        date: ratings[0]!.date,
        source: ratings[0]!.source,
      })
    for (const [show, { rating, date, source }] of derived) {
      const own = yield* db.get(
        'SELECT 1 AS found FROM notas WHERE pessoa = ? AND filme_id = ?',
        slug,
        show,
      )
      if (own !== undefined) continue
      yield* db.run(
        "INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte, tipo) VALUES (?, ?, ?, ?, ?, ?, 'nota')",
        factId('notas_de_episodios', slug, show),
        slug,
        show,
        rating / 2,
        date,
        source,
      )
    }
  })

/** Replaces her episode rows with her file's, and her derived Notas. */
export const syncEpisodes = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
) {
  const history = yield* readHistory(slug)
  yield* db.run('DELETE FROM episodios_vistos WHERE pessoa = ?', slug)
  yield* insertWatched(
    db,
    slug,
    history.filter((line) => !line.ratingOnly),
  )
  yield* refreshDerived(db, slug, history)
})

/** The instant of each watch an import brought, by its episode; `undefined` where the source gives only a day. */
type ImportedAt = ReadonlyMap<string, number | undefined>

/** Whether her new line says she watched after the mark of `on` and `at`. One she gives in the app is later than a mark of
 * that day or before; an import may bring it only now, so there the instant decides or, with none, a later day. */
const watchedAfter = (
  line: WatchedEpisode,
  { date: on, at }: { readonly date: string; readonly at: number },
  imported: ImportedAt | undefined,
) => {
  if (!imported) return line.date >= on
  const watched = imported.get(line.episode)
  if (watched !== undefined) return watched > at
  return !line.undated && line.date > on
}

// Keep receipts in the same document transaction as history. An empty entry
// remains a completed request even after undo. Never persist device credentials.
export const receiptsFor = Effect.fnUntraced(function* (slug: string) {
  const store = yield* DataStore
  const path = 'episode-receipts/' + slug + '.json'
  const raw = yield* store.read(path)
  const entries: Record<string, string[]> = raw
    ? (JSON.parse(raw) as Record<string, string[]>)
    : {}
  const save = () => store.write(path, JSON.stringify(entries) + '\n')
  return { entries, save }
})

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

/** Keeps her history after a change and syncs her rows. Every new watch comes through here, a mark, the player's, a
 * Sessão's or an import's (`imported`), so it is here that one ends a Pausado or a Larguei (#4190). */
export const saveHistory = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
  lines: readonly WatchedEpisode[],
  {
    imported,
    replacingSession,
  }: { imported?: ImportedAt; replacingSession?: string } = {},
) {
  const had = new Map(
    (yield* readHistory(slug))
      .filter((line) => !line.ratingOnly)
      .map((line) => [line.episode, line]),
  )
  const added = lines.filter(
    (line) => !line.ratingOnly && !had.has(line.episode),
  )
  const gone = new Set(had.keys())
  const updated = lines.map((line) => {
    if (!line.ratingOnly) gone.delete(line.episode)
    // A later edit is independent of the marking that assigned the first rating.
    const before = had.get(line.episode)
    if (
      line.beforeWatch === undefined ||
      line.source === replacingSession ||
      !before ||
      line.rating === before.rating
    )
      return line
    const { beforeWatch: _prior, beforeRatingService: _owner, ...edited } = line
    return edited
  })
  // Every removal retires the original receipt, including one synced from a service.
  if (gone.size) {
    const book = yield* receiptsFor(slug)
    if (revokeAdditions(book.entries, gone)) yield* book.save()
  }
  yield* writeHistory(slug, updated)
  if (added.length > 0) {
    const { same } = db.releases()
    yield* endShowStates(slug, (mark) =>
      added.some(
        (e) => same(e.show, mark.show) && watchedAfter(e, mark, imported),
      ),
    )
  }
  yield* syncEpisodes(db, slug)
})

/** Load after film ratings so a show's own rating takes precedence. */
export const loadEpisodes = Effect.fnUntraced(function* (db: Connection) {
  const slugs = new Set([...(yield* historySlugs), ...(yield* partRatingSlugs)])
  for (const slug of slugs) yield* syncEpisodes(db, slug)
})
export const reloadEpisodes = Effect.flatMap(Sqlite, (sqlite) =>
  sqlite.write(loadEpisodes),
)

const { trakt: _kept, ...LEAVING } = SERVICE_NAMES
const FROM_SERVICE = new RegExp(`^(?:${Object.values(LEAVING).join('|')}) de `)

/** The line, now also of `source`: one a connected service brought goes when she disconnects it (#4197), so whoever says the
 * same Episódio after it, she or an import, becomes its Fonte. */
export const alsoFrom = (
  line: WatchedEpisode,
  source: string,
): WatchedEpisode =>
  FROM_SERVICE.test(line.source) && !FROM_SERVICE.test(source)
    ? { ...line, source }
    : line

// Preserve the original date and source on retries. An import without a viewing date uses its import day.
export interface ImportedEpisode extends Omit<
  WatchedEpisode,
  'source' | 'undated'
> {
  readonly undated?: boolean
  /** The instant she watched it, when the source says it. */
  readonly at?: number
  /** Whether its rating takes the place of `had`, on a line of the same
   * source; always, without it. */
  readonly replaces?: (had: number) => boolean
}

/** Finds her line of an episode: the one with its id, else the newest under another id of the work (#3377). `add` puts a
 * new line at the end of `lines`. */
export const episodeLines = (
  { shownEpisode }: OtherReleases,
  lines: WatchedEpisode[],
) => {
  const exact = new Map<string, number>()
  const newest = new Map<string, number>()
  const index = (line: WatchedEpisode, at: number) => {
    exact.set(line.episode, at)
    const work = shownEpisode(line.episode)
    if (line.date >= (lines[newest.get(work) ?? -1]?.date ?? ''))
      newest.set(work, at)
  }
  lines.forEach(index)
  return {
    at: (episode: string) =>
      exact.get(episode) ?? newest.get(shownEpisode(episode)),
    add: (line: WatchedEpisode) => index(line, lines.push(line) - 1),
  }
}

/** Merges the episodes into her history and syncs her episode rows (and
 * her derived Notas, which a show Nota of the import may now replace). */
export const mergeImportedEpisodes = Effect.fnUntraced(function* (
  db: Connection,
  slug: string,
  source: string,
  episodes: readonly ImportedEpisode[],
) {
  const lines = [...(yield* readHistory(slug))]
  // An episode she has under another release's id (#3377) is there already.
  const held = episodeLines(db.releases(), lines)
  let added = 0
  let rated = 0
  let shared = 0
  const imported = new Map<string, number | undefined>()
  for (const { at, ...e } of episodes) {
    const i = held.at(e.episode)
    if (i === undefined) {
      held.add({ ...e, source, undated: e.undated ?? false })
      imported.set(e.episode, at)
      added += 1
      if (e.rating !== null) rated += 1
      continue
    }
    const previous = lines[i]!
    if (previous.ratingOnly && !e.ratingOnly) {
      const rating =
        previous.source === source &&
        (previous.rating === null || (e.replaces?.(previous.rating) ?? true))
          ? (e.rating ?? previous.rating)
          : (previous.rating ?? e.rating)
      lines[i] = {
        ...e,
        source,
        undated: e.undated ?? false,
        rating,
        ratingService:
          rating === previous.rating
            ? (previous.ratingService ?? 'finder')
            : e.ratingService,
      }
      imported.set(e.episode, at)
      added += 1
      if (rating !== previous.rating) rated += 1
      continue
    }
    const line = alsoFrom(previous, source)
    if (line !== lines[i]) {
      lines[i] = line
      shared += 1
    }
    if (e.rating === null || line.rating === e.rating) continue
    const mayRate =
      line.rating === null ||
      ((e.ratingService
        ? line.ratingService === e.ratingService
        : line.source === source) &&
        (e.replaces?.(line.rating) ?? true))
    if (!mayRate) continue
    lines[i] = { ...line, rating: e.rating, ratingService: e.ratingService }
    rated += 1
  }
  if (added + rated + shared > 0)
    yield* saveHistory(db, slug, lines, { imported })
  else yield* syncEpisodes(db, slug)
  return { added, rated }
})
