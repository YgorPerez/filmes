import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { followRest, homePlace } from './home-place.ts'

const card = (id: string, index = 0) => ({ id, row: 'para-voce', index })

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

void test('going up to the hero before it rests shows the card she left at once', (t) => {
  const { place, shown, wait } = hero(t)
  place.onCard(card('ela'))
  wait(50)
  place.onHero(card('irlandes'))
  assert.deepEqual(shown, ['ela'])
  wait(1000)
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
  place.onCard({ id: 'ela', row: 'leve', index: 4 })
  place.scrolledDown(320)
  place.scrolledAlong('leve', 210)
  assert.deepEqual(place.last(), {
    id: 'ela',
    row: 'leve',
    index: 4,
    hero: false,
  })
  assert.equal(place.down(), 320)
  assert.equal(place.along('leve'), 210)
  assert.equal(place.along('para-voce'), 0)
})

void test('Início comes back to Assistir when she left from it, on its title', () => {
  const place = homePlace()
  place.onHero(card('irlandes'))
  assert.deepEqual(place.last(), { ...card('irlandes'), hero: true })
  place.onCard(card('ela', 3))
  place.onHero(card('irlandes'))
  assert.deepEqual(place.last(), { ...card('ela', 3), hero: true })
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
