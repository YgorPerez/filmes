import { DatabaseSync } from 'node:sqlite'
import { expect, test } from 'vite-plus/test'
import { personVeto, setShowState, similarTitles } from '../../src/index.ts'
import { useFixture } from '../fixture.ts'

// The Parecidos of a title's page (#2978): the Parecido's own films, in its
// order, by the Parecença (tests/fixture/LEIAME.md, "Algo igual X").

const WRITING_LETTERS = 'tt9006701'
const INK_AND_PAPER = 'tt9006716'
const SUNDAY_TABLE = 'tt9006711'
const DRAFT = 'tt9006712'
const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

const ids = (titles: readonly { readonly id: string }[]) =>
  titles.map(({ id }) => id)

test('the films most like Escrever Cartas, the closest first', async () => {
  const titles = await useFixture().ok(similarTitles({ film: WRITING_LETTERS }))
  // Pé na Estrada shares no genre with it, and Quase Igual is under the
  // least Nota of a Candidato: neither is one.
  expect(titles.map(({ title }) => title)).toEqual([
    'Tinta e Papel',
    'Mesa de Domingo',
    'Rascunho',
  ])
})

test('a title with nothing in common with any has none', async () => {
  // Mesmo Elenco shares its three actors with Ponto de Partida and nothing
  // else: that is no Parecido.
  expect(await useFixture().ok(similarTitles({ film: 'tt9006721' }))).toEqual(
    [],
  )
})

test('a series has the series most like it, and never a film', async () => {
  const fixture = useFixture()
  // No two series of the fixture have anything in common: here Vila Serena
  // and O Vale Calado share their director, with a film.
  const db = new DatabaseSync(fixture.database)
  const directed = db.prepare(
    `INSERT INTO arestas (filme_id, predicado, entidade_id, fonte, data, fato_id)
     VALUES (?, 'diretor', 'Q9006701', 'Wikidata', '2026-11-20', ?)`,
  )
  for (const id of ['tt9050701', 'tt9050702']) directed.run(id, id)
  db.close()
  const titles = await fixture.ok(similarTitles({ film: 'tt9050701' }))
  expect(titles).toMatchObject([{ id: 'tt9050702', kind: 'show' }])
  // One she left is not offered to her here either (#4190).
  const viewer = 'teo'
  await fixture.ok(
    setShowState({ person: viewer, show: 'tt9050702', state: 'left' }),
  )
  const hers = similarTitles({ film: 'tt9050701', viewer })
  expect(await fixture.ok(hers)).toEqual([])
})

test('what she vetoed is not there, and it is for whoever did not', async () => {
  const fixture = useFixture()
  await fixture.ok(
    personVeto({
      person: 'bruno',
      text: 'nunca mais',
      target: SUNDAY_TABLE,
      author: AUTHOR,
    }),
  )
  const seenBy = async (viewer?: string) =>
    ids(await fixture.ok(similarTitles({ film: WRITING_LETTERS, viewer })))
  expect(await seenBy('bruno')).toEqual([INK_AND_PAPER, DRAFT])
  expect(await seenBy()).toEqual([INK_AND_PAPER, SUNDAY_TABLE, DRAFT])
})

test('an id out of the Catálogo is unknown', async () => {
  const out = await useFixture().run(similarTitles({ film: 'tt0000000' }))
  expect(out).toMatchObject({ output: { error: { code: 'unknown_target' } } })
})
