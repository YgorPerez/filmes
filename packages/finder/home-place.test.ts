import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { followRest, homePlace, restsOn } from './home-place.ts'

const card = (id: string, index = 0) => ({
  id,
  row: 'para-voce',
  number: 0,
  index,
})

/** A hero over a place, on a clock the test moves. */
function hero(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const place = homePlace()
  const shown: string[] = []
  const stop = followRest(place, ({ id }) => shown.push(id))
  return { place, shown, stop, wait: (ms: number) => t.mock.timers.tick(ms) }
}

void test('the hero shows only the card the remote rests on, once (#3327)', (t) => {
  const { place, shown, wait } = hero(t)
  for (const id of ['irlandes', 'oppenheimer', 'chegada', 'ela']) {
    place.onCard(card(id))
    wait(100)
  }
  assert.deepEqual(shown, [])
  wait(150)
  assert.deepEqual(shown, ['ela'])
  wait(5000)
  assert.deepEqual(shown, ['ela'])
})

void test('a hero that left the page shows nothing more', (t) => {
  const { place, shown, stop, wait } = hero(t)
  place.onCard(card('ela'))
  stop()
  wait(1000)
  assert.deepEqual(shown, [])
})

void test('Início comes back to the same card, shelf and scroll', () => {
  const place = homePlace()
  assert.equal(place.last(), undefined)
  place.onCard(card('irlandes'))
  place.onCard({ id: 'ela', row: 'leve', number: 1, index: 4 })
  place.scrolledDown(320)
  place.scrolledAlong('leve', 210)
  assert.deepEqual(place.last(), {
    id: 'ela',
    row: 'leve',
    number: 1,
    index: 4,
  })
  assert.equal(place.down(), 320)
  assert.equal(place.along('leve'), 210)
  assert.equal(place.along('para-voce'), 0)
})

void test('another person starts at the top', () => {
  const place = homePlace()
  place.onCard(card('ela', 3))
  place.scrolledDown(320)
  place.scrolledAlong('para-voce', 90)
  place.clear()
  assert.equal(place.last(), undefined)
  assert.equal(place.down(), 0)
  assert.equal(place.along('para-voce'), 0)
})

/** The still moment before the trailer of `ela`, on a clock the test moves. */
function still(t: TestContext) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const place = homePlace()
  let rested = 0
  const stop = restsOn(place, 'ela', 1500, () => rested++)
  return {
    place,
    rested: () => rested,
    stop,
    wait: (ms: number) => t.mock.timers.tick(ms),
  }
}

void test('nothing of a trailer before the remote is on its card (#3481)', (t) => {
  const { place, rested, wait } = still(t)
  wait(10_000)
  assert.equal(rested(), 0)
  // The menu is no title.
  place.toMenu(true)
  wait(10_000)
  assert.equal(rested(), 0)
  place.onCard(card('ela'))
  wait(1499)
  assert.equal(rested(), 0)
  wait(1)
  assert.equal(rested(), 1)
  wait(10_000)
  assert.equal(rested(), 1)
})

void test('each step of the remote starts the still moment over', (t) => {
  const { place, rested, wait } = still(t)
  // To the side and back, faster than the hero follows.
  for (let step = 0; step < 20; step++) {
    place.onCard(card(step % 2 ? 'oppenheimer' : 'ela'))
    wait(200)
  }
  assert.equal(rested(), 0)
  place.onCard(card('ela'))
  wait(1000)
  // Into the menu, which is not another card.
  place.toMenu(true)
  wait(1000)
  assert.equal(rested(), 0)
  wait(500)
  assert.equal(rested(), 1)
})

void test('resting on another title starts no trailer of the one before', (t) => {
  const { place, rested, wait } = still(t)
  place.onCard(card('ela'))
  wait(1000)
  place.onCard(card('oppenheimer'))
  wait(10_000)
  assert.equal(rested(), 0)
})

void test('back on Início, the still moment waits for the remote to land again', (t) => {
  const { place, rested, stop, wait } = still(t)
  place.onCard(card('ela'))
  stop()
  place.left()
  // The page she comes back to, on the card she left.
  let again = 0
  restsOn(place, 'ela', 1500, () => again++)
  wait(10_000)
  assert.deepEqual([rested(), again], [0, 0])
  assert.equal(place.last()?.id, 'ela')
  place.onCard(card('ela'))
  wait(1500)
  assert.deepEqual([rested(), again], [0, 1])
})
