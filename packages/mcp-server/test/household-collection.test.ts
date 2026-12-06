// The Coleção da Casa (#656) through the `household` tool, and Só o que
// temos in `recommend` taking it.
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { RECORDINGS } from '../../engine/test/sources/support.ts'
import { connect } from './connect.ts'

const TMDB = {
  FILMES_TMDB_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: RECORDINGS,
}

describe('household collection', () => {
  test('adds, lists and removes films of the Coleção', async () => {
    const c = await connect(useFixture(), 'bruno', TMDB)

    const added = await c.ok('household', {
      action: 'collection_add',
      household: 'casa-do-bruno',
      film: 'tt9000105',
      format: 'disc',
    })
    assert.deepEqual(added, {
      household: 'casa-do-bruno',
      films: [
        {
          film: 'tt9000105',
          title: 'Sal e Ferrugem',
          year: 2023,
          format: 'disc',
        },
      ],
    })
    assert.deepEqual(
      await c.ok('household', {
        action: 'collection',
        household: 'casa-do-bruno',
      }),
      added,
    )

    const opened = await c.ok('recommend', {
      household: 'casa-do-bruno',
      count: 5,
      onlyOurs: { services: [8] },
    })
    assert.deepEqual(
      opened.films.map((f: { title: string }) => f.title).sort(),
      ['As Horas Lentas', 'Sal e Ferrugem'],
    )
    assert.equal(opened.constraints.only_ours.household, 'casa-do-bruno')

    const removed = await c.ok('household', {
      action: 'collection_remove',
      household: 'casa-do-bruno',
      film: 'tt9000105',
    })
    assert.deepEqual(removed.films, [])
  })

  test('asks for the film and its format', async () => {
    const c = await connect(useFixture(), 'bruno')

    assert.equal(
      (
        await c.error('household', {
          action: 'collection_add',
          household: 'casa-do-bruno',
          film: 'tt9000105',
        })
      ).error.message,
      'collection_add precisa de film e format',
    )
    assert.equal(
      (
        await c.error('household', {
          action: 'collection_remove',
          household: 'casa-do-bruno',
        })
      ).error.message,
      'collection_remove precisa de film',
    )
  })
})
