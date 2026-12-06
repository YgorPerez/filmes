// The Retrospectiva page of a Casa or a group (#625, map #586): the names
// of who is in it, the engine's `groupYearInReview` as the Dono looking
// sees it, and the posters of the films it tells. Server only.

import {
  filmCovers,
  groupYearInReview,
  groupYearsInReview,
  readPeople,
  type Engine,
  type GroupReviewWho,
  type GroupYearInReview,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'

export interface GroupYearInReviewPage {
  /** Who is in it, in its order (the Casa's members, or the address). */
  readonly people: ReadonlyArray<{
    readonly slug: string
    readonly name: string
  }>
  readonly review: GroupYearInReview
  /** Each film's poster, or null, by IMDb id. */
  readonly covers: Readonly<Record<string, string | null>>
}

/** The films whose posters the story shows. */
const told = (review: GroupYearInReview): string[] => [
  ...new Set([
    ...review.chosen.map((c) => c.film),
    ...review.mostSwapped.map((s) => s.film),
  ]),
]

/** Codes that are the 404: no Casa, no one, a group she is not in or a
 * year not offered. */
const MISSING = new Set([
  'unknown_household',
  'unknown_person',
  'invalid_usage',
])

/** The Retrospectiva of `who` in `year` as `viewer` sees it: `'unknown'`
 * for the 404, null when the engine cannot run here. */
export async function groupYearInReviewPage(
  engine: Engine,
  who: GroupReviewWho,
  year: number,
  viewer: string,
): Promise<GroupYearInReviewPage | 'unknown' | null> {
  const review = await engine.run(groupYearInReview({ ...who, year }), {
    owner: viewer,
  })
  if (review.exitCode !== 0) {
    if (MISSING.has(review.output.error.code)) return 'unknown'
    logEngineError(review)
    return null
  }
  const [listed, covers] = await Promise.all([
    engine.run(readPeople),
    engine.run(filmCovers({ films: told(review.output) })),
  ])
  const names = new Map(
    listed.exitCode === 0 ? listed.output.map((p) => [p.slug, p.name]) : [],
  )
  return {
    people: review.output.people.map((slug) => ({
      slug,
      name: names.get(slug) ?? slug,
    })),
    review: review.output,
    covers: covers.exitCode === 0 ? covers.output : {},
  }
}

/** The years of the Retrospectivas of `who` on offer to `viewer`, the
 * latest first; none when the engine says no (logged when it fails). */
export async function groupReviewYears(
  engine: Engine,
  who: GroupReviewWho,
  viewer: string,
): Promise<number[]> {
  const years = await engine.run(groupYearsInReview(who), { owner: viewer })
  if (years.exitCode === 0) return years.output
  if (!MISSING.has(years.output.error.code)) logEngineError(years)
  return []
}

/** The page for the app, on the process's engine. */
export const appGroupYearInReviewPage = (
  who: GroupReviewWho,
  year: number,
  viewer: string,
) => groupYearInReviewPage(appEngine(), who, year, viewer)
