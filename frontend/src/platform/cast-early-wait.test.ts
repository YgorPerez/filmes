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

/** A receiver that asks while the early search goes on: when it hears, and whether of an answer. */
function waits() {
  const early = Promise.withResolvers<Awaited<Found['answer']>>()
  const stopped = vi.fn<() => void>()
  startEarly('code', { session: 'login', play: 'a', ms: 60_000 }, (signal) => {
    signal.addEventListener('abort', stopped)
    return Promise.resolve({ asked: ASKED, answer: early.promise })
  })
  const take = vi.fn<() => Promise<Response>>(() =>
    Promise.resolve(new Response('early')),
  )
  const asking = new Request('https://finder.example/api/tv/resolver')
  const began = Date.now()
  const heard = takeEarly('code', ASKED, asking).then(async (answer) => ({
    after: Date.now() - began,
    answer: (await answer?.text()) ?? null,
  }))
  return {
    take,
    heard,
    stopped,
    finds: () => early.resolve({ take }),
    fails: () => early.resolve(null),
  }
}

test('a search that ends within a second is given', async () => {
  const it = waits()
  await vi.advanceTimersByTimeAsync(999)
  it.finds()
  expect(await it.heard).toEqual({ after: 999, answer: 'early' })
})

test('one that hangs holds the receiver for a second, stops, and does not count', async () => {
  const it = waits()
  await vi.advanceTimersByTimeAsync(20_000)
  // What it would say when the time of the resolver is over.
  it.finds()
  expect(await it.heard).toEqual({ after: 1000, answer: null })
  expect(it.stopped).toHaveBeenCalled()
  expect(it.take).not.toHaveBeenCalled()
})

test('one that fails holds the receiver no longer', async () => {
  const it = waits()
  await vi.advanceTimersByTimeAsync(300)
  it.fails()
  expect(await it.heard).toEqual({ after: 300, answer: null })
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
