// A play never keeps the thread: on the real clock, in a thread of its own, since
// one that goes round without a wait would stop this test too (#6242).
import { once } from 'node:events'
import { Worker } from 'node:worker_threads'
import { expect, test } from 'vite-plus/test'

/** The HD opens after 6 s. */
const DEADLINE_MS = 10_000

test('the timers run while a slow HD opens and an HD link fails', async () => {
  const worker = new Worker(
    new URL('../test/real-clock-worker.ts', import.meta.url),
    { stdout: true, stderr: true },
  )
  try {
    expect(await once(worker, 'message')).toEqual(['began'])
    const signal = AbortSignal.timeout(DEADLINE_MS)
    const [ends] = (await once(worker, 'message', { signal })) as [
      Record<string, string>,
    ]
    expect(Object.keys(ends)).toHaveLength(8)
    expect(new Set(Object.values(ends))).toEqual(
      new Set(['https://cdn.example/a.mkv']),
    )
  } finally {
    await worker.terminate()
  }
}, 18_000)
