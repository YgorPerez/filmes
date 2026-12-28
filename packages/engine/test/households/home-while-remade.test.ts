import { copyFileSync, renameSync } from 'node:fs'
import { expect, test } from 'vite-plus/test'
import {
  childBirthYearSet,
  personVeto,
  setShowState,
  shelfPage,
  watchlistAdd,
  watchlistRemove,
} from '../../src/index.ts'
import { useFixture } from '../fixture.ts'
import {
  act,
  BUILT,
  homeEngine,
  idsOf,
  ranked,
  readyHome,
  see,
  startedHome,
  workerHome,
} from './home-engine.ts'

// The home while a new one is made (#5151): the last one of the day answers at once, without what no longer belongs in
// it. A home takes the VPS 4 to 20 s, and any change of her taste makes the ready one old.

test('what she just saw leaves the old rows, which answer while the new are made', async () => {
  const f = useFixture()
  const { home, rows } = await readyHome(f)
  const film = idsOf(rows, 'para-voce')[0]!
  await see(home, film)
  const old = await home.load('bruno')
  expect(idsOf(ranked(old))).not.toContain(film)
  // The rest of the row, in its order.
  const next = idsOf(rows, 'para-voce').slice(1)
  expect(idsOf(old, 'para-voce').slice(0, next.length)).toEqual(next)
  // Opened again while it is made, it is not made twice.
  expect(await home.load('bruno')).toEqual(old)
  await expect.poll(home.made).toBe(2)
  const page = await act(
    home,
    shelfPage({ person: 'bruno', shelf: 'para-voce' }),
  )
  expect(page.films.map(({ id }) => id)).toEqual(idsOf(old, 'para-voce'))

  home.release()
  const fresh = await homeEngine(f.vars).load('bruno')
  await expect
    .poll(async () => idsOf(await home.load('bruno'), 'series'), {
      timeout: 10_000,
    })
    .toEqual(idsOf(fresh, 'series'))
  expect(idsOf(ranked(await home.load('bruno')))).not.toContain(film)
  expect(home.made()).toBe(2)
})

test('a vetoed film, a show she left and one off her list leave the old rows', async () => {
  const f = useFixture()
  // More than Para você takes to its first page.
  const more = await f.ok(
    shelfPage({ person: 'bruno', shelf: 'para-voce', cursor: 12, size: 24 }),
  )
  for (const { id } of more.films)
    await f.ok(
      watchlistAdd({ person: 'bruno', film: id, addedBy: 'bruno' }),
      {},
      { owner: 'bruno' },
    )
  const { home, rows } = await readyHome(f)
  const [listed = '', ...others] = idsOf(rows, 'da-sua-lista')
  expect(others).not.toEqual([])
  const vetoed = idsOf(rows, 'para-voce')[0]!
  const left = idsOf(rows, 'series')[0]!
  await act(
    home,
    personVeto({ person: 'bruno', text: 'esse não', target: vetoed }),
  )
  await act(home, setShowState({ person: 'bruno', show: left, state: 'left' }))
  await act(home, watchlistRemove({ person: 'bruno', film: listed }))
  const old = await home.load('bruno')
  expect(idsOf(ranked(old))).not.toContain(vetoed)
  expect(idsOf(ranked(old))).not.toContain(left)
  expect(idsOf(old, 'da-sua-lista')).toEqual(others)
  expect(idsOf(old, 'series')).toHaveLength(2)
})

test("another person's home and another limit wait for their own", async () => {
  const f = useFixture()
  const { home } = await readyHome(f)
  const waits = async (person: string) => {
    let answered = false
    const load = home.load(person).then((rows) => {
      answered = true
      return rows
    })
    const before = home.asked.length
    await expect
      .poll(() => home.asked.slice(before - 1).map((of) => of.person))
      .toContain(person)
    expect(answered).toBe(false)
    home.release()
    const rows = await load
    home.hold()
    return rows
  }
  const adult = await waits('teo')
  await act(home, childBirthYearSet({ person: 'teo', birthYear: 2016 }))
  const grown = idsOf(ranked(adult))
  const child = ranked(await waits('teo'))
  expect(idsOf(child).length).toBeLessThan(grown.length)
  expect(child).toEqual(ranked(await homeEngine(f.vars).load('teo')))
})

test('a change of the Catálogo makes a new home behind the last', async () => {
  const f = useFixture()
  const { home, rows } = await readyHome(f)
  copyFileSync(f.database, `${f.database}.new`)
  renameSync(`${f.database}.new`, f.database)
  expect(await home.load('bruno')).toEqual(rows)
  await expect.poll(home.made).toBe(2)
})

// Only this store tells one change from another.
test.skipIf(process.env['FILMES_ENGINE_TEST_STORE'] !== 'sqlite')(
  'after a restart on a new Catálogo, the last home of the day answers, and no other day',
  async () => {
    const f = useFixture()
    const first = await startedHome(f)
    const rows = await first.load('bruno')
    const film = idsOf(rows, 'para-voce')[0]!
    await see(first, film)
    await first.engine.dispose()
    // The file a publish puts in its place.
    copyFileSync(f.database, `${f.database}.new`)
    renameSync(`${f.database}.new`, f.database)

    const failed = () => Promise.reject(new Error('held'))
    const vars = { ...f.vars, ...BUILT }
    const after = workerHome(vars, failed)
    const old = await after.load('bruno')
    expect(idsOf(ranked(old))).not.toContain(film)
    expect(idsOf(old, 'series')).toEqual(idsOf(rows, 'series'))
    const tomorrow = workerHome({ ...vars, FILMES_HOJE: '2026-11-21' }, failed)
    await expect(tomorrow.load('bruno')).rejects.toThrow('internal')
  },
)
