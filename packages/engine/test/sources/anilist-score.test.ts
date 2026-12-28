import { expect, test } from 'vite-plus/test'
import {
  keptScore,
  ratingOf,
  rawOf,
  SCORE_FORMATS,
} from '../../src/sources/anilist-score.ts'

test.each(SCORE_FORMATS)(
  'a second pass over a score changes nothing (%s)',
  (format) => {
    expect(ratingOf(0, format)).toBeNull()
    for (let raw = 1; raw <= 100; raw++) {
      const rating = ratingOf(raw, format)!
      expect(rating).toBeGreaterThanOrEqual(1)
      expect(rating).toBeLessThanOrEqual(10)
      expect(ratingOf(rawOf(rating, format), format)).toBe(rating)
    }
    for (let rating = 1; rating <= 10; rating++) {
      const kept = keptScore(rating, format)
      expect(keptScore(kept, format)).toBe(kept)
    }
  },
)

test('each scale shows the steps AniList shows', () => {
  const ratings = (format: (typeof SCORE_FORMATS)[number], raws: number[]) =>
    raws.map((raw) => ratingOf(raw, format))
  expect(ratings('POINT_100', [1, 14, 85, 87, 100])).toEqual([1, 1, 9, 9, 10])
  expect(ratings('POINT_5', [10, 19, 20, 50, 79, 80, 90])).toEqual([
    2, 2, 4, 6, 8, 10, 10,
  ])
  expect(ratings('POINT_3', [35, 47, 48, 60, 72, 73, 85])).toEqual([
    3, 3, 7, 7, 7, 10, 10,
  ])
  const written = (format: (typeof SCORE_FORMATS)[number]) =>
    Array.from({ length: 10 }, (_, i) => rawOf(i + 1, format))
  expect(written('POINT_5')).toEqual([10, 10, 30, 30, 50, 50, 70, 70, 90, 90])
  expect(written('POINT_3')).toEqual([35, 35, 35, 35, 60, 60, 60, 60, 85, 85])
  expect(written('POINT_10_DECIMAL')).toEqual(written('POINT_10'))
})
