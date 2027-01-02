import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  askedFirst,
  askedNow,
  startOrResume,
  watchBody,
} from './app-start-intent.ts'

void test('the tap goes with the title, and says whether it goes on', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 5000 })
  assert.deepEqual(askedNow({ film: 'tt9000101' }, startOrResume(undefined)), {
    film: 'tt9000101',
    start: { trigger: 'play', pressed: 5000 },
  })
  assert.equal(startOrResume(0), 'play')
  assert.equal(startOrResume(42_000), 'resume')
})

void test('the Termos refuse the first start, and her answer begins another', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 5000 })
  const body = JSON.stringify(askedNow({ film: 'tt9000101' }, 'resume'))
  const { refused, again } = askedFirst(body)
  assert.deepEqual(JSON.parse(refused!), { trigger: 'resume', pressed: 5000 })
  t.mock.timers.tick(60_000)
  assert.deepEqual(JSON.parse(again()), {
    film: 'tt9000101',
    start: { trigger: 'resume', pressed: 65_000 },
  })
})

void test('a title that came with no tap has no start to refuse', () => {
  const { refused, again } = askedFirst('{"film":"tt9000101"}')
  assert.equal(refused, undefined)
  assert.equal(again(), '{"film":"tt9000101"}')
})

void test('Watch still sends the film and start when the lab recorder throws', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 5000 })
  const viewing = () => askedNow({ film: 'tt9000101' }, 'play')
  const body = watchBody(viewing, () => {
    throw new Error('recorder unavailable')
  })
  assert.deepEqual(JSON.parse(body), {
    film: 'tt9000101',
    start: { trigger: 'play', pressed: 5000 },
  })
  assert.equal(JSON.parse(watchBody(viewing, () => 123)).start.watchAt, 123)
})
