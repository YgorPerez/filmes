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

const split = (route: string, took: number, parts: object) => ({
  ...slow(route, took),
  ...parts,
})

void test('a slow server, a slow network and a slow drawing each say so', () => {
  const { page, read, done, pass, said } = client()
  const opened = (network: number, server: number, drawing: number) => {
    page('a', at('/'))
    const asked = read()
    pass(network + server)
    asked.came()(server)
    pass(drawing)
    done('a')
  }
  opened(200, 3400, 100)
  opened(3400, 200, 100)
  opened(100, 200, 3300)
  assert.deepEqual(said, [
    split('/', 3700, { answer: 3600, server: 3400, after: 100 }),
    split('/', 3700, { answer: 3600, server: 200, after: 100 }),
    split('/', 3600, { answer: 300, server: 200, after: 3300 }),
  ])
})

void test('of more than one read, the slowest one says its times', () => {
  const { page, list, read, done, pass, said } = client()
  page('page', at('/'))
  const first = read()
  pass(500)
  first.came()(400)
  // The list asked the server just before the page waited for it.
  const slowest = read()
  list('list', at('/'))
  done('page')
  const last = read()
  pass(900)
  last.came()(800)
  pass(2000)
  slowest.came()(2500)
  pass(100)
  done('list')
  assert.deepEqual(said, [
    split('/', 3500, { answer: 2900, server: 2500, after: 100 }),
  ])
  // Nor does the next page inherit it.
  page('next', at('/voce'))
  pass(3000)
  done('next')
  assert.deepEqual(said[1], slow('/voce', 3000))
})

void test('a page that never opened leaves out what nobody knows', () => {
  const { page, read, done, leave, pass, said } = client()
  page('a', at('/'))
  const quick = read()
  pass(100)
  quick.came()(50)
  const never = read()
  pass(5000)
  leave()
  assert.deepEqual(said, [slow('/', 5100)])
  // Its answer is of no page now.
  page('b', at('/voce'))
  pass(10)
  never.gone()
  const failed = read()
  pass(4000)
  failed.gone()
  done('b', false)
  assert.deepEqual(said[1], slow('/voce', 4010))
})

void test('an answer that does not say the server’s time, or says one of another answer, has the other two', () => {
  const { page, read, done, pass, said } = client()
  for (const server of [undefined, 9000]) {
    page('a', at('/'))
    const asked = read()
    pass(3000)
    asked.came()(server)
    pass(500)
    done('a')
  }
  const known = split('/', 3500, { answer: 3000, after: 500 })
  assert.deepEqual(said, [known, known])
})

void test('the wait for the server is told from its work, and only beside it (#5288)', () => {
  const { page, read, done, pass, said } = client()
  for (const [server, serverWait] of [
    [239, 3000],
    [undefined, 3000],
    [239, 9000],
  ] as const) {
    page('a', at('/'))
    const asked = read()
    pass(3400)
    asked.came()(server, serverWait)
    done('a')
  }
  const known = { answer: 3400, after: 0 }
  assert.deepEqual(said, [
    split('/', 3400, { ...known, server: 239, serverWait: 3000 }),
    split('/', 3400, known),
    split('/', 3400, { ...known, server: 239 }),
  ])
})

void test('redirects are of the opening, whichever read is the slowest (#5288)', () => {
  const { page, read, done, pass, said } = client()
  page('a', at('/'), 2900, { answer: 300, server: 200, redirect: 2600 })
  pass(100)
  done('a')
  page('b', at('/'), 2900, { answer: 300, server: 200, redirect: 2600 })
  const asked = read()
  pass(500)
  asked.came()(400)
  done('b')
  assert.deepEqual(said, [
    split('/', 3000, { redirect: 2600, answer: 300, server: 200, after: 100 }),
    split('/', 3400, { redirect: 2600, answer: 500, server: 400, after: 0 }),
  ])
})

void test('the time away counts in no part', () => {
  const { page, read, done, away, pass, said } = client()
  page('a', at('/'))
  const asked = read()
  pass(1000)
  away(true)
  pass(60_000)
  away(false)
  pass(1500)
  asked.came()(2000)
  pass(300)
  away(true)
  pass(60_000)
  away(false)
  pass(700)
  done('a')
  assert.deepEqual(said, [
    split('/', 3500, { answer: 2500, server: 2000, after: 1000 }),
  ])
})

void test('an earlier page’s reads cannot replace the next page’s timing', () => {
  const { page, read, done, pass, said } = client()
  page('first', at('/'))
  const late = read()
  pass(1000)
  done('first')
  pass(7000)
  page('next', at('/filme/$id'))
  const current = read()
  pass(1900)
  late.came()(5000, 4700)
  pass(1000)
  current.came()(1800, 900)
  pass(450)
  done('next')
  assert.deepEqual(said, [
    split('/filme/$id', 3350, {
      answer: 2900,
      server: 1800,
      serverWait: 900,
      after: 450,
    }),
  ])
})

void test('old failures and pending reads cannot erase a new page’s answer', () => {
  const { page, read, done, pass, said } = client()
  page('first', at('/'))
  const failed = read()
  const pending = read()
  pass(1000)
  page('next', at('/voce'))
  const current = read()
  pass(3000)
  current.came()(2200)
  failed.gone()
  done('next', false)
  pending.gone()
  assert.deepEqual(said, [
    split('/voce', 3000, { answer: 3000, server: 2200, after: 0 }),
  ])
})
