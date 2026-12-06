// The Estatísticas and the Retrospectiva on a Perfil (#627, map #586):
// what `/u/<handle>/estatisticas` and `/u/<handle>/retrospectiva/<ano>`
// show, through the engine's `publicStats` and `publicYearInReview`, which
// already leave out what the visitor may not see. A Perfil she may not see
// and a year not offered are the 404. Server only.

import {
  filmCovers,
  publicStats,
  publicYearInReview,
  type Engine,
  type PublicStats,
  type PublicYearInReview,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'

/** Her Estatísticas of all time or of a year as `viewer` sees them;
 * `'unknown'` where she has no Perfil for him, null when the engine cannot
 * run (logged). */
export async function publicStatsPage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  year: number | null,
): Promise<PublicStats | 'unknown' | null> {
  const outcome = await engine.run(
    publicStats({ handle, viewer, period: year === null ? 'all' : { year } }),
  )
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.code === 'not_found') return 'unknown'
  logEngineError(outcome)
  return null
}

/** What `/u/<handle>/retrospectiva/<ano>` shows: her story and the
 * posters of the films it tells. */
export interface PublicYearInReviewPage {
  readonly review: PublicYearInReview
  /** Each film's poster, or null, by IMDb id. */
  readonly covers: Readonly<Record<string, string | null>>
}

/** The films whose posters the story shows. */
const told = (review: PublicYearInReview): string[] => [
  ...new Set(
    [review.first, review.last, ...review.milestones, ...review.top].flatMap(
      (film) => (film === null ? [] : [film.filmId]),
    ),
  ),
]

/** Her Retrospectiva of `year` as `viewer` sees it; `'unknown'` where she
 * has no Perfil for him or the year is not offered, null when the engine
 * cannot run (logged). */
export async function publicYearInReviewPage(
  engine: Engine,
  handle: string,
  viewer: string | null,
  year: number,
): Promise<PublicYearInReviewPage | 'unknown' | null> {
  const outcome = await engine.run(publicYearInReview({ handle, viewer, year }))
  if (outcome.exitCode !== 0) {
    const { code } = outcome.output.error
    if (code === 'not_found' || code === 'invalid_usage') return 'unknown'
    logEngineError(outcome)
    return null
  }
  const covers = await engine.run(filmCovers({ films: told(outcome.output) }))
  return {
    review: outcome.output,
    covers: covers.exitCode === 0 ? covers.output : {},
  }
}

/** `/u/<handle>/estatisticas` for the app. */
export const appPublicStatsPage = (
  handle: string,
  viewer: string | null,
  year: number | null,
) => publicStatsPage(appEngine(), handle, viewer, year)

/** `/u/<handle>/retrospectiva/<ano>` for the app. */
export const appPublicYearInReviewPage = (
  handle: string,
  viewer: string | null,
  year: number,
) => publicYearInReviewPage(appEngine(), handle, viewer, year)
