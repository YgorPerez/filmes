import assert from 'node:assert/strict'
import test from 'node:test'
import { Looks } from './preparation-wait.ts'
import golden from './preparation-words-golden.json' with { type: 'json' }

/** The looks of a wait that the server confirmed, on a clock of their own. */
function wait() {
  let now = 5_000
  const looks = new Looks(() => now)
  const pass = (ms: number) => void (now += ms)
  /** One that nobody answers, which takes `ms`, after the time between two. */
  const lost = (ms = 0) => {
    pass(golden.lookMs)
    looks.asks()
    pass(ms)
    return looks.after(undefined, true)
  }
  looks.asks()
  looks.after({ fileId: 'b' }, false)
  return { looks, pass, lost }
}
const UNSURE = { fileId: 'b', unsure: true }
const ASKED = { fileId: 'b', unknown: true }
const ASKED_BY_SERVER = { fileId: 'b', unknown: true as const }
/** The looks until she is asked. */
const until = (lost: () => unknown) => {
  for (let count = 1; ; count++) {
    const said = lost()
    if (JSON.stringify(said) === JSON.stringify(ASKED)) return count
    assert.deepEqual(said, UNSURE)
  }
}

void test('she is asked 2 minutes after the last answer, however long each look takes', () => {
  // The first number of looks that is over by then.
  const cases = [
    [0, 12],
    [20_000, 4],
    [60_000, 2],
    [90_000, 2],
    [110_000, 1],
  ] as const
  for (const [takes, count] of cases) {
    const { lost } = wait()
    assert.equal(
      until(() => lost(takes)),
      count,
    )
  }
})

void test('an answer starts the 2 minutes again, one that tells nothing too', () => {
  const { looks, lost } = wait()
  assert.deepEqual(lost(60_000), UNSURE)
  assert.deepEqual(looks.after({ fileId: 'b', unsure: true }, false), UNSURE)
  assert.deepEqual(lost(60_000), UNSURE)
  assert.deepEqual(lost(60_000), ASKED)
})

void test('"Tentar novamente" has 2 minutes from her press, and not from the question', () => {
  const { pass, lost, looks } = wait()
  assert.equal(
    until(() => lost(60_000)),
    2,
  )
  pass(30 * 60_000)
  looks.asks()
  pass(60_000)
  assert.deepEqual(looks.after(undefined, true), UNSURE)
  assert.deepEqual(lost(60_000), ASKED)
})

void test('so has it when the server had her asked', () => {
  const { pass, lost, looks } = wait()
  assert.deepEqual(looks.after(ASKED_BY_SERVER, false), ASKED_BY_SERVER)
  pass(5 * 60_000)
  looks.asks()
  pass(60_000)
  assert.deepEqual(looks.after(undefined, true), UNSURE)
  assert.deepEqual(lost(60_000), ASKED)
})

void test('what nobody answers is a wait only once a file is waited for', () => {
  const looks = new Looks(() => 0)
  looks.asks()
  assert.equal(looks.after(undefined, true), undefined)
  assert.deepEqual(looks.after({ fileId: 'b' }, false), { fileId: 'b' })
  assert.equal(looks.waiting(), true)
  assert.equal(looks.after(undefined, false), undefined)
  assert.equal(looks.waiting(), false)
})
