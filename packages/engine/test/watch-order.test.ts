import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { RECORDED, recordingsCopy } from './sources/support.ts'
import { expect, test } from 'vite-plus/test'
import { filmPage, recordSeenBatch, updateAnimeMap } from '../src/index.ts'
import { useFixture } from './fixture.ts'
import { addWatchOrder, makeAnime } from './make-anime.ts'

test('the anime order on each page keeps the Saga and advances only for its viewer', async () => {
  const fixture = useFixture()
  addWatchOrder(fixture)
  {
    using db = new DatabaseSync(fixture.database)
    db.prepare(
      'UPDATE filmes SET titulo_br = ?, titulo_romaji = ? WHERE id = ?',
    ).run('Cais', 'Minato', 'tt9016501')
  }
  await fixture.ok(
    recordSeenBatch({ person: 'teo', films: [{ film: 'tt9016501' }] }),
  )
  for (const id of ['tt9016501', 'tt9016502', 'tt9016503', 'tt9016504']) {
    const page = await fixture.ok(filmPage({ id, viewer: 'teo' }))
    expect(page.series[0]?.films).toHaveLength(4)
    expect(page.watchOrder).toMatchObject([
      {
        id: 'tt9016501',
        title: 'Cais',
        secondTitle: 'Minato',
        seen: true,
        next: false,
      },
      { id: 'tt9016502', seen: false, next: true },
      { id: 'tt9016503', next: false },
      { id: 'tt9016504', next: false },
    ])
  }
  const visitor = await fixture.ok(filmPage({ id: 'tt9016504' }))
  expect(visitor.watchOrder?.[0]).toMatchObject({ seen: false, next: true })
})

test('mapped Simkl recaps and side stories never take the next main spot', async () => {
  const fixture = useFixture()
  addWatchOrder(fixture)
  appendFileSync(
    join(fixture.config, 'anime_ids.toml'),
    [
      [933500, 'tt9016501'],
      [1043309, 'tt9016502'],
      [1738291, 'tt9016504'],
      [11019, 'tt9016503'],
    ]
      .map(
        ([id, title]) =>
          `\n[[entries]]\nsite = "simkl"\nid = ${id}\ntitle = "${title}"\n`,
      )
      .join(''),
  )
  await fixture.ok(updateAnimeMap, RECORDED)
  await fixture.ok(
    recordSeenBatch({ person: 'teo', films: [{ film: 'tt9016501' }] }),
  )
  const page = filmPage({ id: 'tt9016501', viewer: 'teo' })
  const vars = { ...RECORDED, FILMES_SIMKL_CLIENT_ID: 'fixture' }
  expect((await fixture.ok(page, vars)).watchOrder).toMatchObject([
    { seen: true, simkl: 'https://simkl.com/anime/933500/kimetsu-no-yaiba' },
    { role: 'recap', next: false },
    { role: 'side', next: false },
    { role: 'main', next: true },
  ])
  const recap = await fixture.ok(
    filmPage({ id: 'tt9016502', viewer: 'teo' }),
    vars,
  )
  expect(recap.watchOrder?.[1]).toMatchObject({ role: 'recap', next: false })
  expect(
    (await fixture.ok(page, { ...vars, FILMES_CONNECTIONS_OFF: 'simkl' }))
      .watchOrder?.[1],
  ).toMatchObject({ next: true })
})

test('the Eva recap is optional from the page of the final film', async () => {
  const fixture = useFixture()
  const ids = ['tt0112159', 'tt0169880', 'tt0169858']
  {
    using db = new DatabaseSync(fixture.database)
    for (const id of ids)
      db.prepare('INSERT INTO filmes(id, titulo) VALUES (?, ?)').run(id, id)
  }
  makeAnime(fixture, ...ids)
  const page = await fixture.ok(filmPage({ id: 'tt0169858' }))
  expect(page.watchOrder).toMatchObject([
    { id: 'tt0112159', next: true },
    { id: 'tt0169880', role: 'recap' },
    { id: 'tt0169858', role: 'main' },
  ])
})

test('separate timelines stay separate when read from their films and OVAs', async () => {
  const fixture = useFixture()
  const stories = [
    ['tt0923811', 'tt0860906', 'tt0860907', 'tt2458948'],
    ['tt0113568', 'tt0347246'],
    ['tt0090248', 'tt0216651'],
    ['tt0213338', 'tt0275277'],
    ['tt0251439', 'tt1703049'],
    ['tt1910272', 'tt2967286', 'tt5514358'],
    ['tt0421357', 'tt0485323'],
    ['tt1355642', 'tt1776196'],
    ['tt1773185', 'tt2457282', 'tt9547400'],
  ]
  {
    using db = new DatabaseSync(fixture.database)
    const insert = db.prepare('INSERT INTO filmes(id, titulo) VALUES (?, ?)')
    for (const id of stories.flat()) insert.run(id, id)
  }
  makeAnime(fixture, ...stories.flat())
  for (const ids of stories) {
    const page = await fixture.ok(filmPage({ id: ids[1]! }))
    expect(page.watchOrder?.map((step) => step.id)).toEqual(ids)
  }
})

test.each([false, true])(
  'every page follows mapped prequels and sequels past its neighbors (cycle: %s)',
  async (cycle) => {
    const fixture = useFixture()
    const dir = recordingsCopy(fixture)
    const vars = {
      ...RECORDED,
      FILMES_GRAVACOES: dir,
      FILMES_SIMKL_CLIENT_ID: 'fixture',
    }
    const ids = ['tt9000103', 'tt9000102', 'tt9000101']
    makeAnime(fixture, ...ids)
    ids.forEach((title, i) => {
      const id = 80001 + i
      appendFileSync(
        join(fixture.config, 'anime_ids.toml'),
        `
[[entries]]
site = "simkl"
id = ${id}
title = "${title}"
`,
      )
      writeFileSync(
        join(dir, 'anime', 'simkl-' + id + '.json'),
        JSON.stringify({
          ids: { simkl: id },
          relations: [
            ...(i
              ? [{ relation_type: 'prequel', ids: { simkl: id - 1 } }]
              : []),
            ...(i < 2
              ? [{ relation_type: 'sequel', ids: { simkl: id + 1 } }]
              : []),
            ...(cycle && i === 2
              ? [{ relation_type: 'sequel', ids: { simkl: 80001 } }]
              : []),
          ],
        }),
      )
    })
    await fixture.ok(updateAnimeMap, vars)
    for (const id of ids) {
      const { watchOrder } = await fixture.ok(filmPage({ id }), vars)
      expect(watchOrder?.map((step) => step.id)).toEqual(
        cycle ? [ids[2], ids[0], ids[1]] : ids,
      )
    }
  },
)
