// A play never keeps the thread: on the real clock, in a thread of its own, since
// one that goes round without a wait would stop this test too (#6242).
import { once } from 'node:events'
import { Worker } from 'node:worker_threads'
import { expect, test } from 'vite-plus/test'

/** The HD opens after 6 s, and the search for a language ends after 9 s. */
const DEADLINE_MS = 10_000
const SEARCH_ENDS_MS = 13_000
/** With the time that the thread takes to begin. */
const TEST_MS = 26_000

/** What the plays of `name` end with, heard by `deadline`: the thread is ended from
 * here, whatever keeps it. */
async function played<A>(
  name: 'all' | 'unread' | 'disagrees' | 'picked' | 'links',
  deadline: number,
) {
  const worker = new Worker(
    new URL('../test/real-clock-worker.ts', import.meta.url),
    { stdout: true, stderr: true, workerData: name },
  )
  try {
    expect(await once(worker, 'message')).toEqual(['began'])
    const signal = AbortSignal.timeout(deadline)
    const [ends] = (await once(worker, 'message', { signal })) as [A]
    return ends
  } finally {
    await worker.terminate()
  }
}

test.concurrent(
  'the timers run while a slow HD opens and an HD link fails',
  async () => {
    const ends = await played<Record<string, string>>('all', DEADLINE_MS)
    expect(Object.keys(ends)).toHaveLength(8)
    expect(new Set(Object.values(ends))).toEqual(
      new Set(['https://cdn.example/a.mkv']),
    )
  },
  TEST_MS,
)

type Ends = { ends: Record<string, string>; said: string[] }

test.concurrent(
  'the timers run once the reserve read a file whose language nobody can tell',
  async () => {
    const { ends } = await played<Ends>('unread', SEARCH_ENDS_MS)
    expect(ends).toEqual({
      'unread, step true': 'no_source',
      'unread, step false': 'no_source',
    })
  },
  TEST_MS,
)

test.concurrent(
  'a file that is refused each time is passed over, and the log says of which kind',
  async () => {
    const { ends, said } = await played<Ends>('disagrees', SEARCH_ENDS_MS)
    expect(ends).toEqual({
      'refused, step true': 'no_source',
      'refused, step false': 'no_source',
    })
    expect(said).toEqual(['Finder resolver list goes round other language'])
  },
  TEST_MS,
)

test.concurrent(
  'a picked file that no account has ends its play, and asks the account no more',
  async () => {
    const ends = await played<
      Record<string, { isOver: boolean; asked: number }>
    >('picked', SEARCH_ENDS_MS)
    expect(Object.keys(ends)).toEqual(['says in 0', 'says in 250'])
    for (const { isOver, asked } of Object.values(ends)) {
      expect(isOver).toBe(true)
      // Once for each list: nothing else came.
      expect(asked).toBeLessThanOrEqual(4)
    }
  },
  TEST_MS,
)

test.concurrent(
  'the other numbering of the links of an episode is asked for once',
  async () => {
    const ends = await played<Record<string, { file?: string; asked: number }>>(
      'links',
      SEARCH_ENDS_MS,
    )
    expect(Object.keys(ends)).toHaveLength(6)
    for (const { file, asked } of Object.values(ends)) {
      expect(file).toBe('https://93.184.215.14/low.mkv')
      expect(asked).toBe(1)
    }
  },
  TEST_MS,
)
