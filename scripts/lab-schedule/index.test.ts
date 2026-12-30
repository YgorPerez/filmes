import { afterEach, expect, it, vi } from 'vite-plus/test'
import { scheduleLab, type Evidence, type Scenario } from './index.ts'

function scenario(id: string, options: Partial<Scenario> = {}): Scenario {
  return {
    id,
    paths: ['player/' + id, 'shared.ts'],
    mandatory: true,
    run: async () => 'passed',
    correctedRetry: async () => 'passed',
    ...options,
  }
}

afterEach(() => {
  vi.useRealTimers()
})

it('selects whole path segments once and returns early on a warm hit', async () => {
  vi.useFakeTimers()
  const { first, done } = scheduleLab(
    [scenario('audio'), scenario('audio-track'), scenario('seek')],
    [
      'player\\audio-track\\index.ts',
      'player/audio-track/test.ts',
      'player/seek',
    ],
  )
  const report = await first
  expect(report).toEqual(await done)
  expect(report.verdict).toBe('passed')
  expect(report.checks.map((check) => check.id)).toEqual([
    'audio-track',
    'seek',
  ])
  expect(vi.getTimerCount()).toBe(0)
})

it.each(
  [[], ['player/audio', 'unknown.ts'], ['shared.ts']].map((changes) => ({
    changes,
  })),
)('covers the whole fixture for $changes', async ({ changes }) => {
  const { done } = scheduleLab([scenario('audio'), scenario('seek')], changes)
  expect((await done).checks).toHaveLength(2)
})

it('reports at one minute without cancelling or serializing the remaining work', async () => {
  vi.useFakeTimers()
  const gate = Promise.withResolvers<Evidence>()
  const long = (id: string) =>
    scenario(id, { long: true, run: () => gate.promise })
  const { first, done } = scheduleLab(
    [long('live'), long('vod'), long('recovery'), scenario('seek')],
    ['shared.ts'],
  )
  const received = vi.fn<() => void>()
  void first.then(received)
  await vi.advanceTimersByTimeAsync(59_999)
  expect(received).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(received).toHaveBeenCalledOnce()
  const partial = await first
  expect(partial).toMatchObject({
    complete: false,
    verdict: 'pending',
    checks: [
      { id: 'seek', state: 'passed' },
      { id: 'live', state: 'running' },
      { id: 'vod', state: 'running' },
      { id: 'recovery', state: 'queued' },
    ],
  })
  gate.resolve('passed')
  expect(await done).toMatchObject({ complete: true, verdict: 'passed' })
  expect(partial.checks[1].attempts).toEqual([])
})

it('keeps mandatory gaps pending after one corrected attempt and sanitizes failures', async () => {
  const crash = async (): Promise<Evidence> => {
    throw new Error('private path')
  }
  const { done } = scheduleLab(
    [
      scenario('audio', { run: crash }),
      scenario('live', {
        run: async () => 'incomplete',
        correctedRetry: crash,
      }),
    ],
    [],
  )
  const report = await done
  expect(report).toMatchObject({
    complete: true,
    verdict: 'pending',
    checks: [
      { state: 'passed', attempts: ['runner-error', 'passed'] },
      { state: 'pending', attempts: ['incomplete', 'runner-error'] },
    ],
  })
  expect(JSON.stringify(report)).not.toContain('private path')
})

it('retains optional gaps without blocking and never retries a confirmed failure', async () => {
  const incomplete = async (): Promise<Evidence> => 'incomplete'
  const gap = scenario('live', {
    mandatory: false,
    run: incomplete,
    correctedRetry: incomplete,
  })
  expect((await scheduleLab([gap], []).done).verdict).toBe('passed')
  const failure = scenario('seek', { run: async () => 'failed' })
  expect(await scheduleLab([failure, gap], []).done).toMatchObject({
    verdict: 'failed',
    checks: [{ attempts: ['failed'] }, { state: 'pending' }],
  })
})

it('reserves time for the caller to serialize feedback within the minute', async () => {
  vi.useFakeTimers()
  const gate = Promise.withResolvers<Evidence>()
  const jobs = [scenario('browser', { run: () => gate.promise })]
  expect(() => scheduleLab(jobs, [], 1, 60001)).toThrow(RangeError)
  const work = scheduleLab(jobs, [], 1, 58000)
  await vi.advanceTimersByTimeAsync(58000)
  expect(await work.first).toMatchObject({
    complete: false,
    verdict: 'pending',
  })
  gate.resolve('passed')
  expect(await work.done).toMatchObject({ complete: true, verdict: 'passed' })
})
