import type { StatsKind } from './kind.ts'
import {
  batchReads,
  Sqlite,
  type SqliteError,
  type Connection,
} from '../sqlite/Sqlite.ts'
import {
  filmSet,
  narrowTo,
  statsSet,
  type FilmSet,
  type StatsAudience,
  type StatsPeriod,
  listInView,
  listsInView,
  type ListInView,
  asJson,
  NOT_SHOW,
} from './film-set.ts'
import { isMilestone, topOf, type YearHighlights } from './highlights.ts'
import { publicReader, yearHighlights, type StatsReader } from './titles.ts'
import { withMarkdown } from '../data/DataStore.ts'
import { Effect } from 'effect'
import {
  AwardsToml,
  CuratedListsToml,
} from '../recommendation/signals/index.ts'
import { resolvePerson, readPeople } from '../people/people.ts'
import {
  type EngineError,
  Environment,
  engineError,
} from '../runtime/EngineError.ts'
import { cachedWithAiring } from '../catalog/episode-calendar.ts'
import { Run, Owner, AccountAccess } from '../runtime/Run.ts'
import { type EngineServices } from '../runtime/Engine.ts'
import { Timing, timedPart } from '../runtime/timing.ts'
import {
  filmSections,
  showSection,
  noShows,
  showsPresence,
  filmRows,
  statsFilm,
  type StatsFilm,
  type StatsItem,
  calendar,
  type StatsCalendar,
  crew,
  shows,
  type StatsShows,
} from './sections/index.ts'
import {
  isMapping,
  isSequence,
  pyStrValue,
  type YamlMapping,
  type YamlValue,
  yamlToJson,
  pyTruthy,
} from '../data/yaml.ts'
import {
  onScreen,
  sessionVersions,
  sessionAttendees,
  readSession,
} from '../sessions/file.ts'
import { personCompatibility, readRatingScale } from '../people/facts.ts'
import { compareTuple, pyRound } from '../compat/text.ts'
import { latestRanking, storedVotes, betCounts } from '../sessions/votes.ts'
import {
  billboardSource,
  readableReactions,
  type ReportLevel,
  REPORT_LEVELS,
} from '../sessions/facts.ts'
import { text, num } from '../sqlite/row.ts'
import { satisfactionHistory } from '../recommendation/header.ts'
import { type SecondTitle, namesOf } from '../catalog/title.ts'
import { readHousehold } from '../households/households.ts'
import {
  contextLabels,
  contextOf,
  listSessions,
  type SessionSummary,
} from '../sessions/directory.ts'
import { publicProfile } from '../social/profile.ts'
import type { Viewer } from '../social/visibility.ts'

// The Estatísticas [stats] of a Pessoa (#610, map #586): plain counts and means over the films of a period,
// computed on request from the rebuilt database. A picture for her page: nothing here is Evidence.

export interface PersonStatsRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly period: StatsPeriod
  /** `public`: as anyone may see them, without her "só eu" watches (#630). `self`, the default, counts them. */
  readonly audience?: StatsAudience
  /** A Lista's id (#631): the set is then its films she saw in the period. */
  readonly list?: string
  /** What the page counts (#1085): `films` leaves her Séries de TV out,
   * `shows` the films, `anime` all but her anime (#3193); `all`, the
   * default, counts both. The sections of
   * the kind left out are those of a Pessoa who has none of it. */
  readonly kind?: StatsKind
}

/** What the page's tabs offer, whatever the kind: every year with a film
 * or an episode of hers, the oldest first, and whether she has a Série de
 * TV to count. */
export interface StatsTabs {
  readonly years: ReadonlyArray<number>
  readonly shows: boolean
}

/** The Lista a request narrowed to. */
export interface StatsList {
  readonly id: string
  readonly title: string
  readonly owner: string
}

export type PersonStats = {
  readonly person: string
  readonly period: StatsPeriod
  /** The Lista of the set; null for all her films. */
  readonly list: StatsList | null
  readonly kind: StatsKind
} & Effect.Success<ReturnType<typeof statsSections>>

const reportTimes = (
  report: ((name: string, ms: number) => void) | null,
  times: ReadonlyMap<string, number>,
  sections: string[],
) => {
  // Report in section order even when the reads finish together.
  if (report)
    for (const name of [...sections, 'shows']) {
      const time = times.get(name)
      if (time !== undefined) report(name, time)
    }
}

/** Every section of her film set for the period, as `audience` may see
 * it, narrowed to a Lista's films when one is given, with the progress on
 * the Listas in view; the sections of the kind left out are empty. Each
 * section is a part of the call's timing (#1085). */
const statsSections = (
  slug: string,
  period: StatsPeriod,
  audience: StatsAudience,
  list: ReadonlyArray<string> | null,
  filmLists: ReadonlyArray<ListInView>,
  kind: StatsKind = 'all',
) =>
  Effect.gen(function* () {
    const environment = yield* Environment
    const tuning = environment.weights.stats
    const config = {
      curatedLists: yield* environment.readConfig(
        'curated_lists',
        CuratedListsToml,
      ),
      awards: yield* environment.readConfig('awards', AwardsToml),
    }
    return yield* (yield* Sqlite).read((connection) =>
      Effect.gen(function* () {
        const db = batchReads(connection)
        const all = yield* timedPart(
          'filmSet',
          statsSet(db, slug, period, audience, kind),
        )
        const set = list === null ? all : narrowTo(all, list)
        const sections = filmSections(db, set, tuning, config, filmLists)
        const report = yield* Timing
        const times = new Map<string, number>()
        const [films, shows] = yield* Effect.all(
          [
            Effect.all(sections, { concurrency: 'unbounded' }),
            kind === 'films'
              ? Effect.succeed(noShows(set))
              : showSection(db, set, tuning),
          ],
          { concurrency: 'unbounded' },
        ).pipe(
          Effect.provideService(
            Timing,
            report && ((name, ms) => times.set(name, ms)),
          ),
        )
        reportTimes(report, times, Object.keys(sections))
        const presence =
          kind === 'films'
            ? yield* timedPart('showsPresence', showsPresence(db, set))
            : {
                any: shows.episodes > 0,
                years: shows.years.map((y) => y.year),
              }
        const tabs: StatsTabs = {
          years: [
            ...new Set([...films.calendar.years, ...presence.years]),
          ].toSorted((a, b) => a - b),
          shows: presence.any || presence.years.length > 0,
        }
        return { ...films, shows, tabs }
      }),
    )
  })

const computePersonStats = (request: PersonStatsRequest) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const list =
      request.list === undefined
        ? null
        : yield* listInView(person.slug, request.list)
    const kind = request.kind ?? 'all'
    const computed = yield* statsSections(
      person.slug,
      request.period,
      request.audience ?? 'self',
      list === null ? null : list.items.map((item) => item.film),
      yield* listsInView(person.slug),
      kind,
    )
    return {
      person: person.slug,
      period: request.period,
      list:
        list === null
          ? null
          : { id: list.id, title: list.title, owner: list.owner },
      kind,
      ...computed,
    }
  })

/** Her stats for the period, from the cache of results while the data is
 * the same (#1085): per viewer, since "dono" and the Listas in view depend
 * on who asks. Fails `unknown_person` on a name of no one, as her page
 * does, and `not_found` on a Lista she or the asker may not see. */
export const personStats = (
  request: PersonStatsRequest,
): Effect.Effect<
  PersonStats,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  cachedWithAiring(
    'personStats',
    request,
    // Its progress reads the Listas of whom she follows.
    {
      perViewer: true,
      scope: { people: [request.person], sessions: true, social: true },
    },
    withMarkdown(
      ['people', 'lists', 'blocks', 'moderation'],
      computePersonStats(request),
    ),
  )

// The films of a Session's versions, as the group stats read them.

// Which Sessions a viewer may see in the stats: a Dono sees every Session, as the app's Sessions list does (#131);
// any other Pessoa only the ones she was among the Presentes of. Without a viewer (a script), the first Dono's
// view.

/** Whether the viewer may see a Session with these Presentes. */
const sessionAccess = Effect.gen(function* () {
  const viewer = yield* Owner
  const people = yield* readPeople
  const dono =
    viewer === null || people.some((p) => p.slug === viewer && p.owner)
  return (attendees: ReadonlyArray<string>): boolean =>
    dono || (viewer !== null && attendees.includes(viewer))
})

/** The mappings of a list field, or none. */
const mappingsOf = (value: YamlValue | undefined): YamlMapping[] =>
  isSequence(value) ? value.filter(isMapping) : []

/** The films of a version the Dono saw, by id. */
const screenOf = (version: YamlMapping): string[] =>
  onScreen(version)
    .filter(isMapping)
    .map((film) => pyStrValue(film.get('id') ?? null))

/** A film's title in the Session: the Cartaz's (`title_pt`) or the
 * Catálogo's, from the latest version that has it; null when none does. */
const titleIn = (front: YamlMapping, film: string): string | null => {
  for (const version of sessionVersions(front).toReversed())
    for (const field of ['shown', 'recommendation']) {
      const item = mappingsOf(version.get(field)).find(
        (f) => pyStrValue(f.get('id') ?? null) === film,
      )
      const title = item?.get('title_pt') ?? item?.get('title')
      if (typeof title === 'string') return title
    }
  return null
}

// The Compatibilidade of each pair of the group (#613), as each one's page gives it (`people/compatibility.ts`):
// only a pair that shares `[compatibility] min_shared` films is there. A Casa's members (#626) may include a Pessoa
// the viewer's Conta has no Acesso to (#516): she is left out of the pairs, as the Pessoa page would not exist for
// that Conta (#1104).

export interface PairStat {
  /** The two slugs, in the order asked. */
  readonly people: readonly [string, string]
  /** Films both rated. */
  readonly shared: number
  /** 0 to 1. */
  readonly agreement: number
}

/** The pairs that count, in the order asked, of the Pessoas the Conta
 * sees. */
const groupCompatibility = (asked: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const access = yield* AccountAccess
    const people = asked.filter((p) => access === null || access.people.has(p))
    const pairs: PairStat[] = []
    for (const [index, person] of people.entries()) {
      const rest = people.slice(index + 1)
      if (rest.length === 0) break
      const { others } = yield* personCompatibility({ person, among: rest })
      for (const other of rest) {
        const pair = others.find((o) => o.person === other)
        if (pair !== undefined)
          pairs.push({
            people: [person, other],
            shared: pair.shared,
            agreement: pair.agreement,
          })
      }
    }
    return pairs
  })

// Counts, the most first.

export interface StatsCount {
  readonly name: string
  readonly count: number
}

/** How many times each name came, the most first, then by name. */
const tally = (names: ReadonlyArray<string>): StatsCount[] => {
  const counts = new Map<string, number>()
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1)
  return [...counts]
    .map(([name, count]) => ({ name, count }))
    .toSorted((a, b) => compareTuple([-a.count, a.name], [-b.count, b.name]))
}

// Puxou a escolha [picked by] (map #586): the Presente whose Ordem put the Filme escolhido first, among the films
// of the version it came from; when no Ordem did, the Presente with the highest utility for it in that version.
// Ties count for each. A film from outside every version, or a version from before the utilities were kept, has
// nobody.

const byOrdem = (
  front: YamlMapping,
  screen: ReadonlyArray<string>,
  chosen: string,
): string[] =>
  sessionAttendees(front).filter(
    (person) =>
      (latestRanking(front, person) ?? []).find((film) =>
        screen.includes(film),
      ) === chosen,
  )

const byUtility = (version: YamlMapping, chosen: string): string[] => {
  const item = mappingsOf(version.get('recommendation')).find(
    (film) => pyStrValue(film.get('id') ?? null) === chosen,
  )
  const utility = yamlToJson(item?.get('utility') ?? null)
  if (utility === null || typeof utility !== 'object') return []
  const known = Object.entries(utility).filter(
    (entry): entry is [string, number] => typeof entry[1] === 'number',
  )
  const top = Math.max(...known.map(([, value]) => value))
  return known.filter(([, value]) => value === top).map(([person]) => person)
}

/** Who Puxou a escolha of `chosen` in the Session. */
const pickedBy = (front: YamlMapping, chosen: string): string[] => {
  const from = sessionVersions(front).findLast((version) =>
    screenOf(version).includes(chosen),
  )
  if (from === undefined) return []
  const ordem = byOrdem(front, screenOf(from), chosen)
  return ordem.length > 0 ? ordem : byUtility(from, chosen)
}

// The films Trocado in a Session, and by whom: each Presente who said no to it in the swipe, or else the Session's
// Dono, whose Trocar on the Cartaz names nobody else. A film counts once per Session. A Já vi is no Trocado (#969):
// the film the Cartaz recorded a Já visto of (its Já vi, with the `trocar: já vi` it marks by itself, #326, or a Vi
// e gostei of the swipe; Fonte `cartaz <id>`), or that a version dropped as `seen`, counts only when some Presente
// also said no to it.

interface SessionSwap {
  readonly film: string
  readonly by: ReadonlyArray<string>
}

const sequence = (version: YamlMapping, key: string) => {
  const value = version.get(key)
  return isSequence(value) ? value : []
}

const swappedIds = (versions: ReadonlyArray<YamlMapping>): Set<string> =>
  new Set(
    versions.flatMap((version) => sequence(version, 'swapped').map(pyStrValue)),
  )

/** The films some version dropped as a Já vi. */
const seenIds = (versions: ReadonlyArray<YamlMapping>): Set<string> =>
  new Set(
    versions.flatMap((version) =>
      sequence(version, 'dropped')
        .filter(isMapping)
        .filter((drop) => pyStrValue(drop.get('cause') ?? null) === 'seen')
        .map((drop) => pyStrValue(drop.get('id') ?? null)),
    ),
  )

/** Session id → the films its Cartaz recorded a Já visto of. */
const cartazSeen = (sessions: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const bySource = new Map(sessions.map((id) => [billboardSource(id), id]))
    const rows = yield* (yield* Sqlite).read((db) =>
      db.all(
        `SELECT DISTINCT fonte, filme_id FROM ja_vistos
          WHERE fonte IN (SELECT value FROM json_each(?))`,
        JSON.stringify([...bySource.keys()]),
      ),
    )
    const seen = new Map<string, Set<string>>()
    for (const row of rows) {
      const id = bySource.get(text(row, 'fonte'))
      if (id === undefined) continue
      const films = seen.get(id) ?? new Set<string>()
      films.add(text(row, 'filme_id'))
      seen.set(id, films)
    }
    return seen
  })

/** The Session's Trocados, each with who swapped it; `seenOnCartaz`, the
 * films its Cartaz recorded a Já visto of. */
const sessionSwaps = (
  front: YamlMapping,
  seenOnCartaz: ReadonlySet<string> = new Set(),
): SessionSwap[] => {
  const versions = sessionVersions(front)
  const noes = versions
    .flatMap(storedVotes)
    .filter((vote) => vote.vote === 'no')
  const seen = new Set([...seenIds(versions), ...seenOnCartaz])
  const owner = front.get('owner')
  const dono = pyTruthy(owner) ? [pyStrValue(owner ?? null)] : []
  return [...swappedIds(versions)].flatMap((film) => {
    const voters = [
      ...new Set(noes.filter((v) => v.film === film).map((v) => v.person)),
    ]
    if (voters.length > 0) return [{ film, by: voters }]
    return seen.has(film) ? [] : [{ film, by: dono }]
  })
}

// The Aposta hit rate of each Pessoa of the group (#613): her acertos and fracassos in the group's Sessions, read
// as the Histórico de apostas reads them (`sessions/bet-record.ts`), counted once each, without the Decaimento.

export interface BetHitRate {
  readonly person: string
  readonly successes: number
  readonly failures: number
  /** Acertos over acertos and fracassos, to 4 places; null with neither. */
  readonly rate: number | null
}

/** Each Pessoa's hit rate, in the order asked. */
const betHitRates = (
  people: ReadonlyArray<string>,
  sessions: ReadonlyArray<{ readonly id: string; readonly front: YamlMapping }>,
) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const { today } = yield* Run
    const counts = yield* (yield* Sqlite).read((db) =>
      Effect.gen(function* () {
        const scales = new Map(
          yield* Effect.forEach(people, (person) =>
            Effect.map(
              readRatingScale(db, person, weights),
              (scale) => [person, scale] as const,
            ),
          ),
        )
        return yield* betCounts(
          { db, today, attendees: people, scales },
          sessions,
        )
      }),
    )
    return people.map((person): BetHitRate => {
      const { successes, failures } = counts.get(person) ?? {
        successes: 0,
        failures: 0,
      }
      const total = successes + failures
      return {
        person,
        successes,
        failures,
        rate: total === 0 ? null : pyRound(successes / total, 4),
      }
    })
  })

// The Satisfação of each Pessoa of the group over time (#613): right after each of the group's Sessions with
// Feedback and a chosen film, what the default Regra would have weighed for this group then, the same computation
// as the Recomendação's (`recommendation/group-satisfaction.ts`). A Casa's series (#626) reads only the Casa's
// Sessions, its window of #492.

export interface SatisfactionPoint {
  readonly session: string
  readonly date: string
  /** In the order asked; null with no reaction in her window. Rounded to 4
   * places, as `satisfactionNow`. */
  readonly people: ReadonlyArray<{
    readonly person: string
    readonly satisfaction: number | null
  }>
  /** Rounded to 4 places; null with fewer than two satisfactions. */
  readonly disagreement: number | null
}

const rounded = (value: number | null): number | null =>
  value === null ? null : pyRound(value, 4)

/** The series, the oldest first; none for a single Pessoa, who is behind
 * nobody. With a Casa's slug, its window is the Casa's Sessions (#492). */
const satisfactionOverTime = (
  people: ReadonlyArray<string>,
  sessions: ReadonlySet<string>,
  household: string | null = null,
) =>
  Effect.gen(function* () {
    if (people.length < 2) return []
    const { weights } = yield* Environment
    const after = yield* (yield* Sqlite).read((db) =>
      satisfactionHistory(
        db,
        people,
        weights.satisfaction.window,
        sessions,
        household,
      ),
    )
    return after.map(({ session, group }): SatisfactionPoint => ({
      session: text(session, 'id'),
      date: text(session, 'data'),
      people: people.map((person) => ({
        person,
        satisfaction: rounded(group.people.get(person)?.satisfaction ?? null),
      })),
      disagreement: rounded(group.disagreement),
    }))
  })

// Group stats (#612, map #586): over the Sessions (not deleted) whose Presentes include every Pessoa asked and that
// the viewer may see, what the group did together. Computed on request from the Session files. The Climas and
// Restrições count once per Session, from any version. A Casa's stats (#626) take its members and the Sessions
// started from it (`household:`), whoever came, and its Satisfação reads the Casa's window of #492.

/** The Estatísticas' period: all time or the Sessions of one year. */
export type GroupPeriod = StatsPeriod

export interface GroupStatsRequest {
  /** Slugs, names or nicknames, or "dono". */
  readonly people?: ReadonlyArray<string>
  /** A Casa's slug, in place of `people` (#626): its members over
   * its own Sessions. */
  readonly household?: string
  readonly period?: GroupPeriod
}

export interface ChosenReaction {
  readonly person: string
  /** Her Nota from 1 to 10, or null with a Relato. */
  readonly rating: number | null
  readonly reaction: ReportLevel | null
}

export interface GroupChosenFilm extends SecondTitle {
  readonly session: string
  readonly date: string
  readonly film: string
  readonly title: string | null
  readonly reactions: ReadonlyArray<ChosenReaction>
  readonly pickedBy: ReadonlyArray<string>
  /** The Climas and the Restrições its Session asked, as `moods` and
   * `constraints` of the stats name them. */
  readonly moods: ReadonlyArray<string>
  readonly constraints: ReadonlyArray<string>
}

export interface GroupSwap extends SecondTitle {
  readonly film: string
  readonly title: string | null
  /** In how many Sessions it was Trocado. */
  readonly count: number
  /** By whom, the most first. */
  readonly by: ReadonlyArray<StatsCount>
}

export interface GroupStats {
  /** The slugs asked. */
  readonly people: ReadonlyArray<string>
  readonly sessions: number
  readonly withFeedback: number
  /** Versions per Session, on average; 0 without Sessions. */
  readonly versionsPerSession: number
  /** The Filmes escolhidos, the latest Session first. */
  readonly chosen: ReadonlyArray<GroupChosenFilm>
  /** How many Filmes escolhidos each Presente pulled. */
  readonly pickedBy: ReadonlyArray<StatsCount>
  readonly mostSwapped: ReadonlyArray<GroupSwap>
  readonly moods: ReadonlyArray<StatsCount>
  readonly constraints: ReadonlyArray<StatsCount>
  /** The Satisfação of each after every Session with Feedback, the oldest
   * first (#613). */
  readonly satisfaction: ReadonlyArray<SatisfactionPoint>
  /** The Aposta hit rate of each, in the order asked (#613). */
  readonly bets: ReadonlyArray<BetHitRate>
  /** The Compatibilidade of each pair that shares enough films (#613). */
  readonly compatibility: ReadonlyArray<PairStat>
}

interface GroupSession {
  readonly summary: SessionSummary
  readonly front: YamlMapping
}

const attendeesOf = (summary: SessionSummary): string[] =>
  Array.isArray(summary.attendees) ? summary.attendees.map(String) : []

const inPeriod = (date: string, period: GroupPeriod): boolean =>
  period === 'all' || date.slice(0, 4) === String(period.year)

const slugsOf = (names: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    if (names.length === 0)
      return yield* engineError('invalid_usage', 'diga de quais Pessoas')
    const slugs: string[] = []
    for (const name of names) slugs.push((yield* resolvePerson(name)).slug)
    return [...new Set(slugs)]
  })

/** Whose Sessions: every Pessoa of `people` among the Presentes, or the
 * Casa's own. */
interface Group {
  readonly people: ReadonlyArray<string>
  /** The Casa's slug; null for `people`. */
  readonly household: string | null
}

const inGroup = (group: Group, summary: SessionSummary): boolean => {
  if (group.household !== null)
    return summary.household?.household === group.household
  const attendees = attendeesOf(summary)
  return group.people.every((p) => attendees.includes(p))
}

/** The group asked: exactly one of `people` and `household`. A Casa is
 * read as `readHousehold` reads it, so to a Dono outside it it does not
 * exist (`unknown_household`). */
const groupOf = (request: GroupStatsRequest) =>
  Effect.gen(function* () {
    if (request.household === undefined)
      return {
        people: yield* slugsOf(request.people ?? []),
        household: null,
      } satisfies Group
    if (request.people !== undefined)
      return yield* engineError(
        'invalid_usage',
        'diga as Pessoas ou a Casa, não as duas',
      )
    const casa = yield* readHousehold({ household: request.household })
    return { people: casa.members, household: casa.household } satisfies Group
  })

const groupSessions = (group: Group, period: GroupPeriod) =>
  Effect.gen(function* () {
    const mayView = yield* sessionAccess
    const found: GroupSession[] = []
    for (const summary of (yield* listSessions).sessions) {
      const attendees = attendeesOf(summary)
      if (!inGroup(group, summary)) continue
      if (!inPeriod(summary.date, period) || !mayView(attendees)) continue
      found.push({
        summary,
        front: (yield* readSession(summary.id)).frontmatter,
      })
    }
    return found
  })

const choiceOf = ({ summary, front }: GroupSession): GroupChosenFilm[] => {
  const film = summary.chosen
  if (film === null) return []
  return [
    {
      session: summary.id,
      date: summary.date,
      film,
      title: titleIn(front, film),
      reactions: readableReactions(summary.id, front).map((r) => ({
        person: r.person,
        rating: r.rating === null ? null : r.rating * 2,
        reaction: r.reaction,
      })),
      pickedBy: pickedBy(front, film),
      moods: askedIn(front, 'moods'),
      constraints: askedIn(front, 'constraints'),
    },
  ]
}

const mostSwapped = (
  sessions: ReadonlyArray<GroupSession>,
  seen: ReadonlyMap<string, ReadonlySet<string>>,
): GroupSwap[] => {
  const swaps = sessions.flatMap(({ summary, front }) =>
    sessionSwaps(front, seen.get(summary.id)).map((swap) => ({
      ...swap,
      front,
    })),
  )
  return tally(swaps.map((s) => s.film)).map(({ name, count }) => {
    const mine = swaps.filter((s) => s.film === name)
    return {
      film: name,
      title: titleIn(mine[0]!.front, name),
      count,
      by: tally(mine.flatMap((s) => s.by)),
    }
  })
}

/** What any version of the Session asked, each once: its Climas, or the
 * labels of its Restrições. */
const askedIn = (front: YamlMapping, what: 'moods' | 'constraints') => {
  const asked = sessionVersions(front).flatMap((version) => {
    const context = contextOf(version)
    if (what === 'constraints') return contextLabels(context)
    const moods = yamlToJson(context?.get('moods') ?? null)
    return Array.isArray(moods) ? moods.map(String) : []
  })
  return [...new Set(asked)]
}

const meanVersions = (sessions: ReadonlyArray<GroupSession>): number =>
  sessions.length === 0
    ? 0
    : Math.round(
        (sessions.reduce((n, s) => n + sessionVersions(s.front).length, 0) /
          sessions.length) *
          100,
      ) / 100

/** The group stats of `people`, or of a Casa, over `period` (all time by
 * default). */
export const groupStats = (request: GroupStatsRequest) =>
  Effect.gen(function* () {
    const group = yield* groupOf(request)
    const { people } = group
    const sessions = yield* groupSessions(group, request.period ?? 'all')
    const stored = sessions.flatMap(choiceOf)
    const swapped = mostSwapped(
      sessions,
      yield* cartazSeen(sessions.map((s) => s.summary.id)),
    )
    // The Título brasileiro first (#470, #1095): a Session recorded before
    // keeps the Catálogo's title, so the Catálogo's display title wins and
    // the stored one stays for a film it no longer has.
    const titles = yield* (yield* Sqlite).read((db) =>
      namesOf(db, [
        ...stored.map((c) => c.film),
        ...swapped.map((s) => s.film),
      ]),
    )
    const chosen = stored.map((c) => ({
      ...c,
      ...(titles.get(c.film) ?? { title: c.title }),
    }))
    return {
      people,
      sessions: sessions.length,
      withFeedback: sessions.filter((s) => !s.summary.open).length,
      versionsPerSession: meanVersions(sessions),
      chosen,
      pickedBy: tally(chosen.flatMap((c) => c.pickedBy)),
      mostSwapped: swapped.map((s) => ({
        ...s,
        ...(titles.get(s.film) ?? { title: s.title }),
      })),
      moods: tally(sessions.flatMap((s) => askedIn(s.front, 'moods'))),
      constraints: tally(
        sessions.flatMap((s) => askedIn(s.front, 'constraints')),
      ),
      satisfaction: yield* satisfactionOverTime(
        people,
        new Set(sessions.map((s) => s.summary.id)),
        group.household,
      ),
      bets: yield* betHitRates(
        people,
        sessions.map((s) => ({ id: s.summary.id, front: s.front })),
      ),
      compatibility: yield* groupCompatibility(people),
    } satisfies GroupStats
  })

// The Retrospectiva [year in review] of a Pessoa (#624, map #586): her year as a story, over her Assistidas of the
// year (the film set of `{ year }`) and the Sessions she was among the Presentes of. Offered for a past year always
// and for the current one from December 1st, by `Run.today`.

/** The month the current year's Retrospectiva opens in. */
const OPENS_ON = '-12-01'

export interface YearInReviewRequest {
  /** Slug, name or alias; "dono" is the Dono. */
  readonly person: string
  readonly year: number
  /** What the highlights tell of (#3321); `all`, the default, tells of films
   * and Séries together. */
  readonly kind?: StatsKind
}

/** One Assistida of the year, with its place in it. */
export interface ReviewViewing extends StatsFilm {
  /** 1 for her first Assistida of the year. */
  readonly count: number
  /** `YYYY-MM-DD`. */
  readonly date: string
  readonly repeat: boolean
}

export interface ReviewChoice extends Omit<GroupChosenFilm, 'reactions'> {
  /** Her Nota from 1 to 10, or null with a Relato. */
  readonly rating: number | null
  readonly reaction: ChosenReaction['reaction']
}

export interface YearInReview {
  readonly person: string
  readonly year: number
  readonly totals: {
    /** Distinct films. */
    readonly films: number
    /** Assistidas, Reprises included. */
    readonly viewings: number
    /** Each film once and each later Assistida of it in the year again. */
    readonly minutes: number
    readonly withoutDuration: number
  }
  readonly first: ReviewViewing | null
  readonly last: ReviewViewing | null
  /** Her 50th, 100th... Assistida of the year. */
  readonly milestones: ReadonlyArray<ReviewViewing>
  /** Her 5 films of the year with the highest Notas. */
  readonly top: ReadonlyArray<StatsFilm>
  /** The most watched director and actor of the year, null with none
   * seen in 2 films or more: at 1, the first of a tie names no one (#1106). */
  readonly director: StatsItem | null
  readonly actor: StatsItem | null
  readonly repeats: StatsCalendar['repeats']
  readonly released: NonNullable<StatsCalendar['released']>
  readonly streak: StatsCalendar['streak']
  /** Her Séries de TV of the year (#629), apart from the films above. */
  readonly shows: StatsShows
  /** The story of the kind asked for (#3321); everything above is of the
   * films, whatever the kind. */
  readonly highlights: YearHighlights
  /** Sessions of the year she was among the Presentes of. */
  readonly sessions: number
  /** The Filme escolhido of the year she liked most; null when she liked
   * none above neutral. */
  readonly favouriteChoice: ReviewChoice | null
}

/** Whether the year's Retrospectiva is offered on `today`. */
export const offered = (year: number, today: string): boolean =>
  `${year}` < today.slice(0, 4) || today >= `${year}${OPENS_ON}`

/** Her story of the year: the Retrospectiva without her Sessions, which
 * is what her Perfil shows (#627). */
export type YearStory = Omit<YearInReview, 'sessions' | 'favouriteChoice'>

/** Her years with a film's Assistida or a dated episode (#629). */
const YEARS = `SELECT DISTINCT CAST(substr(data, 1, 4) AS INTEGER) AS ano FROM (
    SELECT data FROM assistidas WHERE pessoa = ?1 AND ${NOT_SHOW}
    UNION ALL
    SELECT data FROM episodios_vistos WHERE pessoa = ?1 AND NOT sem_data
  ) ORDER BY ano DESC`

/** The years on offer for her slug. */
const yearsOnOffer = (slug: string) =>
  Effect.gen(function* () {
    const today = (yield* Run).today
    const rows = yield* (yield* Sqlite).read((db) => db.all(YEARS, slug))
    return rows
      .map((row) => num(row, 'ano'))
      .filter((year) => offered(year, today))
  })

/** The years of her Retrospectivas on offer, the latest first: every year
 * she has an Assistida or a dated episode in, the current one from December 1st. */
export const yearsInReview = (request: { readonly person: string }) =>
  Effect.flatMap(resolvePerson(request.person), (person) =>
    yearsOnOffer(person.slug),
  )

/** The viewings of the set, as her story tells them. */
const viewingsOf = (
  set: FilmSet,
  films: ReadonlyMap<string, StatsFilm>,
): ReadonlyArray<ReviewViewing> =>
  set.viewings.map((viewing, i) => ({
    ...(films.get(viewing.film) ?? {
      filmId: viewing.film,
      title: null,
      year: null,
      rating: null,
    }),
    count: i + 1,
    date: viewing.date,
    repeat: viewing.repeat,
  }))

/** The most watched of a role, if in 2 films or more of the year. */
const seenAgain = (item: StatsItem | undefined): StatsItem | null =>
  item !== undefined && item.films >= 2 ? item : null

const RUNTIME = `SELECT coalesce(sum(f.duracao_min), 0) AS minutos,
  count(*) - count(f.duracao_min) AS sem_duracao
  FROM json_each(?1) j LEFT JOIN filmes f ON f.id = j.value`

const runtime = (db: Connection, films: ReadonlyArray<string>) =>
  Effect.map(db.get(RUNTIME, asJson(films)), (row) => ({
    minutes: row === undefined ? 0 : num(row, 'minutos'),
    withoutDuration: row === undefined ? 0 : num(row, 'sem_duracao'),
  }))

const fromDatabase = (
  db: Connection,
  slug: string,
  year: number,
  tuning: Parameters<typeof crew>[2],
  audience: StatsAudience,
): Effect.Effect<
  Omit<YearStory, 'highlights'>,
  EngineError | SqliteError,
  EngineServices | Run
> =>
  Effect.gen(function* () {
    const set = yield* filmSet(db, slug, { year }, audience)
    const rows = yield* filmRows(db, set)
    const films = new Map(
      rows.map((row) => {
        const film = statsFilm(row)
        return [film.filmId, film] as const
      }),
    )
    const viewings = viewingsOf(set, films)
    const { minutes } = yield* runtime(db, set.repeats)
    const once = yield* runtime(db, set.films)
    const days = yield* calendar(db, set)
    const people = yield* crew(db, set, tuning)
    return {
      person: slug,
      year,
      totals: {
        films: set.films.length,
        viewings: viewings.length,
        minutes: once.minutes + minutes,
        withoutDuration: once.withoutDuration,
      },
      first: viewings[0] ?? null,
      last: viewings.at(-1) ?? null,
      milestones: viewings.filter(({ count }) => isMilestone(count)),
      top: topOf([...films.values()]),
      director: seenAgain(people.directors.mostWatched[0]),
      actor: seenAgain(people.cast.mostWatched[0]),
      repeats: days.repeats,
      released: days.released ?? { inYear: 0, earlier: 0 },
      streak: days.streak,
      shows: yield* shows(db, set, tuning),
    }
  })

/** How much she liked a Filme escolhido, 0 to 1: her Nota out of 10, or
 * her Relato as the Satisfação reads it. */
const liking = ({ rating, reaction }: ChosenReaction): number | null =>
  rating !== null
    ? rating / 10
    : reaction === null
      ? null
      : REPORT_LEVELS[reaction].value

/** The Filme escolhido she liked most, above neutral; the latest Session
 * on a tie. */
const favourite = (
  slug: string,
  chosen: ReadonlyArray<GroupChosenFilm>,
): ReviewChoice | null => {
  let best: { choice: ReviewChoice; score: number } | null = null
  // `chosen` comes the latest Session first: a tie keeps the latest.
  for (const { reactions, ...choice } of chosen) {
    const mine = reactions.find((r) => r.person === slug)
    const score = mine === undefined ? null : liking(mine)
    if (mine === undefined || score === null || score <= 0.5) continue
    if (best === null || score > best.score)
      best = {
        choice: { ...choice, rating: mine.rating, reaction: mine.reaction },
        score,
      }
  }
  return best?.choice ?? null
}

/** Her Séries as her Perfil shows them without the Diário (`publicReader`):
 * the finished ones by name, with no day. */
const showsWithoutDays = <T extends StatsShows>(shows: T) => ({
  ...shows,
  finished: shows.finished
    .map((show) => ({ ...show, date: null }))
    .toSorted((a, b) =>
      (a.title ?? a.showId).localeCompare(b.title ?? b.showId, 'pt-BR'),
    ),
})

const storyWithoutDays = (story: YearStory): YearStory => ({
  ...story,
  first: null,
  last: null,
  milestones: [],
  streak: null,
  shows: showsWithoutDays(story.shows),
})

/** The calendar by month and year alone, each one's films by name. */
const calendarWithoutDays = (calendar: StatsCalendar): StatsCalendar => {
  const byName = (groups: StatsCalendar['titles']['months']) =>
    Object.fromEntries(
      Object.entries(groups).map(([key, films]) => [
        key,
        films.toSorted((a, b) =>
          (a.title ?? a.filmId).localeCompare(b.title ?? b.filmId, 'pt-BR'),
        ),
      ]),
    )
  const { months, years } = calendar.titles
  return {
    ...calendar,
    weeks: [],
    weekdays: [],
    days: [],
    busyDays: 0,
    streak: null,
    titles: { months: byName(months), years: byName(years), weekdays: [] },
  }
}

/** Her story of the year as `reader` may see it; `invalid_usage` on a year not
 * offered yet. */
const yearStory = (
  slug: string,
  { year, kind }: Pick<YearInReviewRequest, 'year' | 'kind'>,
  reader: StatsReader,
) =>
  Effect.gen(function* () {
    if (!offered(year, (yield* Run).today))
      return yield* engineError(
        'invalid_usage',
        `a Retrospectiva de ${year} abre em 1º de dezembro de ${year}`,
        'not_offered',
      )
    const tuning = (yield* Environment).weights.stats
    const films = yield* (yield* Sqlite).read((db) =>
      fromDatabase(
        db,
        slug,
        year,
        tuning,
        reader === 'self' ? 'self' : 'public',
      ),
    )
    const highlights = yield* yearHighlights(
      { person: slug, period: { year }, kind },
      reader,
    )
    const story: YearStory = { ...films, highlights }
    return reader === 'months' ? storyWithoutDays(story) : story
  })

/** Her Retrospectiva of the year. Fails `unknown_person` on a name of no
 * one, and `invalid_usage` on a year not offered yet. */
export const yearInReview = (request: YearInReviewRequest) =>
  Effect.gen(function* () {
    const person = yield* resolvePerson(request.person)
    const { year } = request
    const story = yield* yearStory(person.slug, request, 'self')
    const group = yield* groupStats({
      people: [person.slug],
      period: { year },
    })
    return {
      ...story,
      sessions: group.sessions,
      favouriteChoice: favourite(person.slug, group.chosen),
    } satisfies YearInReview
  })

// The Estatísticas and the Retrospectiva on her Perfil (#627, map #586): what anyone who may see her Perfil (`/u/<handle>`)
// may see of them. Only her own sections as anyone may see them (her "só eu" watches out) and her story of the year; never a
// Session, a group, another Pessoa, a Relato, the Satisfação, the Aposta, her watchlist (a Declarado, which the Perfil never
// shows) or the progress on Listas (#631), which reads private ones and those of whom she follows. A Perfil she may not see
// answers `not_found`, as the Perfil does.

export interface PublicStatsInput {
  /** Her slug. */
  readonly handle: string
  /** Quem olha: the logged-in Pessoa, `null` for nobody. */
  readonly viewer: Viewer
  readonly period: StatsPeriod
  /** What the page counts; films and Séries unless said. */
  readonly kind?: StatsKind
}

/** Her sections as her Perfil shows them. */
export type PublicStats = {
  readonly handle: string
  readonly name: string
  readonly period: StatsPeriod
  /** The years of her Retrospectivas on offer, the latest first. */
  readonly reviewYears: ReadonlyArray<number>
  readonly progress: Pick<
    PersonStats['progress'],
    'lists' | 'awards' | 'topRated' | 'series'
  >
} & Omit<PersonStats, 'person' | 'period' | 'list' | 'progress' | 'kind'>

export interface PublicYearInReviewInput {
  readonly handle: string
  readonly viewer: Viewer
  readonly year: number
  /** As `YearInReviewRequest`'s. */
  readonly kind?: StatsKind
}

export type PublicYearInReview = {
  readonly handle: string
  readonly name: string
} & YearStory

/** Whose Perfil it is and the years of her Retrospectivas on offer, the
 * latest first: what its Estatísticas show beside `publicStatsValues`. */
export const publicReviewYears = (input: {
  readonly handle: string
  readonly viewer: Viewer
}) =>
  Effect.gen(function* () {
    const { handle, name } = yield* publicProfile(input)
    return { handle, name, reviewYears: yield* yearsOnOffer(handle) }
  })

/** Her Estatísticas of the period, as her Perfil shows them. */
export const publicStats = (input: PublicStatsInput) =>
  Effect.gen(function* () {
    const profile = yield* publicProfile(input)
    const { progress, ...counted } = yield* statsSections(
      profile.handle,
      input.period,
      'public',
      null,
      [],
      input.kind,
    )
    const reader = yield* publicReader(profile.handle)
    const sections =
      reader === 'months'
        ? {
            ...counted,
            calendar: calendarWithoutDays(counted.calendar),
            shows: showsWithoutDays(counted.shows),
          }
        : counted
    return {
      handle: profile.handle,
      name: profile.name,
      period: input.period,
      reviewYears: yield* yearsOnOffer(profile.handle),
      ...sections,
      // Named one by one: the watchlist stays out.
      progress: {
        lists: progress.lists,
        awards: progress.awards,
        topRated: progress.topRated,
        series: progress.series,
      },
    } satisfies PublicStats
  })

/** Her Retrospectiva of the year, as her Perfil shows it: her story,
 * without her Sessions. `invalid_usage` on a year not offered yet. */
export const publicYearInReview = (input: PublicYearInReviewInput) =>
  Effect.gen(function* () {
    const profile = yield* publicProfile(input)
    const story = yield* yearStory(
      profile.handle,
      input,
      yield* publicReader(profile.handle),
    )
    return {
      ...story,
      handle: profile.handle,
      name: profile.name,
    } satisfies PublicYearInReview
  })

// The Retrospectiva [year in review] of a Casa or a group (#625, map #586): their year together, over the group
// stats of that year (`groupStats` with `{ year }`): a Casa's own Sessions (`household:`), or the Sessions whose
// Presentes include every Pessoa asked. Offered as a Pessoa's (#624), and only to who is in it: a Dono member of
// the Casa, or one of the Pessoas asked.

/** How many of the most Trocados the year tells. */
const SWAPPED_SIZE = 5

/** A Casa's slug, or the Pessoas of a group: exactly one of the two. */
export interface GroupReviewWho {
  readonly household?: string
  /** Slugs, names or nicknames, or "dono". */
  readonly people?: ReadonlyArray<string>
}

export interface GroupYearInReviewRequest extends GroupReviewWho {
  readonly year: number
}

/** A Filme escolhido with how much the group liked it. */
export interface GroupReviewChoice extends GroupChosenFilm {
  /** The mean of the reactions, 0 to 1 (a Nota out of 10, a Relato as the
   * Satisfação reads it), to 4 places. */
  readonly liking: number
  /** The highest reaction minus the lowest, 0 to 1, to 4 places. */
  readonly spread: number
}

export interface GroupYearInReview {
  /** The Casa's slug and name, or null for a group. */
  readonly household: { readonly slug: string; readonly name: string } | null
  /** The slugs: the Pessoas asked, or the Casa's members. */
  readonly people: ReadonlyArray<string>
  readonly year: number
  readonly sessions: number
  readonly withFeedback: number
  /** The Filmes escolhidos of the year, the latest Session first. */
  readonly chosen: ReadonlyArray<GroupChosenFilm>
  readonly pickedBy: ReadonlyArray<StatsCount>
  /** The Filme escolhido with the highest mean reaction, above neutral;
   * the latest on a tie; null with none. */
  readonly mostLiked: GroupReviewChoice | null
  /** The one with the largest spread between two reactions; the latest on
   * a tie; null when no film had two different ones. */
  readonly mostDivided: GroupReviewChoice | null
  /** The Satisfação after the year's last Session with Feedback; null with
   * none, or for a single Pessoa. */
  readonly satisfaction: SatisfactionPoint | null
  readonly bets: ReadonlyArray<BetHitRate>
  /** The most Trocados of the year, the most first. */
  readonly mostSwapped: ReadonlyArray<GroupSwap>
}

/** The reactions of a Filme escolhido, read 0 to 1. */
const likings = (choice: GroupChosenFilm): number[] =>
  choice.reactions.flatMap((r) => liking(r) ?? [])

const measured = (choice: GroupChosenFilm): GroupReviewChoice | null => {
  const values = likings(choice)
  if (values.length === 0) return null
  const mean = values.reduce((a, b) => a + b, 0) / values.length
  return {
    ...choice,
    liking: pyRound(mean, 4),
    spread: pyRound(Math.max(...values) - Math.min(...values), 4),
  }
}

/** The best by `score`, the first (the latest Session) on a tie. */
const best = (
  choices: ReadonlyArray<GroupReviewChoice>,
  score: (c: GroupReviewChoice) => number,
): GroupReviewChoice | null =>
  choices.reduce<GroupReviewChoice | null>(
    (top, c) => (top === null || score(c) > score(top) ? c : top),
    null,
  )

/** Who the request is about, checked: a Casa the Dono is in, or a group
 * with the viewer in it (a script, with no viewer, sees any). */
const whoOf = (request: GroupReviewWho) =>
  Effect.gen(function* () {
    const { household, people } = request
    if ((household === undefined) === (people === undefined))
      return yield* engineError(
        'invalid_usage',
        'diga as Pessoas ou a Casa, uma das duas',
      )
    if (household !== undefined) {
      const found = yield* readHousehold({ household })
      return {
        request: { household: found.household } satisfies GroupStatsRequest,
        household: { slug: found.household, name: found.name },
        people: [...found.members],
      }
    }
    const slugs: string[] = []
    for (const name of people ?? [])
      slugs.push((yield* resolvePerson(name)).slug)
    const viewer = yield* Owner
    if (slugs.length === 0)
      return yield* engineError('invalid_usage', 'diga de quais Pessoas')
    if (viewer !== null && !slugs.includes(viewer))
      return yield* engineError(
        'invalid_usage',
        'a Retrospectiva de um grupo é só de quem está nele',
      )
    return {
      request: { people: slugs } satisfies GroupStatsRequest,
      household: null,
      people: [...new Set(slugs)],
    }
  })

/** The Retrospectiva of a Casa or a group. Fails `unknown_household` for a
 * Casa the Dono is not in, `unknown_person` for a name of no one, and
 * `invalid_usage` for a group without the viewer or a year not offered. */
export const groupYearInReview = (request: GroupYearInReviewRequest) =>
  Effect.gen(function* () {
    const who = yield* whoOf(request)
    const { year } = request
    if (!offered(year, (yield* Run).today))
      return yield* engineError(
        'invalid_usage',
        `a Retrospectiva de ${year} abre em 1º de dezembro de ${year}`,
        'not_offered',
      )
    const stats = yield* groupStats({ ...who.request, period: { year } })
    const told = stats.chosen.flatMap((c) => measured(c) ?? [])
    const liked = best(told, (c) => c.liking)
    const divided = best(told, (c) => c.spread)
    return {
      household: who.household,
      people: stats.people,
      year,
      sessions: stats.sessions,
      withFeedback: stats.withFeedback,
      chosen: stats.chosen,
      pickedBy: stats.pickedBy,
      mostLiked: liked !== null && liked.liking > 0.5 ? liked : null,
      mostDivided: divided !== null && divided.spread > 0 ? divided : null,
      satisfaction: stats.satisfaction.at(-1) ?? null,
      bets: stats.bets,
      mostSwapped: stats.mostSwapped.slice(0, SWAPPED_SIZE),
    } satisfies GroupYearInReview
  })

/** The years of a Casa's or a group's Retrospectivas on offer, the latest
 * first: every year with one of their Sessions, the current one from
 * December 1st. */
export const groupYearsInReview = (request: GroupReviewWho) =>
  Effect.gen(function* () {
    const who = yield* whoOf(request)
    const today = (yield* Run).today
    const mayView = yield* sessionAccess
    const years = new Set<number>()
    for (const session of (yield* listSessions).sessions) {
      const attendees = Array.isArray(session.attendees)
        ? session.attendees.map(String)
        : []
      const ours =
        who.household === null
          ? who.people.every((p) => attendees.includes(p))
          : session.household?.household === who.household.slug
      if (ours && mayView(attendees))
        years.add(Number(session.date.slice(0, 4)))
    }
    return [...years]
      .filter((year) => offered(year, today))
      .toSorted((a, b) => b - a)
  })
