// @vitest-environment happy-dom
// Operações follows a run while someone looks (#276, #553, #3487): it asks again on its own until the run ends, and
// stops with the page hidden or left. The reads are the test's.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, render, screen } from '@testing-library/react'
import {
  afterEach,
  beforeEach,
  expect,
  onTestFinished,
  test,
  vi,
} from 'vite-plus/test'
import { receiveFailures } from '@filmes/finder/failure-report'
import type {
  EvaluationPanel,
  OperationsPage,
  ReplayJob,
} from '#/platform/operations'
import { Operations } from './operations'

const START = { by: 'Bruno', startedAt: '2026-11-20T10:00:00Z' }
const panel = (job: EvaluationPanel['job']): EvaluationPanel => ({
  folder: 'ready',
  job,
  report: null,
  previous: null,
})
const evaluating = (progress: number) =>
  panel({
    ...START,
    state: 'running',
    progress,
    message: `Passo ${progress}`,
  } as EvaluationPanel['job'])
const stopped = panel({
  ...START,
  state: 'failed',
  finishedAt: '2026-11-20T10:01:00Z',
  error: { code: 'internal', message: 'parou' },
} as EvaluationPanel['job'])
const replaying: ReplayJob = { ...START, state: 'running' }
const replayed: ReplayJob = {
  ...START,
  state: 'done',
  finishedAt: '2026-11-20T10:01:00Z',
  result: { error: { code: 'internal', message: 'parou' } },
}

const readEvaluation = vi.fn<() => Promise<EvaluationPanel>>()
const readReplay = vi.fn<() => Promise<ReplayJob>>()

function open(part: Partial<Pick<OperationsPage, 'evaluation' | 'replay'>>) {
  const page: OperationsPage = {
    push: null,
    evaluation: panel({ state: 'idle' }),
    consult: null,
    replay: { state: 'idle' },
    schema: null,
    notifications: null,
    ...part,
  }
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <Operations
        page={page}
        readEvaluation={readEvaluation}
        readReplay={readReplay}
      />
    </QueryClientProvider>,
  )
}

/** `ms` go by, and what came in them is drawn. */
const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms + 1))
const look = (state: DocumentVisibilityState) =>
  act(async () => {
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state)
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }))
  })

beforeEach(() => {
  vi.useFakeTimers()
  readEvaluation.mockReset().mockResolvedValue(evaluating(0.5))
  readReplay.mockReset().mockResolvedValue(replaying)
})
afterEach(async () => {
  await look('visible')
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

test('the evaluation is asked every second until it ends, and its end takes the focus', async () => {
  open({ evaluation: evaluating(0.1) })
  expect(readEvaluation).not.toHaveBeenCalled()
  await pass(1000)
  expect(readEvaluation).toHaveBeenCalledTimes(1)
  readEvaluation.mockResolvedValue(stopped)
  await pass(1000)
  expect(screen.getByRole('button', { name: 'Avaliar' })).toBeTruthy()
  expect(document.activeElement).not.toBe(document.body)
  await pass(10_000)
  expect(readEvaluation).toHaveBeenCalledTimes(2)
})

test('the replay is asked every two seconds until it ends', async () => {
  open({ replay: replaying })
  await pass(2000)
  expect(readReplay).toHaveBeenCalledTimes(1)
  readReplay.mockResolvedValue(replayed)
  await pass(2000)
  expect(screen.getByRole('button', { name: 'Repetir de novo' })).toBeTruthy()
  await pass(10_000)
  expect(readReplay).toHaveBeenCalledTimes(2)
})

test('a read that fails says why, and the run is asked about again', async () => {
  const send = vi.fn<(failure: object) => void>()
  onTestFinished(receiveFailures({ leaves: async () => true, send }))
  const lost = new TypeError('Failed to fetch')
  readEvaluation.mockRejectedValueOnce(lost)
  open({ evaluation: evaluating(0.1) })
  await pass(1000)
  expect(send.mock.calls.map(([failure]) => failure)).toEqual([
    { operation: 'page', error: lost },
  ])
  await pass(1000)
  expect(readEvaluation).toHaveBeenCalledTimes(2)
  expect(send).toHaveBeenCalledTimes(1)
})

test('with nothing running, nothing is asked', async () => {
  open({})
  await pass(10_000)
  expect(readEvaluation).not.toHaveBeenCalled()
  expect(readReplay).not.toHaveBeenCalled()
})

test('a hidden page asks nothing, and asks again once seen', async () => {
  open({ evaluation: evaluating(0.1), replay: replaying })
  await look('hidden')
  await pass(10_000)
  expect(readEvaluation).not.toHaveBeenCalled()
  expect(readReplay).not.toHaveBeenCalled()
  await look('visible')
  await pass(2000)
  expect(readEvaluation).toHaveBeenCalled()
  expect(readReplay).toHaveBeenCalled()
})

test('a page she left asks nothing', async () => {
  const { unmount } = open({ evaluation: evaluating(0.1), replay: replaying })
  unmount()
  await pass(10_000)
  expect(readEvaluation).not.toHaveBeenCalled()
  expect(readReplay).not.toHaveBeenCalled()
})

test('an answer that did not come does not end the watch', async () => {
  open({ replay: replaying })
  readReplay.mockRejectedValueOnce(new Error('down'))
  await pass(2000)
  await pass(2000)
  expect(readReplay).toHaveBeenCalledTimes(2)
})
