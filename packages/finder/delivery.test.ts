import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Delivery } from './delivery.ts'
import { deliveryOf, holdReading, readBy, readFilm } from './media-reading.ts'

void test('four seconds of burst give way to 0.71x on a 1 MB/s film', () => {
  const delivery = new Delivery()
  const route = {}
  for (let second = 0; second < 9; second++) {
    const finish = delivery.start(route, second * 1000)
    finish((second + 1) * 1000, second < 4 ? 4000000 : 710000)
  }
  assert.deepEqual(delivery.sample(9000), {
    state: 'active',
    bytes: 2840000,
    activeMs: 4000,
    lastArrivalMs: 9000,
    bytesPerSecond: 710000,
  })
})

void test('idle, overlapping reads and a new route cannot borrow a rate', () => {
  const delivery = new Delivery()
  const route = {}
  delivery.start(route, 0)(1000, 4000000)
  delivery.start(route, 1000)(2000, 710000)
  assert.equal(delivery.sample(9000).state, 'idle')
  const late = delivery.start(route, 9000)
  const other = delivery.start(route, 9010)
  assert.equal(delivery.sample(9020).state, 'overlap')
  other(9030, 100)
  late(9040, 100)
  assert.equal(delivery.sample(9040).bytesPerSecond, null)
  const old = delivery.start(route, 9050)
  const fresh = delivery.start({}, 9100)
  old(9200, 1000000)
  assert.deepEqual(delivery.sample(10500), {
    state: 'waiting',
    bytes: 0,
    activeMs: 0,
    lastArrivalMs: null,
    bytesPerSecond: null,
  })
  fresh(10600, 123)
  assert.equal(delivery.sample(10600).bytesPerSecond, null)
})

void test('only the installed playback reader supplies evidence, never a probe or seek', async () => {
  const video = new EventTarget() as HTMLVideoElement
  Object.assign(video, { readyState: 0, paused: true, played: { length: 0 } })
  const close = readBy(video, { rests: () => false, hold: () => {} })
  const reader = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(321))
      controller.enqueue(new Uint8Array(123))
    },
  }).getReader()
  const route = {}
  await readFilm(video, route, reader)
  assert.equal(deliveryOf(video).state, 'preparing')
  Object.assign(video, { readyState: 4, paused: false })
  await readFilm(video, route, reader)
  assert.equal(deliveryOf(video).bytes, 123)
  Object.assign(video, { readyState: 1, played: { length: 1 } })
  assert.equal(deliveryOf(video).state, 'active')
  holdReading(video, true)
  assert.equal(deliveryOf(video).state, 'held')
  holdReading(video, false)
  assert.equal(deliveryOf(video).lastArrivalMs, null)
  Object.assign(video, { seeking: true })
  assert.equal(deliveryOf(video).state, 'seek')
  close()
  assert.equal(deliveryOf(video).state, 'unsupported')
})

void test('broken measurement listeners cannot prevent playback or cleanup', async (t) => {
  const video = new EventTarget() as HTMLVideoElement
  Object.assign(video, { readyState: 4, paused: false })
  t.mock.method(video, 'addEventListener', (event: string) => {
    if (event === 'pause') throw new TypeError()
  })
  t.mock.method(video, 'removeEventListener', () => {
    throw new TypeError()
  })
  const close = readBy(video, { rests: () => false, hold: () => {} })
  const reader = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(Uint8Array.of(42))
    },
  }).getReader()
  assert.deepEqual((await readFilm(video, {}, reader)).value, Uint8Array.of(42))
  close()
  assert.equal(deliveryOf(video).state, 'unsupported')
})

void test('clock failures cannot swallow bytes or replace a read error', async (t) => {
  const video = new EventTarget() as HTMLVideoElement
  Object.assign(video, { readyState: 4, paused: false })
  const close = readBy(video, { rests: () => false, hold: () => {} })
  let calls = 0
  t.mock.method(performance, 'now', () => {
    if (++calls !== 2) throw new RangeError()
    return 100
  })
  const reader = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(Uint8Array.of(7))
    },
  }).getReader()
  assert.deepEqual((await readFilm(video, {}, reader)).value, Uint8Array.of(7))
  close()
  const stop = readBy(video, { rests: () => false, hold: () => {} })
  const failure = new Error('read')
  const broken = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.error(failure)
    },
  }).getReader()
  await assert.rejects(
    readFilm(video, {}, broken),
    (error) => error === failure,
  )
  stop()
})
