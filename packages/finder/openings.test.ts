import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { PageFailure } from './failure-report.ts'
import { watchOpenings } from './openings.ts'

/** A client whose clock only moves when told to. */
function client() {
  const said: PageFailure[] = []
  let time = 1000
  let here = true
  const openings = watchOpenings({
    now: () => time,
    counts: () => here,
    tell: (failure) => void said.push(failure),
  })
  return {
    ...openings,
    said,
    pass: (ms: number) => void (time += ms),
    /** She hides the page or loses the connection, or comes back. */
    away: (is: boolean) => {
      here = !is
      openings.moved()
    },
  }
}
const at = (route: string) => () => ({ route })
const slow = (route: string, took: number) => ({
  operation: 'page',
  code: 'slow',
  route,
  took,
})

void test('a screen that takes 3 s says so once, as it opens, with its route and the time it took', () => {
  const { page, done, pass, said } = client()
  page('a', at('/filme/$id'))
  pass(2999)
  done('a')
  assert.deepEqual(said, [])
  page('b', at('/filme/$id'))
  pass(4200)
  assert.deepEqual(said, [])
  done('b')
  done('b')
  assert.deepEqual(said, [slow('/filme/$id', 4200)])
})

void test('one she left before it opened says how long she waited', () => {
  const { page, done, leave, pass, said } = client()
  page('a', at('/voce'))
  pass(5000)
  page('b', at('/'))
  // The answer of the one she left comes later, and is nothing to anyone.
  done('a')
  pass(3500)
  leave()
  assert.deepEqual(said, [slow('/voce', 5000), slow('/', 3500)])
})

void test('time with the page hidden or without a connection does not count', () => {
  const { page, done, away, lost, pass, said } = client()
  page('a', at('/'))
  pass(2000)
  away(true)
  pass(60_000)
  away(false)
  pass(999)
  done('a')
  assert.deepEqual(said, [])
  away(true)
  page('b', at('/'))
  pass(9000)
  away(false)
  pass(3100)
  done('b')
  assert.deepEqual(said, [slow('/', 3100)])
  // It turned out that there was none.
  page('c', at('/'))
  pass(9000)
  lost()
  done('c')
  assert.equal(said.length, 1)
})

void test('the lists of a screen are part of its opening, and one asked for later is an opening of its own', () => {
  const { page, list, done, pass, said } = client()
  page('page', at('/explorar'))
  pass(1800)
  done('page')
  list('grid', at('/explorar'))
  list('shelf', at('/explorar'))
  pass(1500)
  done('shelf')
  pass(200)
  done('grid')
  assert.deepEqual(said, [slow('/explorar', 3500)])
  pass(20_000)
  list('next', at('/explorar'))
  pass(1000)
  done('next')
  list('other', at('/explorar'))
  pass(2500)
  done('other')
  assert.equal(said.length, 1)
  list('last', at('/explorar'))
  pass(3000)
  done('last')
  assert.deepEqual(said[1], slow('/explorar', 3000))
})

void test('a screen slow on its own says it once, whatever its lists take', () => {
  const { page, list, done, pass, said } = client()
  page('page', at('/'))
  pass(3500)
  done('page')
  list('grid', at('/'))
  pass(4000)
  done('grid')
  assert.deepEqual(said, [slow('/', 3500)])
})
