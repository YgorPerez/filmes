import { strict as assert } from 'node:assert'
import { test, type TestContext } from 'node:test'
import { holdHint } from './hold-hint.ts'

/** What the device keeps, whoever is watching. */
function device() {
  let kept: unknown = {}
  return {
    read: async () => kept,
    write: async (memory: object) => {
      kept = memory
    },
  }
}

/** She comes to Início, whose focus is on a card. */
function arrive(hint: ReturnType<typeof holdHint>) {
  const leave = hint.arrive()
  hint.reachCard()
  return leave
}

const settled = () => new Promise(setImmediate)

/** The app opened on `disk`, on a clock the test moves. */
function launch(t: TestContext, disk = device()) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  return { hint: holdHint(disk), wait: (ms: number) => t.mock.timers.tick(ms) }
}

void test('the first Início with titles says it for 8 seconds, and no later one does (#3423)', async (t) => {
  const { hint, wait } = launch(t)
  assert.equal(hint.shown(), false)
  const leave = arrive(hint)
  await settled()
  assert.equal(hint.shown(), true)
  wait(7999)
  assert.equal(hint.shown(), true)
  wait(1)
  assert.equal(hint.shown(), false)
  leave()
  arrive(hint)
  await settled()
  assert.equal(hint.shown(), false)
})

void test('a restart, or another profile, does not bring it back', async (t) => {
  const disk = device()
  const first = launch(t, disk)
  arrive(first.hint)
  await settled()
  assert.equal(first.hint.shown(), true)
  const again = holdHint(disk)
  arrive(again)
  await settled()
  assert.equal(again.shown(), false)
})

void test('a held OK ends it, and one before it ever came keeps it away', async (t) => {
  const { hint } = launch(t)
  arrive(hint)
  await settled()
  hint.held()
  assert.equal(hint.shown(), false)

  const disk = device()
  const early = holdHint(disk)
  early.held()
  arrive(early)
  await settled()
  assert.equal(early.shown(), false)
  const next = holdHint(disk)
  arrive(next)
  await settled()
  assert.equal(next.shown(), false)
})

void test('it goes with the page, and one she left before the device answered has it the next time', async (t) => {
  const { hint } = launch(t)
  arrive(hint)()
  await settled()
  assert.equal(hint.shown(), false)
  const leave = arrive(hint)
  assert.equal(hint.shown(), true)
  leave()
  assert.equal(hint.shown(), false)
  arrive(hint)
  assert.equal(hint.shown(), false)
})

void test('a device that cannot say whether she was told says nothing', async (t) => {
  const { hint } = launch(t, {
    ...device(),
    read: () => Promise.reject(new Error('no memory')),
  })
  arrive(hint)
  await settled()
  assert.equal(hint.shown(), false)
})

void test('with the focus on a button, such as that of Sessão de hoje, it waits for a card', async (t) => {
  const { hint } = launch(t)
  const leave = hint.arrive()
  await settled()
  assert.equal(hint.shown(), false)
  leave()
  hint.arrive()
  assert.equal(hint.shown(), false)
  hint.reachCard()
  assert.equal(hint.shown(), true)
})
