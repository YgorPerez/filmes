import { labelOfEpisode } from '../catalog/episode-names.ts'
import { Effect } from 'effect'
import { authorOf, DataStore } from '../data/DataStore.ts'
import type { GitError } from '../data/git.ts'
import {
  episodesUpTo,
  episodeVisibility,
  isShown,
  markedCatalog,
  type EpisodeJson,
  defaultShowTitle,
} from '../episodes/actions.ts'
import { sendEpisodesToTrakt, type EpisodesDue } from '../episodes/trakt.ts'
import { currentEpisodes } from '../episodes/move.ts'
import {
  alsoFrom,
  readHistory,
  saveHistory,
  type WatchedEpisode,
} from '../episodes/facts.ts'
import {
  dateOf,
  invalidUsage,
  required,
  type PersonServices,
} from '../people/actions.ts'
import { readPeople } from '../people/people.ts'
import type { EngineError } from '../runtime/EngineError.ts'
import { stillAiring } from '../catalog/episode-calendar.ts'
import type { EngineServices } from '../runtime/Engine.ts'
import type { Run } from '../runtime/Run.ts'
import type { Transport } from '../sources/Source.ts'
import { text } from '../sqlite/row.ts'
import { Sqlite, type Connection, type SqliteError } from '../sqlite/Sqlite.ts'
import {
  BY_HOUSEHOLD,
  readHouseholds,
  writeHousehold,
  type Household,
  type HouseholdEpisode,
} from './Household.ts'
import { reader, requester, visible } from './households.ts'
import { secondOf, type SecondTitle, titlesSql } from '../catalog/title.ts'

// The Progresso da Casa [household progress] (#526): where a Casa stopped in each Série de TV, kept in its own
// document (`episodes`, `Household.ts`). Two things move it:
//
// - a show Sessão whose Presentes include every member of the Casa: its
//   Feedback (`advanceHouseholds`, inside the Feedback's write) adds the
//   furthest episode of the night, with the Sessão as the Fonte; a
//   correction takes the Sessão's entry out first, as it does with the
//   members' histories. A Sessão with a member missing moves nothing.
// - a marking "pela Casa" (`markHouseholdEpisodes`) by a Dono who is a
//   member: up to an episode, in the Casa and in each member's own episode
//   history, where an episode she already had keeps its line. The undo
//   (`unmarkHouseholdEpisodes`) takes out the Casa's entry and the members'
//   lines that marking wrote.
//
// The Casa's Progresso in a show is its furthest entry in watching order (seasons from 1, numbered), and the
// episode after it; a show with none after it is finished.

/** Where the Casa stopped in a show. */
export interface HouseholdShowProgress extends SecondTitle {
  readonly show: string
  readonly title: string
  /** The furthest episode the Casa watched. */
  readonly last: EpisodeJson
  /** The one after it; null when the show is finished. */
  readonly next: EpisodeJson | null
  /** The day of that furthest entry. */
  readonly date: string
  /** "Sessão <id>", or "pela Casa". */
  readonly source: string
  /** The member who marked it "pela Casa"; null for a Sessão. */
  readonly by: string | null
}

export interface HouseholdProgressResult {
  readonly household: string
  /** The shows in progress, the latest first. */
  readonly shows: readonly HouseholdShowProgress[]
  /** The shows it finished, the latest first. */
  readonly finished: readonly HouseholdShowProgress[]
}

type WriteError = EngineError | SqliteError | GitError

/** The Fonte of a member's lines a marking "pela Casa" wrote. */
const memberSource = (slug: string) => `${BY_HOUSEHOLD} ${slug}`

/** The Casa's furthest entry in the show, with the next episode. */
const showProgress = (
  db: Connection,
  show: string,
  entries: readonly HouseholdEpisode[],
) =>
  Effect.gen(function* () {
    // No Pessoa's marks: what one member marked is not next for the Casa (#4950).
    const ordered = (yield* markedCatalog(db, [show], []))(show)
    let at = -1
    let entry: HouseholdEpisode | undefined
    for (const e of entries) {
      const ids = db.releases().episodeIds(e.episode)
      const index = ordered.findIndex((o) => ids.includes(o.episode))
      if (index >= at && index !== -1) {
        at = index
        entry = e
      }
    }
    const last = ordered[at]
    if (entry === undefined || last === undefined) return null
    const row = yield* db.get(
      `SELECT ${titlesSql('filmes')} FROM filmes WHERE id = ?`,
      show,
    )
    const found: HouseholdShowProgress = {
      show,
      title: row === undefined ? show : text(row, 'titulo'),
      ...(row && secondOf(row)),
      last,
      next: ordered.slice(at + 1).find(isShown) ?? null,
      date: entry.date,
      source: entry.source,
      by: entry.by,
    }
    return found
  })

const progressOf = (db: Connection, h: Household) =>
  Effect.gen(function* () {
    // A show the IMDb lists twice is one (#3377), in the release the Casa watched last.
    const works = Map.groupBy(h.episodes, (e) => db.releases().shown(e.show))
    const read = yield* Effect.forEach([...works.values()], (entries) =>
      showProgress(
        db,
        entries.reduce((a, b) => (b.date >= a.date ? b : a)).show,
        entries,
      ),
    )
    const all = read
      .filter((p): p is HouseholdShowProgress => p !== null)
      .sort(
        (a, b) => b.date.localeCompare(a.date) || a.show.localeCompare(b.show),
      )
    return {
      household: h.slug,
      shows: all.filter((p) => p.next !== null),
      finished: all.filter((p) => p.next === null),
    }
  })

/** Where the Casa stopped in each show, to a Dono in it. */
export const householdProgress = (input: {
  readonly household: string
}): Effect.Effect<
  HouseholdProgressResult,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const person = yield* reader
    const h = yield* visible(input.household, person)
    return yield* (yield* Sqlite).read(
      Effect.fnUntraced(function* (db: Connection) {
        const result = yield* progressOf(db, h)
        const active = yield* stillAiring(
          result.finished.map(({ show }) => show),
        )
        const preview = yield* episodeVisibility(
          db,
          h.episodes.map((e) => e.show),
          { person: person.slug },
        )
        const protect = (entry: HouseholdShowProgress) => ({
          ...entry,
          last: preview(entry.last),
          next: entry.next && preview(entry.next),
        })
        return {
          ...result,
          shows: result.shows.map(protect),
          finished: result.finished
            .filter(({ show }) => !active.has(show))
            .map(protect),
        }
      }),
    )
  })

/** The Feedback of a show Sessão moves every Casa it had all the members
 * of (#526): the Sessão's entry comes out of each Casa, and the night's
 * furthest episode goes into each Casa whose members were all there. Runs
 * inside the Feedback's write. */
export const advanceHouseholds = (input: {
  readonly id: string
  readonly attendees: readonly string[]
  readonly show: string | null
  readonly marked: readonly EpisodeJson[]
  readonly date: string
}): Effect.Effect<void, EngineError, DataStore> =>
  Effect.gen(function* () {
    const source = `Sessão ${input.id}`
    const last = input.marked.at(-1)
    for (const h of yield* readHouseholds) {
      const kept = h.episodes.filter((e) => e.source !== source)
      const together =
        input.show !== null &&
        last !== undefined &&
        h.members.every((m) => input.attendees.includes(m))
      if (!together && kept.length === h.episodes.length) continue
      yield* writeHousehold({
        ...h,
        episodes: together
          ? [
              ...kept,
              {
                show: input.show!,
                episode: last.episode,
                date: input.date,
                source,
                by: null,
              },
            ]
          : kept,
      })
    }
  })

export interface MarkHouseholdEpisodesInput {
  readonly household: string
  /** The Série de TV (tt...). */
  readonly show: string
  /** Every episode up to this one, in watching order. */
  readonly upTo: string
  /** YYYY-MM-DD ("Vimos": today); without it, "sem data". */
  readonly date?: string
}

export interface MarkHouseholdEpisodesResult {
  readonly household: string
  readonly show: string
  /** What the marking wrote, in watching order: the episodes some member
   * did not have, and the one it went up to. Its undo takes them. */
  readonly marked: readonly EpisodeJson[]
  /** The Casa's Progresso in the show; null when finished. */
  readonly progress: HouseholdShowProgress | null
  readonly warnings?: readonly string[]
}

/** The episodes up to `upTo`, in watching order. */
const rangeOf = (db: Connection, show: string, upTo: string) =>
  Effect.gen(function* () {
    const current = yield* currentEpisodes(db, [upTo])
    const range = yield* episodesUpTo(db, show, current(upTo), [])
    if (range === undefined)
      return yield* invalidUsage(
        `'${upTo}' não é um episódio numerado de ${show}`,
      )
    return range
  })

/** Adds the range to a member's history: each episode she does not have
 * yet, with the Casa as its Fonte. Returns what she got. */
const markMember = (
  db: Connection,
  member: string,
  lines: (e: EpisodeJson) => WatchedEpisode,
  range: readonly EpisodeJson[],
) =>
  Effect.gen(function* () {
    const history = [...(yield* readHistory(member))]
    const { episodeIds } = db.releases()
    const had = new Set(
      history
        .filter((h) => !h.ratingOnly)
        .flatMap((h) => episodeIds(h.episode)),
    )
    const added = range.filter((e) => !had.has(e.episode)).map(lines)
    const marked = new Map(
      range.flatMap((e) =>
        episodeIds(e.episode).map((id) => [id, lines(e).source]),
      ),
    )
    const newlyWatched = new Map(
      added.flatMap((line) =>
        episodeIds(line.episode).map((id) => [id, line] as const),
      ),
    )
    const kept = history.map((line) => {
      const watch = newlyWatched.get(line.episode)
      if (line.ratingOnly && watch)
        return {
          ...watch,
          rating: line.rating,
          ratingService: line.ratingService,
        }
      return alsoFrom(line, marked.get(line.episode) ?? line.source)
    })
    if (added.length === 0 && kept.every((line, i) => line === history[i]))
      return added
    const held = new Set(history.flatMap((line) => episodeIds(line.episode)))
    yield* saveHistory(db, member, [
      ...kept,
      ...added.filter((line) => !held.has(line.episode)),
    ])
    return added
  })

/** The Casa's Progresso in the show after a write; null when finished or
 * gone. */
const progressIn = (db: Connection, h: Household, show: string) =>
  Effect.map(
    showProgress(
      db,
      show,
      h.episodes.filter((e) => db.releases().same(e.show, show)),
    ),
    (p) => (p === null || p.next === null ? null : p),
  )

const writeMarking = (input: MarkHouseholdEpisodesInput) =>
  Effect.gen(function* () {
    const dono = yield* requester
    const date = yield* dateOf(input.date)
    const store = yield* DataStore
    return yield* store.transactionFiles(
      {
        author: authorOf(dono),
        message: `casa episódios ${input.household}: ${input.show}`,
      },
      (maybeDb) =>
        Effect.gen(function* () {
          const db = yield* required(maybeDb)
          const h = yield* visible(input.household, dono)
          const title = yield* defaultShowTitle(db, input.show)
          const range = yield* rangeOf(db, input.show, input.upTo)
          const line = (e: EpisodeJson): WatchedEpisode => ({
            date,
            undated: input.date === undefined,
            source: memberSource(h.slug),
            show: input.show,
            showLabel: title,
            episode: e.episode,
            episodeLabel: labelOfEpisode(e),
            rating: null,
          })
          const due = new Map<string, EpisodesDue>()
          const upTo = range.at(-1)!.episode
          const added = new Set([upTo])
          for (const member of h.members) {
            const got = yield* markMember(db, member, line, range)
            for (const e of got) added.add(e.episode)
            if (got.length > 0) due.set(member, { history: got, ratings: [] })
          }
          const marked: Household = {
            ...h,
            episodes: [
              ...h.episodes,
              {
                show: input.show,
                episode: upTo,
                date,
                source: BY_HOUSEHOLD,
                by: dono.slug,
              },
            ],
          }
          yield* writeHousehold(marked)
          const result: MarkHouseholdEpisodesResult = {
            household: h.slug,
            show: input.show,
            marked: range.filter((e) => added.has(e.episode)),
            progress: yield* progressIn(db, marked, input.show),
          }
          return { result, due }
        }),
    )
  })

/** Marks the episodes up to `upTo` "pela Casa": in the Casa and in each
 * member's history, then sends what is new to each member's Trakt
 * (#533). */
export const markHouseholdEpisodes = (
  input: MarkHouseholdEpisodesInput,
): Effect.Effect<
  MarkHouseholdEpisodesResult,
  WriteError,
  PersonServices | Transport
> =>
  Effect.gen(function* () {
    const { result, due } = yield* writeMarking(input)
    const names = new Map(
      (yield* readPeople).map((p) => [p.slug, p.name] as const),
    )
    const warnings: string[] = []
    for (const [slug, episodes] of due)
      warnings.push(
        ...(yield* sendEpisodesToTrakt(
          { slug, name: names.get(slug) ?? slug },
          episodes,
        )),
      )
    return warnings.length > 0 ? { ...result, warnings } : result
  })

export interface UnmarkHouseholdEpisodesInput {
  readonly household: string
  readonly show: string
  /** The episodes a marking "pela Casa" gave (`marked`): its undo. */
  readonly episodes: readonly string[]
}

/** Takes a marking "pela Casa" back: its entry out of the Casa, and the
 * lines it wrote out of each member's history. A line from anywhere else
 * stays. */
export const unmarkHouseholdEpisodes = (
  input: UnmarkHouseholdEpisodesInput,
): Effect.Effect<
  {
    readonly household: string
    readonly show: string
    readonly progress: HouseholdShowProgress | null
  },
  WriteError,
  PersonServices
> =>
  Effect.gen(function* () {
    if (input.episodes.length === 0)
      return yield* invalidUsage('episodes não pode ser vazio')
    const dono = yield* requester
    const store = yield* DataStore
    return yield* store.transactionFiles(
      {
        author: authorOf(dono),
        message: `casa desmarcar episódios ${input.household}: ${input.show}`,
      },
      (maybeDb) =>
        Effect.gen(function* () {
          const db = yield* required(maybeDb)
          const h = yield* visible(input.household, dono)
          const source = memberSource(h.slug)
          const { episodeIds, same } = db.releases()
          const current = yield* currentEpisodes(db, input.episodes)
          const gone = new Set(input.episodes.map(current).flatMap(episodeIds))
          for (const member of h.members) {
            const history = yield* readHistory(member)
            const left = history.flatMap((line): WatchedEpisode[] => {
              if (
                line.source !== source ||
                !gone.has(line.episode) ||
                line.ratingOnly
              )
                return [line]
              return line.rating === null
                ? []
                : [{ ...line, undated: true, ratingOnly: true }]
            })
            if (
              left.length === history.length &&
              left.every((line, i) => line === history[i])
            )
              continue
            yield* saveHistory(db, member, left)
          }
          const unmarked: Household = {
            ...h,
            episodes: h.episodes.filter(
              (e) =>
                !(
                  e.source === BY_HOUSEHOLD &&
                  same(e.show, input.show) &&
                  gone.has(e.episode)
                ),
            ),
          }
          if (unmarked.episodes.length !== h.episodes.length)
            yield* writeHousehold(unmarked)
          return {
            household: h.slug,
            show: input.show,
            progress: yield* progressIn(db, unmarked, input.show),
          }
        }),
    )
  })
