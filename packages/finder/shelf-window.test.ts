import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import {
  cardsKept,
  cardsNear,
  oneTowards,
  opensWithCards,
  SEEN,
  shelfNear,
} from './shelf-window.ts'

// The TV's: 7 cards of 138 across.
const tv = { view: 960, step: 138, count: 40 }

void test('a shelf draws what she sees and a few cards more (#3416)', () => {
  assert.deepEqual(cardsNear({ ...tv, offset: 0 }), { from: 0, to: 12 })
  assert.deepEqual(cardsNear({ ...tv, offset: 138 * 20 }), { from: 15, to: 32 })
  assert.deepEqual(cardsNear({ ...tv, offset: 138 * 33 }), { from: 28, to: 40 })
  assert.deepEqual(cardsNear({ ...tv, count: 3, offset: 0 }), {
    from: 0,
    to: 3,
  })
})

void test('it draws again only when the next cards run out', () => {
  const start = cardsNear({ ...tv, offset: 0 })
  assert.equal(cardsNear({ ...tv, offset: 138 * 3 }, start), start)
  const next = cardsNear({ ...tv, offset: 138 * 4 }, start)
  assert.deepEqual(next, { from: 0, to: 16 })
})

void test('a shelf with other titles keeps its place, and has cards for it', () => {
  for (const offset of [0, 138 * 20, 138 * 33]) {
    const cards = cardsNear({ ...tv, offset })
    assert.equal(cardsKept(cards, tv), cards)
  }
  const start = cardsNear({ ...tv, offset: 0 })
  assert.deepEqual(cardsKept(start, { ...tv, count: 5 }), { from: 0, to: 5 })
  assert.deepEqual(cardsKept({ from: 0, to: 5 }, tv), start)
  const far = cardsNear({ ...tv, offset: 138 * 33 })
  assert.equal(cardsKept(far, { ...tv, count: 10 }).to, 10)
})

void test('a shelf that lost its last titles shows those it has', () => {
  assert.deepEqual(cardsNear({ ...tv, count: 10, offset: 138 * 33 }), {
    from: 0,
    to: 10,
  })
})

void test('every card she sees is drawn, wherever the shelf is', () => {
  let cards = cardsNear({ ...tv, offset: 0 })
  for (let offset = 0; offset <= 138 * 40 - 960; offset += 50) {
    cards = cardsNear({ ...tv, offset }, cards)
    assert.ok(cards.from <= Math.floor(offset / 138), 'left at ' + offset)
    assert.ok(cards.to >= Math.ceil((offset + 960) / 138), 'right at ' + offset)
  }
})

void test('the card the focus lands on is there, out of sight too', () => {
  const { from, to } = cardsNear({ ...tv, offset: 0, held: 25 })
  assert.ok(from === 0 && to > 25)
  assert.ok(cardsNear({ ...tv, offset: 138 * 20, held: 3 }).from <= 3)
})

void test('a shelf gets its cards one by one, and loses them so (#4277)', () => {
  const steps = (was: { from: number; to: number }, goal: typeof was) => {
    const seen = []
    for (let next = oneTowards(was, goal); next !== was;) {
      seen.push(next.from + '-' + next.to)
      was = next
      next = oneTowards(was, goal)
    }
    return seen
  }
  assert.deepEqual(steps({ from: 2, to: 4 }, { from: 0, to: 6 }), [
    '2-5',
    '2-6',
    '1-6',
    '0-6',
  ])
  assert.deepEqual(steps({ from: 0, to: 6 }, { from: 2, to: 4 }), [
    '0-5',
    '0-4',
    '1-4',
    '2-4',
  ])
  assert.deepEqual(steps({ from: 0, to: 6 }, { from: 0, to: 6 }), [])
})

void test('a shelf she is not on has only the cards she sees (#4277)', () => {
  assert.deepEqual(cardsNear({ ...tv, offset: 0 }, undefined, SEEN), {
    from: 0,
    to: 7,
  })
  const whole = { from: 0, to: 20 }
  assert.equal(cardsKept(whole, tv, SEEN), whole)
})

void test('a shelf has its cards from one screen away until two', () => {
  const page = { offset: 2000, view: 500 }
  const at = (y: number, was: boolean) =>
    shelfNear({ y, height: 300 }, page, was)
  assert.equal(at(2100, false), true)
  assert.equal(at(2900, false), true)
  assert.equal(at(3100, false), false)
  assert.equal(at(3100, true), true)
  assert.equal(at(3600, true), false)
  assert.equal(at(1300, false), true)
  assert.equal(at(1100, false), false)
  assert.equal(at(1100, true), true)
  assert.equal(at(600, true), false)
})

void test('Back draws only the visible cards and the arrow buffer through layout (#4828)', () => {
  const first = { ...tv, offset: 0, held: 0 }
  const back = cardsNear({ ...first, opening: true })
  assert.deepEqual(back, { from: 0, to: 9 })
  assert.equal(cardsNear(first, back), back)
  assert.deepEqual(cardsNear(first), { from: 0, to: 12 })

  const middle = { ...tv, offset: 138 * 20, held: 20 }
  const cards = cardsNear({ ...middle, opening: true })
  assert.deepEqual(cards, { from: 18, to: 29 })
  assert.equal(cardsKept(cards, tv, SEEN), cards)
  assert.equal(cardsNear(middle, cards), cards)
  for (const index of [19, 21]) {
    const moved = cardsNear({ ...tv, offset: 138 * index }, cards)
    assert.ok(moved.from <= index - 1 && moved.to > index + 1)
  }
})

void test('the TV opens with the shelf she is on and the one over it, the phone with both neighbours (#4874)', () => {
  const shelves = [0, 1, 2, 3, 4]
  const opens = (from: number, tv: boolean) =>
    shelves.filter((number) => opensWithCards(number, from, tv))
  assert.deepEqual(opens(0, true), [0])
  // Back from a Título: Up at once has a card to go to.
  assert.deepEqual(opens(2, true), [1, 2])
  assert.deepEqual(opens(0, false), [0, 1])
  assert.deepEqual(opens(2, false), [1, 2, 3])
})
