// Starts with real sources (#5901): what they record, offline.
import { expect, it, vi } from 'vite-plus/test'
import {
  classifyRealSourceFailure,
  recordRealSources,
  type RealSourceEvidence,
  type RealSourcesRun,
} from './real-sources.ts'

/** What a start left behind when nothing of it could be seen. */
const UNSEEN: RealSourceEvidence = {
  connection: null,
  server: null,
  resolver: null,
  source: null,
  player: null,
}
/** Up to the source, all went well. */
const RESOLVED: RealSourceEvidence = {
  ...UNSEEN,
  connection: 'reached',
  server: 'ok',
  resolver: { status: 200, noSource: false },
}
const seen = (more: Partial<RealSourceEvidence>, from = RESOLVED) =>
  classifyRealSourceFailure({ ...from, ...more })

it('blames the network when the device never reached the Finder server', () => {
  for (const connection of ['no_route', 'dns', 'timeout'] as const)
    expect(seen({ connection }, UNSEEN)).toBe('network')
})

it('blames the server when it is down or the resolver refuses', () => {
  expect(seen({ connection: 'reached', server: 'unavailable' }, UNSEEN)).toBe(
    'server',
  )
  for (const status of [400, 401, 404, 429, 500, 503])
    expect(seen({ resolver: { status, noSource: false } })).toBe('server')
})

it('blames the source when there is none or the external one does not answer', () => {
  for (const status of [200, 404, 503])
    expect(seen({ resolver: { status, noSource: true } })).toBe('source')
  for (const status of [403, 404, 500, 502, 599])
    expect(
      seen({ source: { status, timedOut: false, bytesDelivered: false } }),
    ).toBe('source')
  for (const status of [null, 200])
    expect(
      seen({ source: { status, timedOut: true, bytesDelivered: false } }),
    ).toBe('source')
})

it('blames the player when it had the bytes and showed no picture', () => {
  for (const status of [200, 206])
    for (const player of ['error', 'timeout'] as const)
      expect(
        seen({
          source: { status, timedOut: false, bytesDelivered: true },
          player,
        }),
      ).toBe('player')
})

it('takes the first link of the chain that broke', () => {
  const broken = {
    resolver: { status: 500, noSource: false },
    source: { status: 404, timedOut: false, bytesDelivered: false },
    player: 'error',
  } as const
  expect(seen({ ...broken, connection: 'dns' }, UNSEEN)).toBe('server')
  expect(seen(broken)).toBe('server')
  expect(seen({ ...broken, resolver: RESOLVED.resolver })).toBe('source')
})

it('leaves unknown what the evidence does not settle', () => {
  const delivered = { status: 200, timedOut: false, bytesDelivered: true }
  expect(classifyRealSourceFailure(null)).toBe('unknown')
  expect(classifyRealSourceFailure(UNSEEN)).toBe('unknown')
  expect(classifyRealSourceFailure(RESOLVED)).toBe('unknown')
  // A player without bytes, and bytes without a word of the player.
  expect(seen({ player: 'error' })).toBe('unknown')
  expect(seen({ source: delivered })).toBe('unknown')
  expect(
    seen({ source: { ...delivered, bytesDelivered: false }, player: 'error' }),
  ).toBe('unknown')
  // A status that no rule names.
  expect(
    seen({ source: { status: 429, timedOut: false, bytesDelivered: false } }),
  ).toBe('unknown')
  // The device both missed the server and had its answer.
  expect(seen({ connection: 'timeout' })).toBe('unknown')
})

const NO_SOURCE = { ...RESOLVED, resolver: { status: 404, noSource: true } }
const STARTED = { slotIndex: 0, firstFrameMs: 2_340, evidence: null }
const FAILED = { slotIndex: 1, firstFrameMs: null, evidence: NO_SOURCE }

/** One device whose fixed suite left `minutes`, and what its starts gave. */
async function record(minutes: number, run: RealSourcesRun | Error) {
  const asked: [device: string, minutes: number][] = []
  const said = vi.spyOn(console, 'error').mockReturnValue()
  try {
    const result = await recordRealSources(
      async (device, limit) => {
        asked.push([device, limit])
        if (run instanceof Error) throw run
        return run
      },
      { device: 'firestick2', suiteCompleted: true, minutesLeft: minutes },
    )
    return { result, asked, log: said.mock.calls.flat().join(' ') }
  } finally {
    said.mockRestore()
  }
}
const attempts = (...list: unknown[]) => ({ result: { attempts: list } })

it('runs with four minutes left, and records each start by its place in the row', async () => {
  for (const minutes of [4, 15]) {
    const { result, asked } = await record(minutes, attempts(STARTED, FAILED))
    expect(asked).toEqual([['firestick2', 4]])
    expect(result).toEqual({
      informative: true,
      device: 'firestick2',
      status: 'completed',
      reason: null,
      attempts: [
        { slotIndex: 0, outcome: 'started', firstFrameMs: 2_340 },
        {
          slotIndex: 1,
          outcome: 'failed',
          failure: 'source',
          evidence: NO_SOURCE,
        },
      ],
    })
  }
})

it('does not run with less than four minutes left', async () => {
  for (const minutes of [3.99, 0, -5]) {
    const { result, asked } = await record(minutes, attempts(STARTED))
    expect(asked).toEqual([])
    expect(result).toEqual({
      informative: true,
      device: 'firestick2',
      status: 'not_run',
      reason: 'budget_exhausted',
      attempts: [],
    })
  }
})

it('leaves alone a device whose fixed suite did not end', async () => {
  const run = vi.fn<() => Promise<RealSourcesRun>>()
  for (const at of [
    { device: 'redmi', suiteCompleted: false, minutesLeft: 30 },
    { device: null, suiteCompleted: true, minutesLeft: 30 },
  ] as const)
    expect(await recordRealSources(run, at)).toMatchObject({
      device: at.device,
      status: 'not_run',
      reason: 'fixed_suite_not_completed',
    })
  expect(run).not.toHaveBeenCalled()
})

it('says why the starts did not run, without the text of an error', async () => {
  const returned = { status: 'not_run', reason: 'request_returned' } as const
  expect((await record(9, returned)).result).toMatchObject(returned)

  const { result, log } = await record(
    9,
    Object.assign(new Error('secret at /home/x'), { code: 'ENOENT' }),
  )
  expect(result).toMatchObject({ status: 'not_run', reason: 'runner_failed' })
  expect(log).toContain('ENOENT')
  expect(log).not.toContain('secret')
})

/** What the refused records below say and the log may not repeat. */
const PRIVATE = [
  'The Matrix',
  'tt0133093',
  'someone',
  'Someone',
  'example.com',
  '203.0.113.9',
  'abc123',
]

it('refuses a record that says what was played, from where or by whom', async () => {
  for (const [private_, label] of [
    [{ title: 'The Matrix' }, 'title label'],
    [{ note: 'tt0133093' }, 'title identifier'],
    [{ note: 'someone@example.com' }, 'email address'],
    [{ profile: 'Someone' }, 'account label'],
    [{ note: 'https://cdn.example.com/a.mkv?x=1' }, 'URL'],
    [{ note: '203.0.113.9' }, 'IPv4 address'],
    [{ api_key: 'abc123' }, 'secret label'],
    // Nothing names these, but no field takes free text.
    [{ note: 'The Matrix' }, 'not in the format'],
    [{ 'The Matrix': true }, 'not in the format'],
  ] as const) {
    for (const run of [
      attempts({ ...STARTED, ...private_ }),
      attempts({ ...FAILED, slotIndex: 0, evidence: private_ }),
      { result: { attempts: [STARTED], ...private_ } },
    ]) {
      const { result, log } = await record(9, run)
      expect(result).toEqual({
        informative: true,
        device: 'firestick2',
        status: 'not_run',
        reason: 'record_refused',
        attempts: [],
      })
      expect(log).toContain(label)
      for (const text of PRIVATE) expect(log).not.toContain(text)
    }
  }
})

it('refuses a record that is not whole', async () => {
  const evidence = (more: object) =>
    attempts({ ...FAILED, slotIndex: 0, evidence: { ...RESOLVED, ...more } })
  for (const run of [
    { result: undefined },
    { result: [] },
    attempts(),
    attempts(null),
    attempts(STARTED, STARTED),
    attempts(STARTED, FAILED, { ...STARTED, slotIndex: 2 }),
    attempts({ ...STARTED, slotIndex: 1 }),
    attempts({ ...STARTED, firstFrameMs: -1 }),
    attempts({ ...STARTED, firstFrameMs: Number.NaN }),
    attempts({ slotIndex: 0, firstFrameMs: null }),
    evidence({ connection: 'offline' }),
    evidence({ server: 'busy' }),
    evidence({ resolver: { status: '500', noSource: false } }),
    evidence({ resolver: { status: 500 } }),
    evidence({ source: { status: 42, timedOut: false, bytesDelivered: true } }),
    evidence({ player: 'codec' }),
  ])
    expect((await record(9, run)).result).toMatchObject({
      status: 'not_run',
      reason: 'record_refused',
      attempts: [],
    })
})
