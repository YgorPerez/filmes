import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { DebridFailure, retryAfter } from './debrid-client'
import { forgetKeyFailures, keyFailed, restOf } from './key-rests'
import { realDebrid } from './real-debrid-client'

// How long a key rests when its service asks for fewer requests (#3451). No
// play shows it yet: only a second key of the Casa plays in its place
// (#3454), and the Chave do Finder never does.

const now = Date.UTC(2026, 10, 20, 12)
beforeEach(() => {
  forgetKeyFailures()
  vi.useFakeTimers({ toFake: ['Date'], now })
  const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => {
    vi.useRealTimers()
    warned.mockRestore()
  })
})

test.each([
  ['90', 90_000],
  [new Date(now + 30_000).toUTCString(), 30_000],
  [undefined, 60_000],
  ['soon', 60_000],
])('a 429 with Retry-After %s rests for %i ms', (asked, rest) => {
  const client = realDebrid('fake-key')
  const reply = new Response(null, {
    status: 429,
    headers: asked === undefined ? {} : { 'retry-after': asked },
  })
  keyFailed(
    client,
    new DebridFailure('account_limited', { retryAfterMs: retryAfter(reply) }),
  )
  vi.setSystemTime(now + rest - 1)
  expect(restOf(client)?.kind).toBe('account_limited')
  vi.setSystemTime(now + rest)
  expect(restOf(client)).toBeUndefined()
})
