// The other files Letterboxd imports (#1301): her current Watchlist,
// without what she saw, for its watchlist importer, and each of her Listas
// in its list format (letterboxd.com/about/importing-data).

import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import { exportFilmList, exportRatings, listCreate } from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

test('the watchlist CSV has her Watchlist without the films she saw', async () => {
  const fixture = useFixture()
  const db = new DatabaseSync(fixture.database)
  try {
    const listed = db.prepare(
      "INSERT INTO watchlist (fato_id, pessoa, filme_id, data, fonte) VALUES (?, 'teo', ?, ?, 'Letterboxd do Teo')",
    )
    listed.run('w:farol', 'tt9000101', '2026-11-01')
    listed.run('w:mare', 'tt9000102', '2026-11-03')
    listed.run('w:fora', 'tt1112223', '2026-10-01')
    // Seen since: it leaves the file.
    db.prepare(
      "INSERT INTO ja_visto (fato_id, pessoa, filme_id, tipo, data, fonte) VALUES ('j:farol', 'teo', 'tt9000101', 'declarado', '2026-11-10', 'conversa')",
    ).run()
  } finally {
    db.close()
  }
  const file = await fixture.ok(exportRatings('teo', 'letterboxd-watchlist'))
  expect(file).toMatchObject({ films: 2, outsideCatalog: 1, ratings: 0 })
  expect(file.content.split('\r\n')).toEqual([
    'imdbID,Title,Year',
    'tt9000102,Maré Baixa,2015',
    'tt1112223,,',
    '',
  ])
})

test('a numbered Lista goes with its position and each film’s note', async () => {
  const fixture = useFixture()
  const as = { owner: 'bruno' }
  const list = await fixture.ok(
    listCreate({
      title: 'Faróis, marés',
      ranked: true,
      visibility: 'private',
      items: [
        { film: 'tt9000102', note: 'a "melhor", de longe' },
        { film: 'tt9000101' },
      ],
    }),
    {},
    as,
  )
  const file = await fixture.ok(
    exportFilmList({ id: list.id, viewer: 'bruno' }),
    {},
    as,
  )
  expect(file).toMatchObject({ title: 'Faróis, marés', films: 2 })
  expect(file.content.split('\r\n')).toEqual([
    'Position,imdbID,Title,Year,Review',
    '1,tt9000102,Maré Baixa,2015,"a \\"melhor\\", de longe"',
    '2,tt9000101,O Farol de Areia,2012,',
    '',
  ])
  // Private: no one else gets it.
  const other = await fixture.run(exportFilmList({ id: list.id, viewer: null }))
  expect(other.output).toMatchObject({ error: { code: 'not_found' } })
})

test('a Lista without numbers has no Position', async () => {
  const fixture = useFixture()
  const as = { owner: 'bruno' }
  const list = await fixture.ok(
    listCreate({ title: 'Ponte', items: [{ film: 'tt9000201' }] }),
    {},
    as,
  )
  const file = await fixture.ok(
    exportFilmList({ id: list.id, viewer: 'bruno' }),
    {},
    as,
  )
  expect(file.content.split('\r\n')).toEqual([
    'imdbID,Title,Year,Review',
    'tt9000201,Ponte Aérea,2016,',
    '',
  ])
})
