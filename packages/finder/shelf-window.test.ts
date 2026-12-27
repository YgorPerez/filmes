import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { cardsKept, cardsNear, oneMore, shelfNear } from './shelf-window.ts'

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

void test('a row she rests on gets all its cards, one by one, and keeps them (#4277)', () => {
  const row = { ...tv, count: 20 }
  let cards = cardsNear({ ...row, offset: 138 * 10 })
  assert.deepEqual(cards, { from: 5, to: 20 })
  for (let more = 0; more < 5; more++) cards = oneMore(cards, 20)
  assert.deepEqual(cards, { from: 0, to: 20 })
  assert.equal(oneMore(cards, 20), cards)
  for (let offset = 0; offset <= 138 * 20; offset += 138)
    assert.equal(cardsNear({ ...row, offset }, cards), cards)
  const long = cardsNear({ ...tv, offset: 0 })
  assert.equal(oneMore(long, tv.count), long)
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
