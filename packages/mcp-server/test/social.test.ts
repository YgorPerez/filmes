// The Diário and the Listas on the MCP (#607, map #459): the Dono logs a
// film and keeps her Listas from the chat, always as the Pessoa of the
// token's Conta (#524).

import assert from 'node:assert/strict'
import { personSeen, signIn } from '@filmes/engine'
import { describe, test } from 'vite-plus/test'
import { useFixture, type Fixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'

/** The MCP of a new Conta, as the HTTP edge serves it. */
const asAccount = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  assert.equal(result.kind, 'account')
  if (result.kind !== 'account') throw new Error('no account')
  return {
    slug: result.login.person,
    mcp: await connect(
      fixture,
      result.login.person,
      {},
      { account: result.account },
    ),
  }
}

describe('the Diário on the MCP', () => {
  test('an entry she adds comes back in her Diário', async () => {
    const fixture = useFixture()
    const { mcp } = await asAccount(fixture, 'ana', 'Ana')

    const added = await mcp.ok('diary_add', {
      film: 'tt9000101',
      watched: '2026-11-18',
      rating: 9,
      writeup: 'O farol no fim.',
      spoiler: true,
      visibility: 'private',
    })

    assert.equal(added.author, 'ana')
    assert.equal(added.title, 'O Farol de Areia')
    assert.match(added.factId, /^diario:/)
    const diary = await mcp.ok('diary_list')
    assert.equal(diary.handle, 'ana')
    assert.equal(diary.total, 1)
    assert.deepEqual(diary.entries, [added])
    assert.deepEqual(
      [added.watched, added.rating, added.spoiler, added.visibility],
      ['2026-11-18', 9, true, 'private'],
    )
  })

  test('"não lembro" is a null date, and a bad Nota never reaches the engine', async () => {
    const fixture = useFixture()
    const { mcp } = await asAccount(fixture, 'ana', 'Ana')

    const added = await mcp.ok('diary_add', {
      film: 'tt9000101',
      watched: null,
    })
    assert.equal(added.watched, null)
    assert.equal(added.visibility, 'public')
    const refused = await mcp.call('diary_add', {
      film: 'tt9000101',
      rating: 11,
    })
    assert.equal(refused.isError, true)
  })

  test('each Conta reads only her own Diário', async () => {
    const fixture = useFixture()
    const ana = await asAccount(fixture, 'ana', 'Ana')
    await ana.mcp.ok('diary_add', { film: 'tt9000101' })
    const beto = await asAccount(fixture, 'beto', 'Beto')

    const diary = await beto.mcp.ok('diary_list')

    assert.equal(diary.handle, 'beto')
    assert.deepEqual(diary.entries, [])
  })
})

describe('the Listas on the MCP', () => {
  test('a Lista she creates takes films, and her Listas show it', async () => {
    const fixture = useFixture()
    const { mcp } = await asAccount(fixture, 'ana', 'Ana')

    const created = await mcp.ok('list_create', {
      title: 'Faróis',
      description: 'Filmes com farol',
      ranked: true,
    })
    assert.deepEqual(
      [created.owner, created.visibility, created.items],
      ['ana', 'public', []],
    )
    await mcp.ok('list_add_film', { list: created.id, film: 'tt9000101' })
    const added = await mcp.ok('list_add_film', {
      list: created.id,
      film: 'tt9000102',
      note: 'o melhor',
      position: 1,
    })

    assert.deepEqual(
      added.items.map((i: { film: string; note: string | null }) => [
        i.film,
        i.note,
      ]),
      [
        ['tt9000102', 'o melhor'],
        ['tt9000101', null],
      ],
    )
    const { lists } = await mcp.ok('lists')
    assert.deepEqual(lists, [added])
  })

  test('a film already on the Lista keeps its place and takes the new note', async () => {
    const fixture = useFixture()
    const { mcp } = await asAccount(fixture, 'ana', 'Ana')
    const created = await mcp.ok('list_create', {
      title: 'Faróis',
      films: ['tt9000101', 'tt9000102'],
    })

    const again = await mcp.ok('list_add_film', {
      list: created.id,
      film: 'tt9000101',
      note: 'revisto',
      position: 2,
    })

    assert.deepEqual(
      again.items.map((i: { film: string; note: string | null }) => [
        i.film,
        i.note,
      ]),
      [
        ['tt9000101', 'revisto'],
        ['tt9000102', null],
      ],
    )
  })

  test('another Conta’s Lista is not found, and a film off the Catálogo is refused', async () => {
    const fixture = useFixture()
    const ana = await asAccount(fixture, 'ana', 'Ana')
    const created = await ana.mcp.ok('list_create', { title: 'Faróis' })
    const beto = await asAccount(fixture, 'beto', 'Beto')

    assert.equal(
      (
        await beto.mcp.error('list_add_film', {
          list: created.id,
          film: 'tt9000101',
        })
      ).error.code,
      'not_found',
    )
    assert.deepEqual((await beto.mcp.ok('lists')).lists, [])
    assert.equal(
      (
        await ana.mcp.error('list_add_film', {
          list: created.id,
          film: 'tt0000001',
        })
      ).error.code,
      'unknown_film',
    )
  })
})

describe('the stats of a Lista on the MCP', () => {
  test('her stats on a Lista count only its films she saw', async () => {
    const fixture = useFixture()
    const { slug, mcp } = await asAccount(fixture, 'ana', 'Ana')
    await fixture.ok(
      personSeen({
        person: slug,
        film: 'tt9000101',
        author: { name: 'Ana', email: 'ana@example.org' },
      }),
    )
    const list = await mcp.ok('list_create', {
      title: 'Faróis',
      films: ['tt9000101', 'tt9000102'],
    })

    const stats = await mcp.ok('stats', { person: slug, list: list.id })

    assert.deepEqual(stats.list, { id: list.id, title: 'Faróis', owner: 'ana' })
    assert.equal(stats.totals.films, 1)
    assert.deepEqual(stats.progress.filmLists, [
      {
        id: list.id,
        title: 'Faróis',
        owner: 'ana',
        ownerName: 'Ana',
        seen: 1,
        total: 2,
        titles: [
          { filmId: 'tt9000102', title: 'Maré Baixa', year: 2015, seen: false },
          {
            filmId: 'tt9000101',
            title: 'O Farol de Areia',
            year: 2012,
            seen: true,
          },
        ],
      },
    ])
    const missing = await mcp.error('stats', {
      person: slug,
      list: 'ffffffffff',
    })
    assert.equal(missing.error.code, 'not_found')
  })
})
