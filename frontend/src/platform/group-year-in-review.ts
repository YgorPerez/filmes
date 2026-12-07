// The Retrospectiva page of a Casa or a group (#625, map #586): the names
// of who is in it, the engine's `groupYearInReview` as the Dono looking
// sees it, and the posters of the films it tells. Server only.

import {
  filmCovers,
  groupYearInReview,
  groupYearsInReview,
  readHousehold,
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

/** A year whose Retrospectiva is not offered yet (#927): the page names
 * who it is of and says when it opens, instead of a 404. */
export interface GroupYearInReviewSoon {
  readonly soon: true
  /** The Casa's name; null for a group. */
  readonly household: string | null
  readonly people: ReadonlyArray<{
    readonly slug: string
    readonly name: string
  }>
}

/** The films whose posters the story shows. */
const told = (review: GroupYearInReview): string[] => [
  ...new Set([
    ...review.chosen.map((c) => c.film),
    ...review.mostSwapped.map((s) => s.film),
  ]),
]

/** Codes that are the 404: no Casa, no one or a group she is not in. A
 * year not offered yet (`not_offered`) is the page that says so. */
const MISSING = new Set([
  'unknown_household',
  'unknown_person',
  'invalid_usage',
])

/** Each slug with its Pessoa's name (the slug when the engine says no). */
async function named(engine: Engine, slugs: ReadonlyArray<string>) {
  const listed = await engine.run(readPeople)
  const names = new Map(
    listed.exitCode === 0 ? listed.output.map((p) => [p.slug, p.name]) : [],
  )
  return slugs.map((slug) => ({ slug, name: names.get(slug) ?? slug }))
}

/** Who a Retrospectiva not offered yet is of: the Casa and its members, or
 * the group's Pessoas as the address names them. */
async function soonPage(
  engine: Engine,
  who: GroupReviewWho,
  viewer: string,
): Promise<GroupYearInReviewSoon> {
  if (who.household === undefined)
    return {
      soon: true,
      household: null,
      people: await named(engine, who.people ?? []),
    }
  const found = await engine.run(readHousehold({ household: who.household }), {
    owner: viewer,
  })
  return found.exitCode === 0
    ? {
        soon: true,
        household: found.output.name,
        people: await named(engine, found.output.members),
      }
    : { soon: true, household: who.household, people: [] }
}

/** The Retrospectiva of `who` in `year` as `viewer` sees it: `'unknown'`
 * for the 404, `soon` for a year not offered yet, null when the engine
 * cannot run here. */
export async function groupYearInReviewPage(
  engine: Engine,
  who: GroupReviewWho,
  year: number,
  viewer: string,
): Promise<GroupYearInReviewPage | GroupYearInReviewSoon | 'unknown' | null> {
  const review = await engine.run(groupYearInReview({ ...who, year }), {
    owner: viewer,
  })
  if (review.exitCode !== 0) {
    if (review.output.error.reason === 'not_offered')
      return soonPage(engine, who, viewer)
    if (MISSING.has(review.output.error.code)) return 'unknown'
    logEngineError(review)
    return null
  }
  const [people, covers] = await Promise.all([
    named(engine, review.output.people),
    engine.run(filmCovers({ films: told(review.output) })),
  ])
  return {
    people,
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
