// Sagas (#1489): the film series and franchises with 2 or more films in the
// Catálogo, listed by votes or searched by label, one saga's films in
// release order with what a Pessoa has seen, and the Já vi em lote with the
// saga as the Fonte.
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, test } from 'vite-plus/test'
import { personView, recordSeenBatch, sagaFilms, sagas } from '../src/index.ts'
import { useFixture } from './fixture.ts'

const labels = (list: { sagas: ReadonlyArray<{ label: string }> }) =>
  list.sagas.map((s) => s.label)

describe('sagas', () => {
  test('without a query, the sagas of 2 or more films by the sum of their votes', async () => {
    const fixture = useFixture()
    const list = await fixture.ok(sagas())
    // Fronteira 40.000 + 8.000; Cais 4 × 1.000; Briga 3 × 900; Lados and
    // Estelar tie on 2.000 and go by label. The BBC-like list (Q9004901) is
    // no saga.
    expect(labels(list)).toEqual([
      'Trilogia da Fronteira',
      'Trilogia do Cais',
      'Universo da Briga',
      'Díptico dos Lados',
      'Universo Estelar',
    ])
    expect(list.sagas[1]).toEqual({
      id: 'Q9016501',
      label: 'Trilogia do Cais',
      kind: 'film_series',
      films: 4,
      covers: ['tt9016501', 'tt9016502', 'tt9016503'],
    })
    expect(list.sagas.find((s) => s.id === 'Q9016502')?.kind).toBe('franchise')
    expect(labels(await fixture.ok(sagas({ limit: 1 })))).toEqual([
      'Trilogia da Fronteira',
    ])
  })

  test('a query finds the label with no accent or case, the start before a word', async () => {
    const fixture = useFixture()
    expect(labels(await fixture.ok(sagas({ query: 'DIPTICO' })))).toEqual([
      'Díptico dos Lados',
    ])
    expect(labels(await fixture.ok(sagas({ query: 'estelar' })))).toEqual([
      'Universo Estelar',
    ])
    expect(labels(await fixture.ok(sagas({ query: 'trilogia' })))).toEqual([
      'Trilogia da Fronteira',
      'Trilogia do Cais',
    ])
    expect(labels(await fixture.ok(sagas({ query: 'nada disso' })))).toEqual([])
    const short = await fixture.run(sagas({ query: 'c' }))
    expect(short.exitCode).toBe(2)
  })
})

describe('the names and the parts of a saga (#1559)', () => {
  test('config/saga_labels.toml names a saga Wikidata has only in English, and the search finds both', async () => {
    const fixture = useFixture()
    expect(labels(await fixture.ok(sagas({ query: 'briga' })))).toEqual([
      'Universo da Briga',
    ])
    expect(labels(await fixture.ok(sagas({ query: 'brawl' })))).toEqual([
      'Universo da Briga',
    ])
    const saga = await fixture.ok(sagaFilms({ saga: 'Q9016505' }))
    expect(saga.label).toBe('Universo da Briga')
  })

  test('a saga that is a part of another ("X: Phase One", all its films in X) is offered once, as the whole', async () => {
    const fixture = useFixture()
    const all = await fixture.ok(sagas({ limit: 100 }))
    expect(all.sagas.map((s) => s.id)).not.toContain('Q9016506')
    // Still a saga by its id, for a link made before.
    const part = await fixture.ok(sagaFilms({ saga: 'Q9016506' }))
    expect(part.films.map((f) => f.id)).toEqual(['tt9053901', 'tt9053902'])
  })

  test('a saga whose films are all in a bigger one, or the same films as another, is offered once (#1595)', async () => {
    const fixture = useFixture()
    // Two franchises over the Briga films, in this test's copy only: in the
    // fixture CSVs they would change the hashes the recorded evaluate
    // reports echo.
    const db = new DatabaseSync(fixture.database)
    db.exec(`
      INSERT INTO entidades VALUES ('Q9016507', 'Duologia do Tiro'), ('Q9016508', 'Briga Total');
      INSERT INTO series_de_filmes VALUES ('Q9016507', 'Q196600', 'Q196600'), ('Q9016508', 'Q196600', 'Q196600');
      INSERT INTO arestas VALUES
        ('teste-1595-1', 'tt9053902', 'serie', 'Q9016507', 'Wikidata', '2026-11-20'),
        ('teste-1595-2', 'tt9053903', 'serie', 'Q9016507', 'Wikidata', '2026-11-20'),
        ('teste-1595-3', 'tt9053901', 'serie', 'Q9016508', 'Wikidata', '2026-11-20'),
        ('teste-1595-4', 'tt9053902', 'serie', 'Q9016508', 'Wikidata', '2026-11-20'),
        ('teste-1595-5', 'tt9053903', 'serie', 'Q9016508', 'Wikidata', '2026-11-20');
    `)
    db.close()
    const all = await fixture.ok(sagas({ limit: 100 }))
    const ids = all.sagas.map((s) => s.id)
    // Duologia do Tiro: 2 of the Universo da Briga's 3 films, another name.
    expect(ids).not.toContain('Q9016507')
    // Briga Total: the same 3 films; the smaller QID stays.
    expect(ids).not.toContain('Q9016508')
    expect(ids).toContain('Q9016505')
    expect(labels(await fixture.ok(sagas({ query: 'tiro' })))).toEqual([])
    const hidden = await fixture.ok(sagaFilms({ saga: 'Q9016508' }))
    expect(hidden.films).toHaveLength(3)
  })

  test('the Já vistos of a renamed saga take its Portuguese name as the Fonte', async () => {
    const fixture = useFixture()
    await fixture.ok(
      recordSeenBatch({
        person: 'teo',
        films: [{ film: 'tt9053901' }],
        saga: 'Q9016505',
      }),
    )
    const view = await fixture.ok(personView('teo'))
    expect(view.seen.find((s) => s.film === 'tt9053901')?.source).toBe(
      'saga Universo da Briga',
    )
  })
})

describe('sagaFilms', () => {
  test('the films in release order, with what the Pessoa has seen', async () => {
    const fixture = useFixture()
    const saga = await fixture.ok(
      sagaFilms({ saga: 'Q9016501', person: 'rosa' }),
    )
    expect(saga.label).toBe('Trilogia do Cais')
    // Cais: Origens has no release date and goes by its year.
    expect(saga.films).toEqual([
      { id: 'tt9016501', title: 'Cais', year: 2010, seen: false },
      { id: 'tt9016502', title: 'Cais 2', year: 2012, seen: true },
      { id: 'tt9016503', title: 'Cais 3', year: 2014, seen: false },
      { id: 'tt9016504', title: 'Cais: Origens', year: 2016, seen: false },
    ])
  })

  test('a franchise too; without a Pessoa nothing is seen', async () => {
    const fixture = useFixture()
    const saga = await fixture.ok(sagaFilms({ saga: 'Q9016502' }))
    expect(saga.kind).toBe('franchise')
    expect(saga.films.map((f) => [f.title, f.seen])).toEqual([
      ['Estelar', false],
      ['Estelar: Retorno', false],
    ])
  })

  test('a QID that is no saga is unknown_target', async () => {
    const fixture = useFixture()
    const outcome = await fixture.run(sagaFilms({ saga: 'Q9004901' }))
    if (outcome.exitCode === 0) throw new Error('expected an error')
    expect(outcome.output.error.code).toBe('unknown_target')
  })
})

describe('recordSeenBatch from a saga', () => {
  test('the Já vistos take the saga as the Fonte, and the saga shows them seen', async () => {
    const fixture = useFixture()
    const result = await fixture.ok(
      recordSeenBatch({
        person: 'teo',
        films: [{ film: 'tt9016501', rating: 8 }, { film: 'tt9016503' }],
        saga: 'Q9016501',
      }),
    )
    expect(result).toEqual({ person: 'teo', added: 2 })
    const view = await fixture.ok(personView('teo'))
    expect(
      view.seen
        .filter((s) => s.film.startsWith('tt90165'))
        .map((s) => [s.film, s.source]),
    ).toEqual([
      ['tt9016501', 'saga Trilogia do Cais'],
      ['tt9016503', 'saga Trilogia do Cais'],
    ])
    const saga = await fixture.ok(
      sagaFilms({ saga: 'Q9016501', person: 'teo' }),
    )
    expect(saga.films.map((f) => f.seen)).toEqual([true, false, true, false])
  })
})
