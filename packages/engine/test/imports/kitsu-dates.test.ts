// Dates on Kitsu across sends and undo (#4200).
import { afterEach, expect, test, vi } from 'vite-plus/test'
import { setShowState } from '../../src/index.ts'
import { NARUTO } from '../anime-shows.ts'
import { KITSU_NARUTO, syncScene } from './kitsu-scene.ts'
import { person } from './two-services.ts'

const OLD = '2015-03-04T12:00:00.000Z'
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test('undo gives an entry back every date it had', async () => {
  for (const dates of [
    { startedAt: OLD, finishedAt: OLD, progressedAt: OLD },
    { startedAt: null, finishedAt: null, progressedAt: OLD },
  ]) {
    const { site, sync, mark, undo } = await syncScene()
    site.put(KITSU_NARUTO, { progress: 2, status: 'on_hold', ...dates })
    await sync()
    await mark([3], '2026-10-02')
    await sync(2)
    await mark([4], '2026-10-04')
    await sync(2)
    expect(site.of(KITSU_NARUTO)!.progress).toBe(4)
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    expect(site.of(KITSU_NARUTO)).toMatchObject({
      progress: 2,
      status: 'on_hold',
      ...dates,
    })
  }
})

test('undo gives back the dates when the episode is already as it was', async () => {
  const { site, sync, mark, unmark, undo } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 2, progressedAt: OLD })
  await sync()
  await unmark([2])
  await sync(2)
  await mark([2], '2026-11-19')
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.progressedAt).toContain('2026-11-19')
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 2,
    progressedAt: OLD,
    startedAt: null,
    finishedAt: null,
  })
})

test('undo takes the last one out of an entry that had an end already', async () => {
  const { site, sync, mark, undo } = await syncScene()
  const was = { progress: 3, startedAt: null, finishedAt: OLD }
  site.put(KITSU_NARUTO, was)
  await sync()
  await mark([4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.progress).toBe(4)
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(KITSU_NARUTO)).toMatchObject({ ...was, status: 'current' })
})

test('undo takes out the last one of an entry that was paused after it', async () => {
  const { site, sync, mark, undo, run } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 3 })
  await sync()
  await mark([4])
  await sync(2)
  await run(setShowState({ person, show: NARUTO, state: 'paused' }))
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.status).toBe('on_hold')
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 3,
    status: 'current',
  })
})

test('and of one she had dropped, which the Finder finished and then paused', async () => {
  const { site, sync, mark, undo, run } = await syncScene()
  const hers = { progress: 3, status: 'dropped' } as const
  site.put(KITSU_NARUTO, hers)
  await sync(2)
  await run(setShowState({ person, show: NARUTO, state: null }))
  await mark([4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.status).toBe('completed')
  await run(setShowState({ person, show: NARUTO, state: 'paused' }))
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.status).toBe('on_hold')
  expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
  expect(site.of(KITSU_NARUTO)).toMatchObject(hers)
})

test('undo gives an episode back to one she dropped, and it stays so', async () => {
  const { site, sync, unmark, undo } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 2, status: 'dropped' })
  await sync()
  await unmark([2])
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.progress).toBe(1)
  await undo()
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 2,
    status: 'dropped',
  })
})

test.each(['dropped', 'on_hold'] as const)(
  'nor is one finished that she had as %s with all of its episodes',
  async (status) => {
    const { site, sync, unmark, undo } = await syncScene()
    site.put(KITSU_NARUTO, { progress: 4, status })
    await sync(2)
    await unmark([4])
    await sync(2)
    expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 3, status })
    expect(await undo()).toMatchObject({ status: 'undone', left: 0 })
    expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 4, status })
  },
)

test('but the dates she gave it since', async () => {
  const { site, sync, mark, undo } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 2, progressedAt: OLD })
  await sync()
  await mark([3, 4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)!.status).toBe('completed')
  site.put(KITSU_NARUTO, { startedAt: '2014-01-02T12:00:00.000Z' })
  await undo()
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 2,
    progressedAt: OLD,
    finishedAt: null,
    startedAt: '2014-01-02T12:00:00.000Z',
  })
})

test.each([
  ['a day', '2026-10-02'],
  ['no day', undefined],
])(
  'the end the Finder wrote with %s leaves with its episode, and dates no other one',
  async (_, day) => {
    const { site, sync, mark, unmark } = await syncScene()
    site.put(KITSU_NARUTO, { progress: 3, progressedAt: OLD })
    await sync()
    await mark([4], day)
    await sync(2)
    expect(site.of(KITSU_NARUTO)).toMatchObject({
      status: 'completed',
      finishedAt: expect.any(String),
    })
    await unmark([4])
    await sync(2)
    expect(site.of(KITSU_NARUTO)).toMatchObject({
      progress: 3,
      status: 'current',
      finishedAt: null,
      progressedAt: null,
    })
    await mark([4], '2026-11-19')
    await sync(2)
    expect(site.of(KITSU_NARUTO)!.finishedAt).toContain('2026-11-19')
  },
)

test('one she paused with all of its episodes gets no end from the Finder', async () => {
  const { site, sync, mark, unmark, run } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 3 })
  await sync()
  await run(setShowState({ person, show: NARUTO, state: 'paused' }))
  await sync(2)
  await mark([4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)).toMatchObject({
    progress: 4,
    status: 'on_hold',
    finishedAt: null,
  })
  await unmark([4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 3, finishedAt: null })
})

test('and the end she wrote stays', async () => {
  const { site, sync, mark, unmark } = await syncScene()
  site.put(KITSU_NARUTO, { progress: 3, finishedAt: OLD })
  await sync()
  await mark([4])
  await sync(2)
  await unmark([4])
  await sync(2)
  expect(site.of(KITSU_NARUTO)).toMatchObject({ progress: 3, finishedAt: OLD })
})
