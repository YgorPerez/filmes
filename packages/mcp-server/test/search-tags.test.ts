// `search_tags` and the `tags`/`onlyTags` of `recommend` (#587): a tag or
// subgenre outside the Climas, by its English name or its pt-BR label.
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, test } from 'vite-plus/test'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

describe('search_tags', () => {
  test('finds a tag by its pt-BR label, which recommend then takes', async () => {
    const fixture = useFixture()
    writeFileSync(
      join(fixture.config, 'tag_labels.toml'),
      '["enemies to lovers"]\nlabel = "de inimigos a amantes"\n',
    )
    const c = await connect(fixture, 'bruno')

    const found = await c.ok('search_tags', { query: 'Inimigos' })
    assert.deepEqual(found.tags, [
      {
        name: 'enemies to lovers',
        label: 'de inimigos a amantes',
        sources: ['movielens'],
      },
    ])

    const output = await c.ok('recommend', {
      attendees: ['dono'],
      count: 10,
      tags: ['enemies to lovers'],
      onlyTags: ['enemies to lovers'],
    })
    assert.deepEqual(
      output.films.map((f: { title: string }) => f.title),
      ['Dia de Feira'],
    )
    assert.ok(
      output.films[0].filmLines.some(
        (l: { text: string }) => l.text === 'tag: de inimigos a amantes',
      ),
    )
  })
})
