// The Estatísticas and the Retrospectiva on her Perfil (#627, map #586):
// what anyone who may see her Perfil (`/u/<handle>`) may see of them. Only
// her own sections as anyone may see them (her private Diário entries out)
// and her story of the year; never a Session, a group, another Pessoa,
// a Relato, the Satisfação, the Aposta, her watchlist (a Declarado, which
// the Perfil never shows) or the progress on Listas (#631), which reads
// private ones and those of whom she follows. A Perfil she may not see answers `not_found`, as
// the Perfil does.

import { Effect } from 'effect'
import { publicProfile } from '../social/profile.ts'
import type { Viewer } from '../social/visibility.ts'
import type { StatsPeriod } from './film-set.ts'
import { statsSections, type PersonStats } from './person-stats.ts'
import { yearsOnOffer, yearStory, type YearStory } from './year-in-review.ts'

export interface PublicStatsInput {
  /** Her slug. */
  readonly handle: string
  /** Quem olha: the logged-in Pessoa, `null` for nobody. */
  readonly viewer: Viewer
  readonly period: StatsPeriod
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
}

export type PublicYearInReview = {
  readonly handle: string
  readonly name: string
} & YearStory

/** Her Estatísticas of the period, as her Perfil shows them. */
export const publicStats = (input: PublicStatsInput) =>
  Effect.gen(function* () {
    const profile = yield* publicProfile(input)
    const { progress, ...sections } = yield* statsSections(
      profile.handle,
      input.period,
      'public',
      null,
      [],
    )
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
    const story = yield* yearStory(profile.handle, input.year, 'public')
    return {
      ...story,
      handle: profile.handle,
      name: profile.name,
    } satisfies PublicYearInReview
  })
