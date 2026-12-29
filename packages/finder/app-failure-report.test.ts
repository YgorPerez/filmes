import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  actionFailed,
  appFailures,
  reportImportFailure,
  failureReports,
  pageBeforeYou,
  reportPage,
} from './app-failure-report.ts'
import { receiveConnection } from './connection.ts'
import { screenOpening } from './app-openings.ts'
import {
  receiveFailures,
  reportFailure,
  reportsLeave,
} from './failure-report.ts'

void test('picker reports only fixed failure codes without input or parser diagnostics', () => {
  const reports: unknown[] = []
  const stop = receiveFailures({
    leaves: async () => true,
    send: (failure) => {
      reports.push(failure)
    },
  })
  try {
    for (const code of ['anime_gzip', 'anime_xml', 'anime_json', 'private.csv'])
      reportImportFailure({ code, message: 'private' })
    assert.deepEqual(
      reports,
      ['anime_gzip', 'anime_xml', 'anime_json'].map((code) => ({
        operation: 'action',
        code,
      })),
    )
  } finally {
    stop()
  }
})

const FAILURE = { operation: 'playback', code: 'no_source' } as const

/** The native `falha`, which says `automatic`. */
function native(automatic: boolean) {
  const asked: unknown[] = []
  const call = (action: string, body: string) => {
    const input = JSON.parse(body) as { report?: unknown }
    asked.push({ action, ...input })
    return Promise.resolve(JSON.stringify(input.report ? {} : { automatic }))
  }
  return { asked, call }
}

void test('save_settings sends only known device reasons across the bridge', (t) => {
  const { asked, call } = native(true)
  t.after(receiveFailures(appFailures(call, () => false, 'finder-1146.js')))
  const secret = 'private@example.test'
  const known = ['timeout', 'offline', 'refused', 'locked', 'pair', 'missing']
  for (const code of [...known, secret, 'private_token', undefined])
    actionFailed(
      'save_settings',
      Object.assign(new Error(secret), { code }),
      [],
    )

  assert.ok(!JSON.stringify(asked).includes(secret))
  assert.deepEqual(
    asked.map(
      (input) => (input as { report: { steps: unknown } }).report.steps,
    ),
    [...known, 'unknown', 'unknown', 'unknown'].map((reason) => [
      { step: 'save_settings', ago: 0, reason },
    ]),
  )
})

const settled = () => new Promise((done) => setImmediate(done))

void test('a failure of a screen goes to the device, which asks for whoever was there', async () => {
  const off = native(false)
  const stop = receiveFailures(
    appFailures(off.call, () => false, 'finder-1146.js'),
  )
  assert.equal(await reportsLeave(['ana']), false)
  stop()
  const on = native(true)
  receiveFailures(appFailures(on.call, () => true, 'finder-1146.js'))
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
  const { send } = appFailures(call, () => false, 'finder-1146.js')
  const error = new TypeError('Duna de Ana is not a function')
  send({ operation: 'page', error }, [])
  await settled()
  const [{ report }] = asked as [{ report: Record<string, unknown> }]
  assert.equal(report['code'], 'type_error')
  assert.equal(report['reason'], 'not_a_function')
  assert.doesNotMatch(JSON.stringify(asked), /Duna|Ana/)
})

void test('an error of a page or an action says its lines in the bundle that runs, and none of Hermes', (t) => {
  const { asked, call } = native(true)
  t.after(receiveFailures(appFailures(call, () => false, 'finder-1146.js')))
  // As Hermes writes them in a release.
  const at = (message: string, lines: string[], cause?: Error) =>
    Object.assign(new TypeError(message, { cause }), {
      stack: [`TypeError: ${message}`, ...lines]
        .join('\n    at ')
        .replaceAll('BUNDLE', 'index.android.bundle'),
    })
  const error = at('Duna de Ana is not a function', [
    'tryCallOne (address at InternalBytecode.js:1:1180)',
    'open (address at BUNDLE:1:1200)',
    'apply (native)',
    'anonymous (address at /data/user/0/app/files/.expo-internal/9f8e.bundle:1:90)',
  ])
  screenOpening('/').failed(error)
  actionFailed('save_settings', error, [])
  const wrapping = at('x', ['fail (address at BUNDLE:1:7)'], error)
  actionFailed('save_settings', wrapping, [])
  const stack = ['finder-1146.js:1:1201', 'finder-1146.js:1:91']
  assert.deepEqual(
    asked.map(
      (input) => (input as { report: { stack: unknown } }).report.stack,
    ),
    [stack, stack, stack],
  )
})

void test('a failure of a screen keeps its own name, and says the app was behind and had no connection', async (t) => {
  const { asked, call } = native(true)
  const { send } = appFailures(
    call,
    () => false,
    'finder-1146.js',
    () => true,
  )
  receiveConnection(() => false)
  t.after(() => receiveConnection(() => true))
  send(
    { operation: 'page', code: 'logo_load', error: new TypeError('Ana') },
    [],
  )
  send(FAILURE, [])
  await settled()
  const [page, play] = asked as { report: Record<string, unknown> }[]
  assert.partialDeepStrictEqual(page!.report, {
    code: 'logo_load',
    hidden: true,
    offline: true,
  })
  assert.deepEqual(play!.report, FAILURE)
})

void test('what she asks to report opens the sheet about the page, never its address', () => {
  const { asked, call } = native(false)
  const place = {
    route: '/filme/$id',
    film: 'tt9000101',
    watchers: ['ana'],
    guest: false,
  }
  reportPage(call, place, { title: 'Farol' })
  assert.deepEqual(asked, [
    {
      action: 'relatar',
      guest: false,
      watchers: ['ana'],
      title: 'Farol',
      report: {
        operation: 'page',
        code: 'reported',
        route: '/filme/$id',
        film: 'tt9000101',
      },
    },
  ])
})

void test('a page with the Casa’s password or link says so to the sheet (#3206)', () => {
  const asked: { secret?: boolean }[] = []
  const call = async (_action: string, body: string) => {
    asked.push(JSON.parse(body) as { secret?: boolean })
    return '{}'
  }
  const place = { route: '/', watchers: ['ana'], guest: false }
  reportPage(call, place, { secret: true })
  assert.equal(asked[0]?.secret, true)
})

const at = (route: string, film?: string) => ({
  route,
  film,
  watchers: ['ana'],
  guest: false,
})

void test('a report from Você is about the page before it, with no picture (#3424)', () => {
  const pages = pageBeforeYou()
  const title = at('/filme/$id', 'tt9000101')
  pages.see('ana', '/filme/tt9000101', 'Farol')
  assert.deepEqual(pages.reported('ana', title, 'Farol'), {
    place: title,
    title: 'Farol',
  })
  for (const [path, route] of [
    ['/voce', '/voce'],
    ['/voce/administrar', '/voce/$secao'],
    ['/downloads/ana', '/downloads/$pessoa'],
  ] as const) {
    // Você on its way has no path of its own.
    pages.see('ana', undefined)
    pages.see('ana', path)
    assert.deepEqual(pages.reported('ana', at(route), undefined), {
      place: title,
      title: 'Farol',
      secret: true,
    })
  }
})

void test('a report from Você never says the page of another profile', () => {
  const pages = pageBeforeYou()
  const you = { place: at('/voce'), title: undefined, secret: true }
  pages.see('ana', '/sessoes')
  assert.deepEqual(pages.reported('lia', at('/voce'), undefined), you)
  // She left it for Quem vai assistir? and came back.
  pages.see(undefined, '/perfis')
  pages.see('ana', '/voce')
  assert.deepEqual(pages.reported('ana', at('/voce'), undefined), you)
})

void test('outside a profile a report is about the page she is on', () => {
  const pages = pageBeforeYou()
  const downloads = at('/downloads')
  assert.deepEqual(pages.reported(undefined, downloads, undefined), {
    place: downloads,
    title: undefined,
  })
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
