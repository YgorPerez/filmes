// How many early searches wait, and how long a receiver waits for one (`cast-early.ts`, #4334). What each search finds
// is made up here; `cast-early.test.ts` goes through the real ones.
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import {
  dropEarly,
  dropEarlyOf,
  earlyPlay,
  type Found,
  startEarly,
  takeEarly,
} from './cast-early'

const ASKED = { film: 'tt9000102' }

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  dropEarly('code', 'login')
  vi.useRealTimers()
})

/** A receiver that asks while the early search goes on, and what ends each search. */
function waits() {
  const early = Promise.withResolvers<Awaited<Found['answer']>>()
  const own = Promise.withResolvers<Response>()
  const stopped: string[] = []
  const heeds = (name: string, signal: AbortSignal) =>
    signal.addEventListener('abort', () => void stopped.push(name))
  startEarly('code', { session: 'login', play: 'a', ms: 60_000 }, (signal) => {
    heeds('early', signal)
    return Promise.resolve({ asked: ASKED, answer: early.promise })
  })
  const now = vi.fn<(signal: AbortSignal) => Promise<Response>>((signal) => {
    heeds('own', signal)
    return own.promise
  })
  const take = vi.fn<() => Promise<Response | null>>(() =>
    Promise.resolve(new Response('early')),
  )
  const leaves = new AbortController()
  const asking = new Request('https://finder.example/api/tv/resolver', {
    signal: leaves.signal,
  })
  const said = takeEarly('code', ASKED, asking, now).then((it) => it.text())
  return {
    now,
    take,
    said,
    stopped,
    finds: () => early.resolve({ take }),
    fails: () => early.resolve(null),
    ownEnds: (status = 200) => own.resolve(new Response('own', { status })),
    ownThrows: () => own.reject(new Error('own')),
    leaves: () => leaves.abort(),
  }
}
/** One whose own search has begun, and goes on beside the early one. */
async function both() {
  const it = waits()
  await vi.advanceTimersByTimeAsync(1000)
  expect(it.now).toHaveBeenCalledOnce()
  const over = vi.fn<() => void>()
  it.said.then(over, over)
  return { ...it, over }
}

test('a search that ends within a second is the only one', async () => {
  const it = waits()
  await vi.advanceTimersByTimeAsync(999)
  it.finds()
  expect(await it.said).toBe('early')
  await vi.advanceTimersByTimeAsync(5000)
  expect(it.now).not.toHaveBeenCalled()
})

test('beside one that hangs the search of the receiver begins after a second, and answers', async () => {
  const it = waits()
  await vi.advanceTimersByTimeAsync(999)
  expect(it.now).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(it.now).toHaveBeenCalledOnce()
  it.ownEnds()
  expect(await it.said).toBe('own')
  expect(it.stopped).toEqual(['early'])
  // It was not played, and does not count.
  expect(it.take).not.toHaveBeenCalled()
})

test('a slow one that ends first still answers, and the other stops', async () => {
  const it = waits()
  await vi.advanceTimersByTimeAsync(3000)
  it.finds()
  expect(await it.said).toBe('early')
  expect(it.stopped).toContain('own')
  expect(it.take).toHaveBeenCalledOnce()
})

test('one that fails has the search of the receiver begin at once, and never twice', async () => {
  const it = waits()
  await vi.advanceTimersByTimeAsync(300)
  it.fails()
  await vi.advanceTimersByTimeAsync(0)
  expect(it.now).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(5000)
  it.ownEnds(502)
  expect(await it.said).toBe('own')
  expect(it.now).toHaveBeenCalledOnce()
})

test.each(['ownEnds', 'ownThrows'] as const)(
  'a search of the receiver that fails first (%s) waits for the early one, which answers',
  async (fails) => {
    const it = await both()
    if (fails === 'ownEnds') it.ownEnds(502)
    else it.ownThrows()
    await vi.advanceTimersByTimeAsync(3000)
    expect(it.over).not.toHaveBeenCalled()
    expect(it.stopped).toEqual([])
    it.finds()
    expect(await it.said).toBe('early')
    expect(it.now).toHaveBeenCalledOnce()
  },
)

test('a receiver whose own search waits for the download of her file hears that, whatever the early one finds', async () => {
  const it = await both()
  it.ownEnds(409)
  await vi.advanceTimersByTimeAsync(0)
  expect(it.over).toHaveBeenCalledOnce()
  it.finds()
  expect(await it.said).toBe('own')
  expect(it.take).not.toHaveBeenCalled()
  expect(it.stopped).toContain('early')
})

test('with no file from either, the failure of the receiver is what it hears', async () => {
  const failed = await both()
  failed.ownEnds(502)
  await vi.advanceTimersByTimeAsync(3000)
  failed.fails()
  expect(await failed.said).toBe('own')
  expect(failed.now).toHaveBeenCalledOnce()

  // Found, but she may not have it any more.
  const refused = await both()
  refused.take.mockResolvedValue(null)
  refused.ownEnds(502)
  await vi.advanceTimersByTimeAsync(3000)
  refused.finds()
  expect(await refused.said).toBe('own')
  expect(refused.now).toHaveBeenCalledOnce()

  const thrown = await both()
  thrown.ownThrows()
  await vi.advanceTimersByTimeAsync(3000)
  thrown.fails()
  await expect(thrown.said).rejects.toThrow('own')
})

test('a receiver that leaves waits for neither', async () => {
  const it = await both()
  it.ownEnds(502)
  await vi.advanceTimersByTimeAsync(500)
  it.leaves()
  await vi.advanceTimersByTimeAsync(0)
  expect(it.over).toHaveBeenCalledOnce()
  expect(it.stopped).toContain('early')
  expect(it.take).not.toHaveBeenCalled()
  expect(it.now).toHaveBeenCalledOnce()
})

test('only a few wait at once, and the others are resolved as they always were', () => {
  const stopped: string[] = []
  const names = ['a', 'b', 'c', 'd', 'e']
  for (const name of names)
    startEarly(name, { session: name, play: name, ms: 60_000 }, (signal) => {
      signal.addEventListener('abort', () => void stopped.push(name))
      return Promise.resolve(null)
    })
  expect(names.map(earlyPlay)).toEqual(['a', 'b', 'c', 'd', undefined])
  for (const name of names) dropEarlyOf(name)
  expect(stopped).toEqual(['a', 'b', 'c', 'd'])
})
