import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  dragged,
  pinched,
  posterSize,
  tapped,
  WHOLE,
  within,
  type Zoom,
} from './poster-zoom.ts'

/** A phone upright, between its bars: the poster is as wide as it, 400 by 600. */
const PHONE = { width: 400, height: 800 }
const MIDDLE = { x: 200, y: 400 }

/** Where a spot of the poster is on the screen, given from the poster's own
 * middle at its whole size. */
const shown = (zoom: Zoom, spot: { x: number; y: number }) => ({
  x: MIDDLE.x + zoom.x + zoom.scale * spot.x,
  y: MIDDLE.y + zoom.y + zoom.scale * spot.y,
})

void test('the whole poster fits the screen, whichever side ends first', () => {
  assert.deepEqual(posterSize(PHONE), { width: 400, height: 600 })
  // On its side.
  assert.deepEqual(posterSize({ width: 800, height: 390 }), {
    width: 260,
    height: 390,
  })
})

void test('a pinch goes from the whole poster to four times it', () => {
  assert.equal(pinched(WHOLE, 3, MIDDLE, PHONE).scale, 3)
  assert.equal(pinched(WHOLE, 9, MIDDLE, PHONE).scale, 4)
  assert.deepEqual(pinched(WHOLE, 0.5, MIDDLE, PHONE), WHOLE)
  const near = pinched(WHOLE, 3, MIDDLE, PHONE)
  assert.deepEqual(pinched(near, 0.1, MIDDLE, PHONE), WHOLE)
})

void test('what is between the fingers stays there as she pinches', () => {
  // 80 to the right of the middle and 100 over it.
  const zoom = pinched(WHOLE, 2, { x: 280, y: 300 }, PHONE)
  assert.deepEqual(shown(zoom, { x: 80, y: -100 }), { x: 280, y: 300 })
  // And with the poster already closer: this spot is under them now.
  const more = pinched(zoom, 1.5, { x: 200, y: 400 }, PHONE)
  assert.equal(more.scale, 3)
  assert.deepEqual(shown(more, { x: 40, y: -50 }), { x: 200, y: 400 })
})

void test('at the limit, a pinch that goes on moves nothing', () => {
  const most = pinched(WHOLE, 4, { x: 280, y: 300 }, PHONE)
  assert.deepEqual(pinched(most, 1.2, { x: 100, y: 500 }, PHONE), most)
})

void test('a drag takes the poster with it, up to its edges', () => {
  const near = pinched(WHOLE, 2, MIDDLE, PHONE)
  assert.deepEqual(dragged(near, 30, -40, PHONE), { scale: 2, x: 30, y: -40 })
  // 800 by 1200 on 400 by 800: 200 to each side.
  assert.deepEqual(dragged(near, 900, -900, PHONE), {
    scale: 2,
    x: 200,
    y: -200,
  })
})

void test('the whole poster does not move, nor one side that fits', () => {
  assert.deepEqual(dragged(WHOLE, 50, 50, PHONE), WHOLE)
  // 480 by 720: only its width is past the screen.
  const near = pinched(WHOLE, 1.2, MIDDLE, PHONE)
  assert.deepEqual(dragged(near, 90, 90, PHONE), { scale: 1.2, x: 40, y: 0 })
})

void test('two taps bring what she tapped twice as close, and two more the whole poster', () => {
  const near = tapped(WHOLE, { x: 280, y: 300 }, PHONE)
  assert.equal(near.scale, 2)
  assert.deepEqual(shown(near, { x: 80, y: -100 }), { x: 280, y: 300 })
  assert.deepEqual(tapped(near, { x: 10, y: 10 }, PHONE), WHOLE)
  // However close a pinch had brought it.
  assert.deepEqual(
    tapped(pinched(WHOLE, 1.3, MIDDLE, PHONE), MIDDLE, PHONE),
    WHOLE,
  )
})

void test('two taps at an edge show that edge, with no room past it', () => {
  // Under the poster, at the left.
  assert.deepEqual(tapped(WHOLE, { x: 0, y: 790 }, PHONE), {
    scale: 2,
    x: 200,
    y: -200,
  })
})

void test('a phone turned on its side keeps the poster over the screen', () => {
  const corner = dragged(pinched(WHOLE, 2, MIDDLE, PHONE), 900, 900, PHONE)
  // 533 by 800 on 800 by 400.
  const side = within(corner, { width: 800, height: 400 })
  assert.deepEqual(side, { scale: 2, x: 0, y: 200 })
})
