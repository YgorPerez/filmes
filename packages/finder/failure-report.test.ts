import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFailed, receiveFailures } from './failure-report.ts'

/** What a read that ends in `error` leaves, and what it goes on with. */
async function left(error: unknown) {
  const sent: unknown[] = []
  const stop = receiveFailures({
    leaves: () => Promise.resolve(true),
    send: (failure) => sent.push(failure),
  })
  const after: unknown = await Promise.reject(error)
    .catch(readFailed)
    .catch((again: unknown) => again)
  stop()
  assert.equal(after, error)
  return sent
}

await test('a read that failed leaves its cause and goes on failing', async () => {
  const error = new TypeError('offline')
  assert.deepEqual(await left(error), [{ operation: 'page', error }])
  assert.deepEqual(await left({ code: 'timeout' }), [
    { operation: 'page', code: 'network_timeout' },
  ])
})

await test('a read she gave up on is no failure (#4515)', async () => {
  assert.deepEqual(await left(new DOMException('', 'AbortError')), [])
})
