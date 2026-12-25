import assert from 'node:assert/strict'
import { test } from 'node:test'
import { trendOf } from './stats-trend.ts'
import {
  monthAfter,
  monthSlider,
  monthUnder,
  trendStrokes,
} from './trend-line.ts'

// The line of each month on the phone and the TV (#3496, spec #3469, D18): what TalkBack is told, the month under a
// finger, and where each piece of the line lies.

const TREND = trendOf(
  {
    undated: 0,
    trend: [
      { month: '2024-12', films: 4, shows: 2, episodes: 31 },
      { month: '2025-01', films: 0, shows: 0, episodes: 0 },
      { month: '2025-02', films: 1, shows: 1, episodes: 1 },
    ],
  },
  { kind: 'all' },
)!

await test('TalkBack says the month and its numbers, and goes to the next and back', () => {
  /** What Android joins with a comma, and TalkBack reads. */
  const heard = (at: number) => {
    const { accessibilityLabel, accessibilityValue } = monthSlider(TREND, at)
    return `${accessibilityLabel}, ${accessibilityValue.text}`
  }

  assert.equal(
    heard(0),
    'Mês a mês, Dezembro de 2024: 4 filmes, 2 séries e 31 episódios',
  )
  assert.equal(heard(1), 'Mês a mês, Janeiro de 2025: 0 filmes e 0 séries')
  const slider = monthSlider(TREND, 1)
  assert.equal(slider.accessibilityRole, 'adjustable')
  assert.deepEqual(slider.accessibilityActions, [
    { name: 'increment', label: 'Próximo mês' },
    { name: 'decrement', label: 'Mês anterior' },
  ])
  assert.equal(monthAfter(TREND, 1, 'increment'), 2)
  assert.equal(monthAfter(TREND, 1, 'decrement'), 0)
  // It stays at each end.
  assert.equal(monthAfter(TREND, 2, 'increment'), 2)
  assert.equal(monthAfter(TREND, 0, 'decrement'), 0)
})

await test('the month under the finger has a part of the width as large as the others’', () => {
  const at = (x: number) => monthUnder(x, 300, TREND)

  assert.deepEqual([0, 99, 100, 199, 200, 299].map(at), [0, 0, 1, 1, 2, 2])
  // A finger that slid past an end.
  assert.deepEqual([-20, 300, 340].map(at), [0, 2, 2])
})

await test('a line goes from the middle of a month to the middle of the next, zero at the foot', () => {
  const strokes = (values: number[], width: number) =>
    trendStrokes(values, 4, { width, tall: 75 }).map(({ x, y, long, turn }) => [
      x,
      y,
      long,
      Math.round(turn),
    ])

  // 100 across and 75 down is 125 long.
  assert.deepEqual(strokes([4, 0, 4], 300), [
    [100, 37.5, 125, 37],
    [200, 37.5, 125, -37],
  ])
  // Months alike in a row are one piece: a year with nothing is not twelve.
  assert.deepEqual(strokes([4, 0, 0, 0], 400), [
    [100, 37.5, 125, 37],
    [250, 75, 200, 0],
  ])
})
