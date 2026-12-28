import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { homePlace } from './home-place.ts'
import { NEXT_MS, REST_MS, restWork } from './home-rest.ts'

void test('while the remote rests the nearest shelf is drawn first, and an arrow stops it (#4277)', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const place = homePlace()
  const card = (id: string) =>
    place.onCard({ id, row: 'r2', number: 2, index: 0 })
  t.mock.timers.tick(5000)
  card('ela')
  const rest = restWork(place)
  const done: number[] = []
  const shelf = (number: number, cards: number) =>
    rest.add({ number, next: () => cards-- > 0 && done.push(number) > 0 })
  shelf(0, 1)
  shelf(2, 2)
  const leave = shelf(3, 9)
  const end = rest.begin()
  t.mock.timers.tick(REST_MS - 1)
  assert.deepEqual(done, [])
  t.mock.timers.tick(1)
  t.mock.timers.tick(NEXT_MS)
  assert.deepEqual(done, [2, 2])
  card('lua')
  t.mock.timers.tick(NEXT_MS)
  assert.deepEqual(done, [2, 2])
  t.mock.timers.tick(REST_MS - NEXT_MS)
  assert.deepEqual(done, [2, 2, 3])
  leave()
  t.mock.timers.tick(NEXT_MS)
  t.mock.timers.tick(NEXT_MS)
  assert.deepEqual(done, [2, 2, 3, 0])
  // A shelf that comes later is drawn too.
  shelf(1, 1)
  t.mock.timers.tick(REST_MS)
  assert.deepEqual(done, [2, 2, 3, 0, 1])
  end()
  shelf(1, 1)
  t.mock.timers.tick(5000)
  assert.deepEqual(done, [2, 2, 3, 0, 1])
})

void test('a distant shelf waits until the remote comes within two rows (#4406)', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] })
  const place = homePlace()
  const rest = restWork(place)
  const drawn: number[] = []
  const land = (number: number) =>
    place.onCard({ id: 'film', row: String(number), number, index: 0 })
  land(0)
  for (const number of [3, 2]) {
    rest.add({
      number,
      next: () => !drawn.includes(number) && drawn.push(number) > 0,
    })
  }
  const end = rest.begin()
  t.mock.timers.tick(REST_MS)
  t.mock.timers.tick(NEXT_MS)
  assert.deepEqual(drawn, [2])
  land(1)
  t.mock.timers.tick(REST_MS)
  assert.deepEqual(drawn, [2, 3])
  end()
})
