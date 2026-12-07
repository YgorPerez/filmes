// The Retrospectiva [year in review] of a Casa or a group (#625, map
// #586): their year together, over the group stats of that year
// (`groupStats` with `{ year }`): a Casa's own Sessions (`household:`), or
// the Sessions whose Presentes include every Pessoa asked. Offered as a
// Pessoa's (#624), and only to who is in it: a Dono member of the Casa, or
// one of the Pessoas asked.

import { Effect } from 'effect'
import { pyRound } from '../compat/number.ts'
import { readHousehold } from '../households/households.ts'
import { resolvePerson } from '../people/people.ts'
import { engineError } from '../runtime/EngineError.ts'
import { Owner } from '../runtime/Owner.ts'
import { Run } from '../runtime/Run.ts'
import { listSessions } from '../sessions/open.ts'
import { sessionAccess } from './group/access.ts'
import type { BetHitRate } from './group/bets.ts'
import {
  groupStats,
  type GroupChosenFilm,
  type GroupStatsRequest,
  type GroupSwap,
} from './group/group-stats.ts'
import type { SatisfactionPoint } from './group/satisfaction.ts'
import type { StatsCount } from './group/tally.ts'
import { liking, offered } from './year-in-review.ts'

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
