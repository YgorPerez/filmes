import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { homePlace, restsOn } from './home-place.ts'

const card = (id: string, index = 0) => ({
  id,
  row: 'para-voce',
  number: 0,
  index,
})

void test('a card she only passes with the arrow held is told from one she steps to (#3955)', (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  const place = homePlace()
  t.mock.timers.tick(5000)
  place.onCard(card('irlandes'))
  assert.equal(place.passing(), false)
  t.mock.timers.tick(100)
  place.onCard(card('ela'))
  assert.equal(place.passing(), true)
  // The press on it tells its place again, and is no step.
  t.mock.timers.tick(1000)
  place.onCard(card('ela'))
  place.onCard(card('chegada'))
  assert.equal(place.passing(), false)
})

void test('a step moves from the card before it, unless it is too quick or the page just opened (#3957)', (t) => {
  t.mock.timers.enable({ apis: ['Date'] })
  const place = homePlace()
  t.mock.timers.tick(5000)
  place.onCard(card('irlandes'))
  assert.equal(place.cameFrom(), undefined, 'the page opens still')
  t.mock.timers.tick(1000)
  place.onCard(card('ela', 1))
  assert.deepEqual(place.cameFrom(), card('irlandes'))
  // The card drawn again later does not move again.
  t.mock.timers.tick(300)
  assert.equal(place.cameFrom(), undefined)
  place.onCard(card('chegada', 2))
  t.mock.timers.tick(50)
  place.onCard(card('lua', 3))
  assert.equal(place.cameFrom(), undefined, 'the arrow is held')
  // She comes back to the page on another card.
  t.mock.timers.tick(1000)
  place.left()
  place.onCard(card('ela', 1))
  assert.equal(place.cameFrom(), undefined)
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
  // To the side and back, faster than she rests.
  for (let step = 0; step < 20; step++) {
    place.onCard(card(step % 2 ? 'oppenheimer' : 'ela'))
    wait(200)
  }
  assert.equal(rested(), 0)
  place.onCard(card('ela'))
  wait(1000)
  // The sheet closes: the remote is on the card again.
  place.toMenu(false)
  wait(1000)
  assert.equal(rested(), 0)
  wait(500)
  assert.equal(rested(), 1)
})

void test('in the menu no trailer starts, and the card she comes back to counts again (#3956)', (t) => {
  const { place, rested, wait } = still(t)
  place.onCard(card('ela'))
  wait(1000)
  place.toMenu(true)
  assert.equal(place.isOn('ela'), false)
  wait(10_000)
  assert.equal(rested(), 0)
  place.onCard(card('ela'))
  assert.equal(place.isOn('ela'), true)
  wait(1499)
  assert.equal(rested(), 0)
  wait(1)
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
