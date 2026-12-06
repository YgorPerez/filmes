// `content_notes` (#638): the Notas de conteúdo of one film, from Does the
// Dog Die's recorded answers.
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { describe, test } from 'vite-plus/test'
import { ROOT, useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

const RECORDED = {
  FILMES_DDD_CHAVE: 'chave-de-teste',
  FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
}

describe('content_notes', () => {
  test('gives each theme with its state and votes, and the attribution', async () => {
    const c = await connect(useFixture(), 'bruno', RECORDED, { admin: false })

    const notes = await c.ok('content_notes', { film: 'tt9000104' })

    assert.equal(notes.source.attribution, 'Powered by DoesTheDogDie.com')
    assert.deepEqual(notes.notes[0], {
      topic: 'a dog dies',
      label: 'um cachorro morre',
      state: 'yes',
      yes: 12,
      no: 2,
    })
  })

  test('without the key, warns and gives no source', async () => {
    const c = await connect(useFixture(), 'bruno')

    const notes = await c.ok('content_notes', { film: 'tt9000104' })

    assert.equal(notes.source, null)
    assert.equal(notes.warnings.length, 1)
  })
})
