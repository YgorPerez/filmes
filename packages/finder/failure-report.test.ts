import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFailed, receiveFailures, reportFailure } from './failure-report.ts'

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

await test('only a code of the list of its operation compiles (#5282)', () => {
  // With nobody to send them, these go nowhere: the types are the test.
  reportFailure({ operation: 'page', code: 'video_refused_150' })
  reportFailure({ operation: 'action', code: 'cast_connect' })
  // @ts-expect-error -- a code nobody listed must not compile, or the list falls behind
  reportFailure({ operation: 'page', code: 'panel_torn' })
  // @ts-expect-error -- a code of a play is none of an action's
  reportFailure({ operation: 'action', code: 'media_silent' })
  // @ts-expect-error -- a play's code comes from the list too
  reportFailure({ operation: 'playback', code: 'panel_torn' })
})
