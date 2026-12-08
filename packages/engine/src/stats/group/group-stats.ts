// Group stats (#612, map #586): over the Sessions (not deleted) whose
// Presentes include every Pessoa asked and that the viewer may see, what
// the group did together. Computed on request from the Session files.
// The Climas and Restrições count once per Session, from any version.
// A Casa's stats (#626) take its members and the Sessions started from it
// (`household:`), whoever came, and its Satisfação reads the Casa's window
// of #492.

import { Effect } from 'effect'
import { displayTitlesOf } from '../../catalog/title.ts'
import { yamlToJson, type YamlMapping } from '../../data/yaml.ts'
import { readHousehold } from '../../households/households.ts'
import { resolvePerson } from '../../people/people.ts'
import { engineError } from '../../runtime/EngineError.ts'
import { Sqlite } from '../../sqlite/Sqlite.ts'
import { readableReactions, type ReportLevel } from '../../sessions/facts.ts'
import { readSession, sessionVersions } from '../../sessions/file.ts'
import {
  contextLabels,
  contextOf,
  listSessions,
  type SessionSummary,
} from '../../sessions/open.ts'
import type { StatsPeriod } from '../film-set.ts'
import { sessionAccess } from './access.ts'
import { betHitRates, type BetHitRate } from './bets.ts'
import { groupCompatibility, type PairStat } from './compatibility.ts'
import { titleIn } from './films.ts'
import { pickedBy } from './picked-by.ts'
import { satisfactionOverTime, type SatisfactionPoint } from './satisfaction.ts'
import { cartazSeen, sessionSwaps } from './swapped.ts'
import { tally, type StatsCount } from './tally.ts'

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

export interface GroupChosenFilm {
  readonly session: string
  readonly date: string
  readonly film: string
  readonly title: string | null
  readonly reactions: ReadonlyArray<ChosenReaction>
  readonly pickedBy: ReadonlyArray<string>
}

export interface GroupSwap {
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
      displayTitlesOf(db, [
        ...stored.map((c) => c.film),
        ...swapped.map((s) => s.film),
      ]),
    )
    const chosen = stored.map((c) => ({
      ...c,
      title: titles.get(c.film) ?? c.title,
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
        title: titles.get(s.film) ?? s.title,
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
