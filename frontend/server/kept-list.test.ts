import { beforeEach, expect, onTestFinished, test, vi } from 'vite-plus/test'
import { entryLeft, entryReady, forgetKeptLists, keptList } from './kept-list'

beforeEach(() => {
  forgetKeptLists()
  vi.useFakeTimers({ toFake: ['Date'], now: 0 })
  onTestFinished(() => {
    vi.useRealTimers()
  })
})

/** An account whose list is `answers` in turn, and how often it was read. */
function account(...answers: ([string, string][] | undefined | Error)[]) {
  const read = vi.fn<() => Promise<Map<string, string> | undefined>>(
    async () => {
      const answer = answers.length > 1 ? answers.shift() : answers[0]
      if (answer instanceof Error) throw answer
      return answer && new Map(answer)
    },
  )
  const list = async () => [
    ...(await keptList('casa', new AbortController().signal, read)),
  ]
  return { read, list }
}
const settled = () => new Promise(setImmediate)

test('the list is read once a minute, and the play that finds it older does not wait', async () => {
  const { read, list } = account([['a', '1']], [['b', '2']])
  expect(await list()).toEqual([['a', '1']])
  vi.setSystemTime(59_000)
  expect(await list()).toEqual([['a', '1']])
  expect(read).toHaveBeenCalledTimes(1)
  vi.setSystemTime(61_000)
  expect(await Promise.all([list(), list()])).toEqual([
    [['a', '1']],
    [['a', '1']],
  ])
  await settled()
  expect(read).toHaveBeenCalledTimes(2)
  expect(await list()).toEqual([['b', '2']])
})

test('half an hour later it is waited for', async () => {
  const { list } = account([['a', '1']], [['b', '2']])
  await list()
  vi.setSystemTime(30 * 60_000)
  expect(await list()).toEqual([['b', '2']])
})

test('a list that did not come, or a refusal, is not kept', async () => {
  const { list } = account(undefined, new Error('refused'), [['a', '1']])
  expect(await list()).toEqual([])
  await expect(list()).rejects.toThrow('refused')
  expect(await list()).toEqual([['a', '1']])
})

test('a refusal behind a play leaves the list, and the next play asks again', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  onTestFinished(() => warn.mockRestore())
  const { list } = account([['a', '1']], new Error('refused'), [['b', '2']])
  await list()
  vi.setSystemTime(61_000)
  await list()
  await settled()
  expect(await list()).toEqual([['a', '1']])
  await settled()
  expect(await list()).toEqual([['b', '2']])
  expect(warn).toHaveBeenCalledTimes(1)
})

test('what a play opened is in the list at once, and what a check deleted is not', async () => {
  const { list } = account([['a', '1']])
  await list()
  entryReady('casa', 'b', '2')
  expect(await list()).toEqual([
    ['a', '1'],
    ['b', '2'],
  ])
  entryLeft('casa', '1')
  expect(await list()).toEqual([['b', '2']])
})

test('a list asked for before a change is not kept', async () => {
  const { promise, resolve } = Promise.withResolvers<Map<string, string>>()
  const signal = new AbortController().signal
  const first = keptList('casa', signal, () => promise)
  entryReady('casa', 'b', '2')
  resolve(new Map([['a', '1']]))
  await first
  const { list } = account([['b', '2']])
  expect(await list()).toEqual([['b', '2']])
})
