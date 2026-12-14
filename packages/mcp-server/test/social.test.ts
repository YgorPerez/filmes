// The Histórico (#1744) and the Listas (#607, map #459) on the MCP: the
// Dono logs a film and keeps her Listas from the chat, always as the Pessoa of the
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

describe('the Histórico on the MCP', () => {
  test('a watch she records with a day comes back in her Histórico', async () => {
    const fixture = useFixture()
    const { slug, mcp } = await asAccount(fixture, 'ana', 'Ana')

    await mcp.ok('person', {
      action: 'seen',
      person: slug,
      film: 'tt9000101',
      rating: '9/10',
      watched: '2026-11-18',
      text: 'O farol no fim.',
      spoiler: true,
      onlyMe: true,
    })

    const watches = await mcp.ok('history')
    assert.equal(watches.total, 1)
    const [watch] = watches.items
    assert.deepEqual(
      [
        watch.film,
        watch.title,
        watch.day,
        watch.rating,
        watch.text,
        watch.spoiler,
        watch.visibility,
      ],
      [
        'tt9000101',
        'O Farol de Areia',
        '2026-11-18',
        9,
        'O farol no fim.',
        true,
        'private',
      ],
    )
  })

  test('another Pessoa’s Histórico shows only what her Perfil shows', async () => {
    const fixture = useFixture()
    const ana = await asAccount(fixture, 'ana', 'Ana')
    await ana.mcp.ok('person', {
      action: 'seen',
      person: ana.slug,
      film: 'tt9000101',
    })
    await ana.mcp.ok('person', {
      action: 'seen',
      person: ana.slug,
      film: 'tt9000102',
      onlyMe: true,
    })
    const beto = await asAccount(fixture, 'beto', 'Beto')

    const hers = await beto.mcp.ok('history', { person: ana.slug })

    assert.deepEqual(
      hers.items.map((item: { film: string }) => item.film),
      ['tt9000101'],
    )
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
