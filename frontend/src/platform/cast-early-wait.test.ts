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
  const take = vi.fn<() => Promise<Response>>(() =>
    Promise.resolve(new Response('early')),
  )
  const asking = new Request('https://finder.example/api/tv/resolver')
  const said = takeEarly('code', ASKED, asking, now).then((it) => it.text())
  return {
    now,
    take,
    said,
    stopped,
    finds: () => early.resolve({ take }),
    fails: () => early.resolve(null),
    ownEnds: (status = 200) => own.resolve(new Response('own', { status })),
  }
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
