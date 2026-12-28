import { appendFileSync } from 'node:fs'
import { afterEach, beforeEach, expect, test, vi } from 'vite-plus/test'
import { syncServices } from '../../src/index.ts'
import { TITAN, useAnime } from '../anime-shows.ts'
import { malScene, row, titan } from './mal-scene.ts'

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-20T10:00:00Z'))
})
afterEach(() => void vi.useRealTimers())

const MANY = 3000

test('a list of thousands goes in parts, and says what is left', async () => {
  const s = await malScene(useAnime())
  await s.file(
    row(16498, 'watching', 3),
    ...Array.from({ length: MANY }, (_, n) =>
      row(900_000 + n, 'completed', 12, (n % 10) + 1),
    ),
  )
  expect(s.record()!.entries).toHaveLength(MANY + 1)
  await s.mark(TITAN, [...[1, 2, 13, 14].map((n) => titan(3, n)), titan(2, 1)])
  await s.sync()
  expect(await s.answer(true)).toMatchObject({ answered: 3 })
  await s.mark(TITAN, [titan(1, 4)])
  // Each request takes a minute of the sync's: it stops by itself.
  s.site.onRequest = () => void vi.setSystemTime(Date.now() + 60_000)
  const started = performance.now()
  expect(await s.sync()).toEqual({ busy: false })
  expect(performance.now() - started).toBeLessThan(10_000)
  expect(s.sent()).toHaveLength(4)
  expect(s.record()!.entries).toHaveLength(MANY + 4)
}, 30_000)

test('what does not fit in one sync goes in the next ones, each entry once', async () => {
  const scene = useAnime()
  const s = await malScene(scene)
  // Our own matches: 50 films, each one an entry.
  const ids = Array.from(
    { length: 50 },
    (_, n) => `tt77${String(n).padStart(5, '0')}`,
  )
  for (const id of ids) scene.add(id)
  appendFileSync(
    `${scene.config}/anime_ids.toml`,
    ids
      .map(
        (id, n) =>
          `\n[[entries]]\nsite = "mal"\nid = ${800_000 + n}\ntitle = "${id}"\n`,
      )
      .join(''),
  )
  await s.update()
  await s.file(row(16498, 'watching', 3))
  for (const id of ids) await s.see(id)
  await s.sync()
  // One yes is for all of them.
  expect(await s.answer(true)).toMatchObject({ answered: 50 })
  s.site.onRequest = () => void vi.setSystemTime(Date.now() + 10_000)
  expect(await s.sync()).toEqual({ busy: true })
  expect(s.site.sent).toHaveLength(20)
  expect((await s.summary()).sends!.left).toBe(30)
  // The app goes on by itself, as after a change of hers.
  const goOn = () => s.run(syncServices({ person: 'teo', changed: true }))
  expect(await goOn()).toEqual({ busy: true })
  expect(await goOn()).toEqual({ busy: false })
  expect(new Set(s.sent().map((one) => one.split(' ')[0])).size).toBe(50)
}, 30_000)
