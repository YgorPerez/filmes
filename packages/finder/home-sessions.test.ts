import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { sessionsDay } from './home-sessions.ts'

void test('the day turns at midnight in São Paulo, asked for just before it too', () => {
  assert.equal(sessionsDay(new Date('2026-11-21T02:59:59Z')), '2026-11-20')
  assert.equal(sessionsDay(new Date('2026-11-21T03:00:00Z')), '2026-11-21')
  assert.equal(sessionsDay(new Date('2026-11-21T02:59:59Z')), '2026-11-20')
})

void test('the day is written out once, however often Início asks (#4874)', (t) => {
  const written = t.mock.method(Date.prototype, 'toLocaleDateString')
  for (const second of [1, 2, 3, 30, 59])
    assert.equal(
      sessionsDay(new Date(Date.UTC(2026, 10, 20, 12, 1, second))),
      '2026-11-20',
    )
  assert.equal(written.mock.callCount(), 1)
})
