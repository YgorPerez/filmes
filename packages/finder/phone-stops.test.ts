import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import test from 'node:test'
import { appDied } from './phone-latency.ts'
import { causeOf, codeOf, readReason, stopError } from './phone-stops.ts'

void test('a reason survives the error output of the tool, and any other text has none', () => {
  const { message } = stopError('page-not-open', 'after 15 s', 'open-list')
  assert.deepEqual(readReason(message), {
    reason: 'page-not-open',
    kind: 'open-list',
  })
  assert.deepEqual(readReason(stopError('app-died', 'guard 7').message), {
    reason: 'app-died',
  })
  for (const text of ['Command failed: adb', 'toString: no', 'the cable'])
    assert.deepEqual(readReason(text), { reason: 'other' })
})

void test('a failure is told by its status, signal, code or timeout, never by its text', async () => {
  const run = (code: string) => {
    const { status, signal } = spawnSync(process.execPath, ['-e', code])
    return codeOf({ status, signal })
  }
  assert.equal(run('process.exit(3)'), 'exit 3')
  if (process.platform !== 'win32')
    assert.equal(run('process.kill(process.pid, "SIGKILL")'), 'SIGKILL')
  const { error } = spawnSync('no-such-program')
  assert.equal(codeOf(error), 'ENOENT')
  assert.equal(
    codeOf(new Error('x', { cause: { code: 'HTTP 503' } })),
    'HTTP 503',
  )
  const late = AbortSignal.timeout(1)
  await new Promise((done) => late.addEventListener('abort', done))
  assert.equal(codeOf(late.reason), 'timeout')
  assert.equal(codeOf(new Error('/home/ana')), undefined)
  assert.equal(causeOf(new TypeError('/home/ana')), 'TypeError')
})

void test('an app that crashed, hung or is gone is told from one behind another', () => {
  const phone = (pid: string, events: string) => {
    const asked: string[] = []
    const shell = (command: string) => {
      asked.push(command)
      return command.startsWith('pidof') ? pid : events
    }
    return { asked, died: appDied(shell, 'app.id', 1_798_000_000_500) }
  }
  assert.equal(phone('', '').died, true)
  const alive = phone('812\n', '--------- beginning of events\n')
  assert.equal(alive.died, false)
  // Only what happened since the route began.
  assert.match(alive.asked[1]!, /-T 1798000000\.500 /)
  const event = (name: string, app: string) =>
    phone('900', `01-02 10:00:00.000 1000 1 I ${name}: [0,812,${app},550,x]`)
      .died
  assert.equal(event('am_crash', 'app.id'), true)
  assert.equal(event('am_anr', 'app.id'), true)
  assert.equal(event('am_crash', 'app.id.other'), false)
})
