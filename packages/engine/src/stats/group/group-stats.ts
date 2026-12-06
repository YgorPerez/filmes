// Group stats (#612, map #586): over the Sessions (not deleted) whose
// Presentes include every Pessoa asked and that the viewer may see, what
// the group did together. Computed on request from the Session files.
// The Climas and Restrições count once per Session, from any version.

import { Effect } from 'effect'
import { yamlToJson, type YamlMapping } from '../../data/yaml.ts'
import { resolvePerson } from '../../people/people.ts'
import { engineError } from '../../runtime/EngineError.ts'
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
import { sessionSwaps } from './swapped.ts'
import { tally, type StatsCount } from './tally.ts'

/** The Estatísticas' period, or the Sessions of one year. */
export type GroupPeriod = StatsPeriod | { readonly year: number }

export interface GroupStatsRequest {
  /** Slugs, names or nicknames, or "dono". */
  readonly people: ReadonlyArray<string>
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

const groupSessions = (people: ReadonlyArray<string>, period: GroupPeriod) =>
  Effect.gen(function* () {
    const mayView = yield* sessionAccess
    const found: GroupSession[] = []
    for (const summary of (yield* listSessions).sessions) {
      const attendees = attendeesOf(summary)
      if (!people.every((p) => attendees.includes(p))) continue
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

const mostSwapped = (sessions: ReadonlyArray<GroupSession>): GroupSwap[] => {
  const swaps = sessions.flatMap(({ front }) =>
    sessionSwaps(front).map((swap) => ({ ...swap, front })),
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

/** The group stats of `people` over `period` (all time by default). */
export const groupStats = (request: GroupStatsRequest) =>
  Effect.gen(function* () {
    const people = yield* slugsOf(request.people)
    const sessions = yield* groupSessions(people, request.period ?? 'all')
    const chosen = sessions.flatMap(choiceOf)
    return {
      people,
      sessions: sessions.length,
      withFeedback: sessions.filter((s) => !s.summary.open).length,
      versionsPerSession: meanVersions(sessions),
      chosen,
      pickedBy: tally(chosen.flatMap((c) => c.pickedBy)),
      mostSwapped: mostSwapped(sessions),
      moods: tally(sessions.flatMap((s) => askedIn(s.front, 'moods'))),
      constraints: tally(
        sessions.flatMap((s) => askedIn(s.front, 'constraints')),
      ),
      satisfaction: yield* satisfactionOverTime(
        people,
        new Set(sessions.map((s) => s.summary.id)),
      ),
      bets: yield* betHitRates(
        people,
        sessions.map((s) => ({ id: s.summary.id, front: s.front })),
      ),
      compatibility: yield* groupCompatibility(people),
    } satisfies GroupStats
  })
