// The commands of the daily run, over a stand-in for the command line: no
// device, no network.
import { existsSync, readFileSync } from 'node:fs'
import { expect, it } from 'vite-plus/test'
import type { DailyBuilds } from './daily-issue.ts'
import {
  buildsFor,
  commitsOver,
  DAILY_REQUESTER,
  devicesOver,
  issuesOver,
  prepareDaily,
  readReport,
} from './daily-world.ts'
import type { CommandRunner } from './devq.ts'
import type { ApkInspector } from './preflight.ts'
import { judgeDeviceRun } from './verdict.ts'

const RELEASE = '62f1cd6fe7072475bebcc2a48eb5ebea27947f18'
const MASTER = '9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b'
const BUILDS: DailyBuilds = {
  base: { id: 'finder-1.2.0-beta.66', commit: RELEASE },
  candidate: { id: 'master-9a8b7c6d5', commit: MASTER },
}
const passingApkInspector: ApkInspector = async (filePath) => ({
  status: 'pass',
  sha256: filePath.includes('master') ? 'b'.repeat(64) : 'a'.repeat(64),
  reasons: [],
})
const OPTIONS = {
  apks: { base: '/lab/release.apk', candidate: '/lab/master.apk' },
  clipUrl: 'http://192.168.1.10:5181/clip.mp4',
  apkInspector: passingApkInspector,
  now: () => new Date('2026-12-31T03:00:00Z'),
}

type Answer = string | number | [exitCode: number, stdout: string]

/** Answers each command by the first key it starts with; a list gives its
 * answers in turn. */
function shell(answers: Record<string, Answer | (() => Answer)>) {
  const calls: string[] = []
  const envs: (NodeJS.ProcessEnv | undefined)[] = []
  const files: string[] = []
  const run: CommandRunner = async (file, args, env) => {
    const line = [file, ...args].join(' ').replace(/ -C \S+/, '')
    calls.push(line)
    envs.push(env)
    for (const arg of args)
      if (/device-suite-.*\.(json|md)$/.test(arg))
        files.push(readFileSync(arg, 'utf8'))
    const key = Object.keys(answers).find((start) => line.startsWith(start))
    if (key === undefined) throw new Error(`not expected: ${line}`)
    const found = answers[key]!
    const answer = typeof found === 'function' ? found() : found
    const [exitCode, stdout] = Array.isArray(answer)
      ? answer
      : typeof answer === 'number'
        ? [answer, '']
        : [0, answer]
    return { exitCode, stdout, stderr: '' }
  }
  return { run, calls, envs, files }
}

const report = (device: 'redmi' | 'tcl', builds = BUILDS) => ({
  suiteId: 'device-suite-v1',
  results: [
    judgeDeviceRun({
      schemaVersion: 1,
      device: { id: device, model: 'a model', os: 'Android 11' },
      builds,
      flow: 'seek',
      metric: 'seek_time',
      unit: 'ms',
      status: 'interrupted',
      statusReason: 'human_activity_detected',
      pairs: [],
    }),
  ],
})

it('leaves a device to a person and to the open requests', async () => {
  const why = async (inUse: Answer, list: Answer = '[]') => {
    const { run } = shell({ 'devq in-use tcl': inUse, 'devq list': list })
    return devicesOver(run, OPTIONS).unavailable('tcl')
  }
  expect(await why(0)).toBeNull()
  expect(await why(0, '[{"id":7}]')).toBe('queue')
  // The reason `devq` gives stays out: it may say what the person does.
  expect(await why([5, '{"reason":"watching a film"}'])).toBe('person')
  expect(await why(6)).toBe('queue')
  expect(await why(7)).toBe('unreachable')
})

it('sends one marked request with both APKs and reads the report of its result', async () => {
  const sent = report('redmi')
  const { run, calls, files } = shell({
    'devq submit': 'sent\n612\n',
    'devq wait 612': JSON.stringify({ state: 'done', result: sent }),
  })
  const measured = await devicesOver(run, OPTIONS).measure('redmi', BUILDS, 15)
  expect(measured).toEqual({ report: sent })
  expect(calls[0]).toContain('--file /lab/release.apk --file /lab/master.apk')
  const request = JSON.parse(files[0]!)
  expect(request).toMatchObject({
    device: 'redmi',
    suite: true,
    emulation: false,
    only_this_device: true,
    minutes: 15,
    urgency: 'idle',
    build: { apk_sha256: 'b'.repeat(64) },
  })
  expect(request).not.toHaveProperty('ticket')
  expect(request.steps.join(' ')).toContain('--base-apk release.apk')
  expect(request.steps.join(' ')).toContain('--candidate-apk master.apk')
  expect(request.steps.join(' ')).toContain('--max-minutes 15')
  expect(existsSync(calls[0]!.split(' ')[2]!)).toBe(false)
})

it('names how a request ended without a report', async () => {
  const other = { ...BUILDS, base: { ...BUILDS.base, id: 'finder-1.0.0' } }
  for (const [ended, status, reason] of [
    [[10, '{"state":"failed"}'], 'interrupted', 'request_failed'],
    [[11, '{"state":"returned"}'], 'not_run', 'request_returned'],
    [[12, '{}'], 'not_run', 'request_cancelled'],
    [[1, 'fatal'], 'not_run', 'devq_wait_exit_1'],
    // Another device's, another build's and a free-form one are no result.
    ...[report('tcl'), report('redmi', other), { fps: 60 }].map(
      (result) =>
        [
          [0, JSON.stringify({ result })],
          'not_run',
          'result_not_in_the_suite_format',
        ] as const,
    ),
  ] as const) {
    const { run } = shell({
      'devq submit': '612',
      'devq wait': () => [...ended] as [number, string],
    })
    expect(
      await devicesOver(run, OPTIONS).measure('redmi', BUILDS, 15),
    ).toEqual({ status, reason })
  }
})

it('withdraws a request that found no idle time, and waits for one that began', async () => {
  const idle = shell({
    'devq submit': '612',
    'devq wait': 13,
    'devq cancel 612': 0,
  })
  expect(
    await devicesOver(idle.run, OPTIONS).measure('redmi', BUILDS, 15),
  ).toEqual({ status: 'not_run', reason: 'no_idle_time' })

  const waits: Answer[] = [13, JSON.stringify({ result: report('redmi') })]
  const began = shell({
    'devq submit': '612',
    'devq wait': () => waits.shift()!,
    'devq cancel 612': 1,
  })
  expect(
    await devicesOver(began.run, OPTIONS).measure('redmi', BUILDS, 15),
  ).toEqual({ report: report('redmi') })
})

it('refuses APK names the keeper could not tell apart or would run', () => {
  const { run } = shell({})
  const over = (base: string, candidate: string) => () =>
    devicesOver(run, { ...OPTIONS, apks: { base, candidate } })
  expect(over('/a/lab.apk', '/b/lab.apk')).toThrow('different file names')
  expect(over('/a/lab.apk', '/b/x; reboot.apk')).toThrow('only letters')
})

it('runs lab APK validation before devq submit and refuses invalid or unverified APKs (#5892)', async () => {
  const { run, calls } = shell({})
  const failBase = devicesOver(run, {
    ...OPTIONS,
    apkInspector: async (filePath) =>
      filePath.includes('release')
        ? { status: 'fail', sha256: 'a'.repeat(64), reasons: ['debuggable'] }
        : { status: 'pass', sha256: 'b'.repeat(64), reasons: [] },
  })
  await expect(failBase.measure('redmi', BUILDS, 15)).rejects.toThrow(
    /base APK failed lab checks: debuggable/,
  )
  expect(calls).toEqual([])

  const unverifiedCandidate = devicesOver(run, {
    ...OPTIONS,
    apkInspector: async (filePath) =>
      filePath.includes('master')
        ? { status: 'unverified', reason: 'missing ANDROID_HOME' }
        : { status: 'pass', sha256: 'a'.repeat(64), reasons: [] },
  })
  await expect(
    unverifiedCandidate.measure('redmi', BUILDS, 15),
  ).rejects.toThrow(/candidate APK could not be verified: missing ANDROID_HOME/)
  expect(calls).toEqual([])
})

it('submits TV pool idle requests without only_this_device and accepts a concrete TV report (#5898)', async () => {
  const sent = report('tcl')
  const { run, files } = shell({
    'devq submit': '701\n',
    'devq wait 701': JSON.stringify({ state: 'done', result: sent }),
  })
  const measured = await devicesOver(run, OPTIONS).measure('tv', BUILDS, 15)
  expect(measured).toEqual({ report: sent })
  const request = JSON.parse(files[0]!)
  expect(request).toMatchObject({
    device: 'tv',
    suite: true,
    emulation: false,
    urgency: 'idle',
    minutes: 15,
  })
  // A phone report is still rejected for a TV pool request.
  const wrongKind = shell({
    'devq submit': '702\n',
    'devq wait 702': JSON.stringify({ state: 'done', result: report('redmi') }),
  })
  expect(
    await devicesOver(wrongKind.run, OPTIONS).measure('tv', BUILDS, 15),
  ).toEqual({ status: 'not_run', reason: 'result_not_in_the_suite_format' })
})

it('cancels still-open previous-day daily requests before submitting today and records not_run/interrupted (#5898)', async () => {
  const { run, calls } = shell({
    'devq list --json': JSON.stringify([
      // Previous-day TV pool request: cancelled cleanly -> not_run
      {
        id: 501,
        device: 'tv',
        requester: DAILY_REQUESTER,
        suite: true,
        created_at: '2026-12-30T03:00:00Z',
      },
      // Previous-day concrete TV request already running: cancel fails -> interrupted
      {
        id: 502,
        device: 'firestick2',
        requester: DAILY_REQUESTER,
        suite: true,
        purpose: 'daily run (2026-12-30): old',
      },
      // Today's request: untouched
      {
        id: 503,
        device: 'tv',
        requester: DAILY_REQUESTER,
        suite: true,
        created_at: '2026-12-31T02:00:00Z',
      },
      // Non-daily request: untouched
      {
        id: 504,
        device: 'tcl',
        requester: 'someone else',
        created_at: '2026-12-29T10:00:00Z',
      },
      // Phone request: ignored when cancelling tv target
      {
        id: 505,
        device: 'redmi',
        requester: DAILY_REQUESTER,
        suite: true,
        created_at: '2026-12-30T03:00:00Z',
      },
    ]),
    'devq cancel 501': 0,
    'devq cancel 502': 1,
  })
  const cancelled = await devicesOver(run, OPTIONS).cancelPrevious!(
    'tv',
    '2026-12-31',
  )
  expect(cancelled).toEqual([
    {
      id: '501',
      device: 'tv',
      status: 'not_run',
      reason: 'cancelled_by_next_day',
    },
    {
      id: '502',
      device: 'tv',
      status: 'interrupted',
      reason: 'superseded_while_running',
    },
  ])
  expect(calls.filter((line) => line.startsWith('devq cancel'))).toEqual([
    'devq cancel 501 --reason superseded by the next daily run',
    'devq cancel 502 --reason superseded by the next daily run',
  ])
})

it('reads who holds the release from the state, the reason and the label', async () => {
  const issue = (number: number, more: object) => ({
    number,
    title: 'Device regression since the last release',
    body: 'text',
    state: 'OPEN',
    stateReason: null,
    labels: [{ name: 'device-regression' }],
    ...more,
  })
  const { run, calls, envs } = shell({
    'gh auth switch -u YgorPerez': '',
    'gh auth token --user YgorPerez': 'a-token',
    'gh issue list --label device-regression': JSON.stringify([
      issue(1, {}),
      issue(2, { state: 'CLOSED', stateReason: 'COMPLETED' }),
      issue(3, { state: 'CLOSED', stateReason: 'NOT_PLANNED' }),
    ]),
    'gh issue list --author YgorPerez': JSON.stringify([
      issue(1, {}),
      issue(4, { labels: [] }),
      issue(5, { labels: [], title: 'About a device regression' }),
    ]),
  })
  const found = await issuesOver(run).list()
  expect(
    found
      .map(({ number, state, released }) => [number, state, released])
      .toSorted(([a], [b]) => Number(a) - Number(b)),
  ).toEqual([
    [1, 'open', false],
    [2, 'closed', false],
    [3, 'closed', true],
    [4, 'open', true],
  ])
  expect(calls.every((line) => !line.includes('a-token'))).toBe(true)
  expect(envs.some((env) => env?.['GH_TOKEN'] === 'a-token')).toBe(true)
})

it('opens the issue with its label and closes it as fixed', async () => {
  const { run, calls, files } = shell({
    'gh auth switch -u YgorPerez': '',
    'gh auth token': 'a-token',
    'gh label create device-regression --force': '',
    'gh issue create': 'https://github.com/YgorPerez/filmes/issues/6100\n',
    'gh issue close 6100': '',
  })
  const issues = issuesOver(run)
  expect(await issues.open('A title', 'the numbers')).toBe(6100)
  expect(files).toEqual(['the numbers'])
  expect(calls.find((line) => line.includes('issue create'))).toContain(
    '--label device-regression',
  )
  await issues.close(6100, 'measured')
  expect(calls.at(-1)).toContain('--reason completed --comment measured')
})

it('compares the version estavel has with a later commit of master, and nothing else', async () => {
  const git = (more: Record<string, Answer> = {}) =>
    shell({
      ...more,
      'git fetch': '',
      'gh auth switch -u YgorPerez': '',
      'git rev-parse --verify --end-of-options 62f': RELEASE,
      'git rev-parse --verify --end-of-options 9a8': MASTER,
      'git merge-base': 0,
      'git show': '{"code":1166,"name":"1.2.0-beta.66"}',
    }).run
  const released = async () => ({ code: 1166, name: '1.2.0-beta.66' })
  const builds = (run: CommandRunner, last = released) =>
    buildsFor('62f1cd6', '9a8b7c6', run, last)
  expect(await builds(git())).toEqual(BUILDS)
  await expect(
    builds(git({ [`git merge-base --is-ancestor ${MASTER}`]: 1 })),
  ).rejects.toThrow('not on master')
  await expect(
    builds(git({ [`git merge-base --is-ancestor ${RELEASE}`]: 1 })),
  ).rejects.toThrow('does not have the release')
  await expect(
    builds(git(), async () => ({ code: 1167, name: '1.2.0-beta.67' })),
  ).rejects.toThrow('has version 1166, and the last release is 1167')
})

it('lists the commits since the release without the merges', async () => {
  const { run, calls } = shell({
    'git log': `${MASTER}\tOne\twith a tab\n${RELEASE}\tTwo\n`,
  })
  expect(await commitsOver(run)(BUILDS)).toEqual([
    { sha: MASTER, subject: 'One with a tab' },
    { sha: RELEASE, subject: 'Two' },
  ])
  expect(calls[0]).toContain(`--no-merges`)
  expect(calls[0]).toContain(`${RELEASE}..${MASTER}`)
})

const START = { slotIndex: 0, firstFrameMs: 2_100, evidence: null }

it('asks for the starts with real sources in the Finder already signed in, on that device alone', async () => {
  const result = { attempts: [START] }
  const { run, calls, files } = shell({
    'devq submit': '801\n',
    'devq wait 801': JSON.stringify({ state: 'done', result }),
  })
  expect(await devicesOver(run, OPTIONS).realSources!('firestick2', 4)).toEqual(
    { result },
  )
  // No build goes along: nothing is installed over the signed-in app.
  expect(calls[0]).not.toContain('--file')
  const request = JSON.parse(files[0]!)
  expect(request).toMatchObject({
    device: 'firestick2',
    only_this_device: true,
    suite: true,
    emulation: false,
    urgency: 'idle',
    minutes: 4,
    build: { installed: true },
    // What makes the next day withdraw it when it is still open.
    requester: DAILY_REQUESTER,
    purpose: expect.stringContaining('daily run (2026-12-31)'),
  })
  const steps = request.steps.join('\n')
  expect(steps).toContain('"Teste"')
  expect(steps).toContain('first 2 titles')
  expect(steps).toContain('5 seconds')
  expect(steps).toContain('4 minutes')
  // The clips and the APKs are of the fixed suite.
  expect(files[0]).not.toContain('192.168')
})

it('names how the starts with real sources ended without a result', async () => {
  for (const [exit, status, reason] of [
    [10, 'interrupted', 'request_failed'],
    [11, 'not_run', 'request_returned'],
    [12, 'not_run', 'request_cancelled'],
  ] as const) {
    const { run } = shell({ 'devq submit': '801', 'devq wait': [exit, '{}'] })
    expect(await devicesOver(run, OPTIONS).realSources!('redmi', 4)).toEqual({
      status,
      reason,
    })
  }
  const idle = shell({
    'devq submit': '801',
    'devq wait': 13,
    'devq cancel 801': 0,
  })
  expect(await devicesOver(idle.run, OPTIONS).realSources!('redmi', 4)).toEqual(
    { status: 'not_run', reason: 'no_idle_time' },
  )
  const broken = shell({ 'devq submit': '801', 'devq wait': 1 })
  await expect(
    devicesOver(broken.run, OPTIONS).realSources!('redmi', 4),
  ).rejects.toMatchObject({ code: 1 })
})

it('gives the keeper an executable lab run on the claimed TV and the phone without an unattached script', async () => {
  for (const target of ['tv', 'redmi'] as const) {
    const { run, files } = shell({ 'devq submit': '701', 'devq wait': 11 })
    await devicesOver(run, OPTIONS).measure(target, BUILDS, 15)
    const request = JSON.parse(files[0]!)
    expect(request).not.toHaveProperty('script')
    expect(request.steps.join(' ')).toContain('--fresh-fixture')
    expect(request.steps.join(' ')).toContain('--relay 5182:5182,5181:5181')
    expect(request.steps.join(' ')).toContain('--request-id $DEVQ_REQUEST_ID')
    expect(request.only_this_device).toBe(target === 'tv' ? undefined : true)
  }
})

it('reports a paused request as interrupted even when withdrawal succeeds', async () => {
  const { run } = shell({
    'devq list': JSON.stringify([
      {
        id: 42,
        requester: DAILY_REQUESTER,
        device: 'redmi',
        submitted_at: '2026-12-30T23:00:00Z',
        progress: { slots: 1 },
      },
      {
        id: 43,
        requester: DAILY_REQUESTER,
        device: 'redmi',
        submitted_at: '2026-12-31T01:00:00Z',
      },
    ]),
    'devq cancel': 0,
  })
  expect(
    await devicesOver(run, OPTIONS).cancelPrevious!('redmi', '2026-12-31'),
  ).toMatchObject([{ id: '42', status: 'interrupted' }])
})

it('builds lab APKs from the exact published commit and the fetched master tip', async () => {
  const { run, calls } = shell({
    'gh auth switch -u YgorPerez': '',
    'git fetch': '',
    'git rev-parse --verify --end-of-options 62f': RELEASE,
    'git rev-parse --verify --end-of-options origin/master': MASTER,
    'git merge-base': 0,
    'git show': '{"code":1166}',
    curl: 0,
    sha256sum: 'a'.repeat(64) + '  source.tar.gz',
    'tar -xOzf': 'Commit: ' + RELEASE,
    bash: 0,
  })
  const release = {
    code: 1166,
    name: '1.2.0-beta.66',
    sourceSha256: 'a'.repeat(64),
  }
  expect(await prepareDaily(OPTIONS.apks, run, async () => release)).toEqual(
    BUILDS,
  )
  expect(calls.filter((c) => c.startsWith('bash'))).toEqual([
    expect.stringContaining(RELEASE + ' /lab/release.apk'),
    expect.stringContaining(MASTER + ' /lab/master.apk'),
  ])
})

it('includes time from the keeper claim to closure even when the suite reports less', async () => {
  const result = report('redmi')
  const { run } = shell({
    'devq submit': '123',
    'devq wait': JSON.stringify({
      run: { started_at: '2026-12-31T00:00:00Z' },
      closed_at: '2026-12-31T00:12:28Z',
      result,
    }),
  })
  expect(
    await devicesOver(run, OPTIONS).measure('redmi', BUILDS, 15),
  ).toMatchObject({ deviceMinutes: 748 / 60 })
})

it('rejects stale commits even in a later result with matching build ids', () => {
  for (const role of ['base', 'candidate'] as const) {
    const stale = report('redmi', {
      ...BUILDS,
      [role]: { ...BUILDS[role], commit: 'c'.repeat(40) },
    })
    expect(
      readReport(
        { results: [...report('redmi').results, ...stale.results] },
        'redmi',
        BUILDS,
      ),
    ).toBeNull()
  }
})
