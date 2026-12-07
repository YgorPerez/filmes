// The Retrospectiva page of a Pessoa (#624, map #586): her name, the
// engine's `yearInReview` and the posters of the films it tells. Server
// only.

import {
  filmCovers,
  resolvePerson,
  yearInReview,
  type Engine,
  type YearInReview,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'

export interface YearInReviewPage {
  readonly name: string
  readonly review: YearInReview
  /** Each film's poster, or null, by IMDb id. */
  readonly covers: Readonly<Record<string, string | null>>
}

/** The films whose posters the story shows. */
const told = (review: YearInReview): string[] => [
  ...new Set([
    ...[review.first, review.last, ...review.milestones, ...review.top].flatMap(
      (film) => (film === null ? [] : [film.filmId]),
    ),
    ...(review.favouriteChoice === null ? [] : [review.favouriteChoice.film]),
  ]),
]

/** A year whose Retrospectiva is not offered yet (#927): the page says
 * when it opens, under her name, instead of a 404. */
export interface YearInReviewSoon {
  readonly name: string
  readonly soon: true
}

/** Her Retrospectiva of `year`: `'unknown'` when no Pessoa has that name,
 * `soon` for a year not offered yet, null when the engine cannot run
 * here. */
export async function yearInReviewPage(
  engine: Engine,
  person: string,
  year: number,
): Promise<YearInReviewPage | YearInReviewSoon | 'unknown' | null> {
  const [who, review] = await Promise.all([
    engine.run(resolvePerson(person)),
    engine.run(yearInReview({ person, year })),
  ])
  if (who.exitCode !== 0) {
    if (who.output.error.code === 'unknown_person') return 'unknown'
    logEngineError(who)
    return null
  }
  if (review.exitCode !== 0) {
    if (review.output.error.reason === 'not_offered')
      return { name: who.output.name, soon: true }
    if (review.output.error.code === 'invalid_usage') return 'unknown'
    logEngineError(review)
    return null
  }
  const covers = await engine.run(filmCovers({ films: told(review.output) }))
  return {
    name: who.output.name,
    review: review.output,
    covers: covers.exitCode === 0 ? covers.output : {},
  }
}

/** Her Retrospectiva for the app, on the process's engine. */
export const appYearInReviewPage = (person: string, year: number) =>
  yearInReviewPage(appEngine(), person, year)
