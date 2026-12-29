import { Effect } from 'effect'
import { isIsoDate, factId } from '../compat/text.ts'
import { DataStore } from '../data/DataStore.ts'
import { engineError, type EngineError } from '../runtime/EngineError.ts'
import { Sqlite, type Connection } from '../sqlite/Sqlite.ts'
import type { OtherReleases } from '../catalog/shown-entry.ts'
import {
  isServiceId,
  SERVICE_NAMES,
  type ServiceId,
} from '../sources/service-ids.ts'

// The episode history [episode history] of a Pessoa (#513): her file `episodes/<slug>.md` on the DataStore, one
// line per watched Episódio under `## Episódios vistos`, in Portuguese like the Pessoa's body:
//
//     - 2026-11-20 · conversa com o Dono · Vila Serena (tt9050701) · T1E1 Chegada (tt9050711) · nota 8
//     - 2026-11-20 · conversa com o Dono · Vila Serena (tt9050701) · T1E2 A Maré Volta (tt9050712) · sem data
//
// that is: the day she watched it (or, with `sem data`, the day it was marked), the Fonte, the Série de TV and the
// episode with their tconsts, and her episode rating from 1 to 10 when she gave one. An episode is one Fato however
// many times it is marked: one line per episode.
//
// The anime release (#4182) says more at the end of a line: `só nota` in the place of `sem data` (a rating with no
// watch, which counts as watched nowhere), the rating before the mark, the day of the rating, the account's rating it
// replaced and whose the rating is. They are read and written back, so that this version can follow that one (#5081).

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

/** A rating as a line writes it, and back. */
const decimal = (rating: number) => String(rating).replace('.', ',')
const numberOf = (text: string) => Number(text.replace(',', '.'))

/** The rating she had before the mark, and whose it was. */
const beforeField = ({ beforeWatch, beforeRatingService }: WatchedEpisode) =>
  beforeWatch === undefined
    ? []
    : [
        `antes ${beforeWatch === null ? 'sem nota' : decimal(beforeWatch)}` +
          (beforeRatingService ? ` de ${beforeRatingService}` : ''),
      ]

const replacedField = ({ replacedRating }: WatchedEpisode) =>
  replacedRating
    ? [
        `substituiu ${decimal(replacedRating.rating)} de ${replacedRating.service}`,
      ]
    : []

/** What a line says of her rating, in the order `LINE` reads it. */
const ratingFields = (e: WatchedEpisode): readonly string[] => {
  const rated = (field: string) => (e.rating === null ? [] : [field])
  return [
    ...(e.rating === null ? [] : [`nota ${decimal(e.rating)}`]),
    ...(e.ratingOnly ? [] : beforeField(e)),
    ...(e.ratedOn ? rated(`avaliado em ${e.ratedOn}`) : []),
    ...replacedField(e),
    ...(e.ratingService ? rated(`nota de ${e.ratingService}`) : []),
  ]
}

const episodeLine = (e: WatchedEpisode): string => {
  const fields = [
    e.date,
    e.source,
    `${clean(e.showLabel)} (${e.show})`,
    `${clean(e.episodeLabel)} (${e.episode})`,
  ]
  if (e.ratingOnly) fields.push('só nota')
  else if (e.undated) fields.push('sem data')
  fields.push(...ratingFields(e))
  return `- ${fields.join(' · ')}`
}

type Groups = Readonly<Record<string, string | undefined>>

const isRatingOwner = (name: string): name is ServiceId | 'finder' =>
  name === 'finder' || isServiceId(name)

const ownerIn = <K extends string>(key: K, name: string | undefined) =>
  name !== undefined && isRatingOwner(name)
    ? ({ [key]: name } as Record<K, ServiceId | 'finder'>)
    : {}

const beforeIn = ({ beforeWatch }: Groups) =>
  beforeWatch === undefined
    ? {}
    : {
        beforeWatch: beforeWatch === 'sem nota' ? null : numberOf(beforeWatch),
      }

const replacedIn = ({ replacedRating: rating, replacedService }: Groups) =>
  rating !== undefined &&
  replacedService !== undefined &&
  isServiceId(replacedService)
    ? { replacedRating: { service: replacedService, rating: numberOf(rating) } }
    : {}

/** What the end of a line says of her rating beyond its number. */
const endingOf = (g: Groups) => ({
  ...ownerIn('beforeRatingService', g.beforeRatingService),
  ...beforeIn(g),
  ...(g.ratedOn && isIsoDate(g.ratedOn) && { ratedOn: g.ratedOn }),
  ...replacedIn(g),
  ...ownerIn('ratingService', g.ratingService),
})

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
    ...endingOf(g),
    source: g.source!,
    show: g.show!,
    showLabel: g.showLabel!,
    episode: g.episode!,
    episodeLabel: g.episodeLabel!,
    rating: g.rating === undefined ? null : numberOf(g.rating),
  })
}

const replacedRating = (previous: WatchedEpisode | undefined) =>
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
const undoWatch = (line: WatchedEpisode): WatchedEpisode[] => {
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

/** Whether the line says something this version alone does not write. Without it, a line is marked, rated and taken out
 * as it always was, and the file stays one that an older version reads. */
const hasEnding = (line: WatchedEpisode) =>
  line.ratingOnly === true ||
  line.ratingService !== undefined ||
  line.ratedOn !== undefined ||
  line.replacedRating !== undefined ||
  line.beforeWatch !== undefined

/** What stays of a line when its watch is taken out: a rating she had before it, or a service's. */
export const withoutWatch = (line: WatchedEpisode): WatchedEpisode[] =>
  hasEnding(line) ? undoWatch(line) : []

/** The line with a new rating that `by` gave: she in the Finder on that day, or the source of the line. */
export const rerated = (
  line: WatchedEpisode,
  rating: number,
  by?: { readonly finderOn: string },
): WatchedEpisode => {
  if (!hasEnding(line)) return { ...line, rating }
  // The rating the mark assigned is gone, so undoing the mark no longer takes it back.
  const { beforeWatch: _prior, beforeRatingService: _owner, ...edited } = line
  return {
    ...edited,
    rating,
    ...(by && {
      ratedOn: by.finderOn,
      replacedRating: replacedRating(line),
      ratingService: line.ratingService && 'finder',
    }),
  }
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
    return yield* parseHistory(yield* store.locate(path), text)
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

// One watched episode puts the show in ja_vistos. Without a show rating, take the
// median episode rating and the latest rating's date and source (#513).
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

/** The derived Notas of her shows with no Nota of their own. An episode she rated in two releases has the newest rating. */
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
    const { shown, shownEpisode } = db.releases()
    const newest = new Map<string, WatchedEpisode>()
    for (const e of history) {
      if (e.rating === null) continue
      const same = newest.get(shownEpisode(e.episode))
      if (same === undefined || e.date >= same.date)
        newest.set(shownEpisode(e.episode), e)
    }
    const rated = [...newest.values()]
    for (const [show, episodes] of Map.groupBy(rated, (e) => shown(e.show))) {
      if (episodes.length < DERIVED_RATING_MIN) continue
      const own = yield* db.get(
        'SELECT 1 AS found FROM notas WHERE pessoa = ? AND filme_id = ?',
        slug,
        show,
      )
      if (own !== undefined) continue
      const last = latest(episodes)
      const ratings = episodes.map((e) => e.rating!).sort((a, b) => a - b)
      yield* db.run(
        "INSERT INTO notas (fato_id, pessoa, filme_id, nota, data, fonte, tipo) VALUES (?, ?, ?, ?, ?, ?, 'nota')",
        factId('notas_de_episodios', slug, show),
        slug,
        show,
        median(ratings) / 2,
        last.date,
        last.source,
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

/** Load after film ratings so a show's own rating takes precedence. */
export const loadEpisodes = Effect.fnUntraced(function* (db: Connection) {
  for (const slug of yield* historySlugs) yield* syncEpisodes(db, slug)
})
export const reloadEpisodes = Effect.flatMap(Sqlite, (sqlite) =>
  sqlite.write(loadEpisodes),
)

// Preserve the original date and source on retries. An import without a viewing date uses its import day.
export interface ImportedEpisode extends Omit<
  WatchedEpisode,
  'source' | 'undated'
> {
  readonly undated?: boolean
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

/** Whether the rating of `line` came from `source`, which may then change it. */
const ratedBy = (line: WatchedEpisode, source: string) =>
  line.ratingService === undefined
    ? line.source === source
    : line.ratingService !== 'finder' &&
      source.startsWith(`${SERVICE_NAMES[line.ratingService]} de `)

/** An episode she had only rated and now has watched: it keeps her rating, unless its own service changed it. */
const watchedNow = (
  line: WatchedEpisode,
  e: ImportedEpisode,
  source: string,
): WatchedEpisode => ({
  ...e,
  source,
  undated: e.undated ?? false,
  rating: e.rating !== null && ratedBy(line, source) ? e.rating : line.rating,
  ratingService: line.ratingService ?? 'finder',
})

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
  for (const e of episodes) {
    const i = held.at(e.episode)
    if (i === undefined) {
      held.add({ ...e, source, undated: e.undated ?? false })
      added += 1
      if (e.rating !== null) rated += 1
      continue
    }
    const line = lines[i]!
    if (line.ratingOnly) {
      const watched = watchedNow(line, e, source)
      lines[i] = watched
      added += 1
      if (watched.rating !== line.rating) rated += 1
      continue
    }
    if (e.rating === null || line.rating === e.rating) continue
    const mayRate =
      line.rating === null ||
      (ratedBy(line, source) && (e.replaces?.(line.rating) ?? true))
    if (!mayRate) continue
    lines[i] = rerated(line, e.rating)
    rated += 1
  }
  if (added > 0 || rated > 0) yield* writeHistory(slug, lines)
  yield* syncEpisodes(db, slug)
  return { added, rated }
})
