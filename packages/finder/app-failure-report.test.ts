import assert from 'node:assert/strict'
import { test } from 'node:test'
import { appFailures, failureReports } from './app-failure-report.ts'
import {
  receiveFailures,
  reportFailure,
  reportsLeave,
} from './failure-report.ts'

const FAILURE = { operation: 'playback', code: 'no_source' } as const

/** The native `falha`, which says `automatic` and `sent`. */
function native(automatic: boolean, sent = 'sent') {
  const asked: unknown[] = []
  const call = (action: string, body: string) => {
    const input = JSON.parse(body) as { report?: unknown }
    asked.push({ action, ...input })
    return Promise.resolve(
      JSON.stringify(input.report ? { sent } : { automatic }),
    )
  }
  return { asked, call }
}

const settled = () => new Promise((done) => setImmediate(done))

void test('a failure of a screen leaves only when who was there lets it', async () => {
  const off = native(false)
  const stop = receiveFailures(appFailures(off.call, () => false))
  reportFailure(FAILURE, ['ana'])
  await settled()
  assert.deepEqual(off.asked, [
    { action: 'falha', guest: false, watchers: ['ana'] },
  ])
  stop()
  const on = native(true)
  receiveFailures(appFailures(on.call, () => true))
  assert.equal(await reportsLeave(['ana']), true)
  reportFailure(FAILURE, ['ana'])
  await settled()
  assert.deepEqual(on.asked.at(-1), {
    action: 'falha',
    guest: true,
    watchers: ['ana'],
    report: FAILURE,
  })
})

void test('an error of a screen says its kind, never its message', async () => {
  const { asked, call } = native(true)
  const { sendNow } = appFailures(call, () => false)
  const error = new TypeError('Duna de Ana is not a function')
  await sendNow({ operation: 'page', error }, [])
  const [{ report }] = asked as [{ report: Record<string, unknown> }]
  assert.equal(report['code'], 'type_error')
  assert.equal(report['reason'], 'not_a_function')
  assert.doesNotMatch(JSON.stringify(asked), /Duna|Ana/)
})

void test('what she asks to send does not wait for her switch', async () => {
  const off = native(false, 'later')
  const { sendNow } = appFailures(off.call, () => false)
  assert.equal(await sendNow(FAILURE, []), 'later')
  assert.equal(off.asked.length, 1)
})

void test('the switch and the strip are the profile’s; none without a Conta', async () => {
  const asked: unknown[] = []
  const answers = [
    { reports: { automatic: true, notice: 'new' } },
    { reports: { automatic: false, notice: 'closed' } },
    { reports: null },
  ]
  const request = (action: string, body: object) => {
    asked.push({ action, ...body })
    return Promise.resolve(answers.shift())
  }
  assert.deepEqual(await failureReports(request, 'ana'), {
    automatic: true,
    notice: 'new',
  })
  assert.deepEqual(await failureReports(request, 'ana', { automatic: false }), {
    automatic: false,
    notice: undefined,
  })
  assert.equal(await failureReports(request, 'lia'), null)
  assert.deepEqual(asked, [
    { action: 'relatorios', person: 'ana' },
    { action: 'relatorios', person: 'ana', automatic: false },
    { action: 'relatorios', person: 'lia' },
  ])
})
