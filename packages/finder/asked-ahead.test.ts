import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { askedAhead } from './asked-ahead.ts'

void test('the first answer is asked for before anyone wants it, and only once', async () => {
  let asked = 0
  const ask = askedAhead(async () => ++asked)
  assert.equal(asked, 1)
  assert.equal(await ask(), 1)
  assert.equal(asked, 1)
})

void test('after the first, each time asks again', async () => {
  let asked = 0
  const ask = askedAhead(async () => ++asked)
  await ask()
  assert.equal(await ask(), 2)
  assert.equal(await ask(), 3)
})

void test('a failure is for whoever asks, and the next time asks again', async () => {
  let asked = 0
  const ask = askedAhead(async () => {
    if (++asked === 1) throw new Error('offline')
    return asked
  })
  // Long before the page wants it: no unhandled rejection meanwhile.
  await new Promise((done) => setTimeout(done, 5))
  await assert.rejects(ask, /offline/)
  assert.equal(await ask(), 2)
})
