// AniList's five score scales (#4198). It keeps a score from 0 to 100, 0 for none, and shows it in the scale she chose. The
// Finder keeps a Nota from 1 to 10, so a Nota becomes the nearest step of her scale, and a step always reads back as the
// same Nota (`keptScore`). The steps are the ones an imported file has (`imports/anime-file.ts`).

export const SCORE_FORMATS = [
  'POINT_100',
  'POINT_10_DECIMAL',
  'POINT_10',
  'POINT_5',
  'POINT_3',
] as const
export type ScoreFormat = (typeof SCORE_FORMATS)[number]

/** A step of a scale with few of them: what AniList writes for it, up to
 * which score it shows it, and the Nota it is. */
interface Step {
  readonly raw: number
  readonly below: number
  readonly rating: number
}

const STEPS: Readonly<Partial<Record<ScoreFormat, readonly Step[]>>> = {
  POINT_5: [
    { raw: 10, below: 20, rating: 2 },
    { raw: 30, below: 40, rating: 4 },
    { raw: 50, below: 60, rating: 6 },
    { raw: 70, below: 80, rating: 8 },
    { raw: 90, below: Infinity, rating: 10 },
  ],
  POINT_3: [
    { raw: 35, below: 48, rating: 3 },
    { raw: 60, below: 73, rating: 7 },
    { raw: 85, below: Infinity, rating: 10 },
  ],
}

/** The nearest step; the higher one, halfway. */
const stepOf = (steps: readonly Step[], rating: number) =>
  steps.reduce((best, step) =>
    Math.abs(step.rating - rating) <= Math.abs(best.rating - rating)
      ? step
      : best,
  )

/** The Nota a score is, and null for none. */
export const ratingOf = (raw: number, format: ScoreFormat) =>
  raw <= 0
    ? null
    : (STEPS[format]?.find(({ below }) => raw < below)?.rating ??
      Math.min(10, Math.max(1, Math.round(raw / 10))))

/** The score a Nota is written as. */
export const rawOf = (rating: number, format: ScoreFormat) => {
  const steps = STEPS[format]
  return steps ? stepOf(steps, rating).raw : rating * 10
}

/** What a Nota reads back as, once it is there. */
export const keptScore = (rating: number, format: ScoreFormat) =>
  ratingOf(rawOf(rating, format), format)!
