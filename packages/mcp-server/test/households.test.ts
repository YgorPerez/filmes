import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import {
  setHouseholdDefaults,
  setHouseholdLogin,
  shareHousehold,
} from '@filmes/engine'
import { useFixture } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'
import { RECORDINGS } from '../../engine/test/sources/support.ts'

describe('household', () => {
  test('recommend with household opens the Session with its members and defaults, the request winning', async () => {
    const fixture = useFixture()
    await fixture.ok(
      setHouseholdDefaults({
        household: 'casa-do-bruno',
        defaults: { moods: ['leve'], noSad: true, maxDuration: 120 },
      }),
      undefined,
      { owner: 'bruno' },
    )
    const c = await connect(fixture, 'bruno')

    const output = await c.ok('recommend', {
      household: 'Casa do Bruno',
      maxDuration: 200,
      count: 3,
    })

    assert.deepEqual(output.attendees, ['bruno', 'iara', 'teo'])
    assert.deepEqual(output.moods, ['leve'])
    const sessions = await c.ok('open_sessions', {})
    assert.equal(sessions.sessions[0].id, output.session.id)
    const outsider = await connect(fixture, 'vera')
    assert.deepEqual(
      (await outsider.error('recommend', { household: 'casa-do-bruno' })).error
        .code,
      'unknown_household',
    )
    assert.equal(
      (await c.error('recommend', { count: 3 })).error.code,
      'invalid_usage',
    )
  })
})

test('putting someone in a Casa asks for her Aviso, and only what went through does (#3671)', async () => {
  let asked = 0
  const c = await connect(useFixture(), 'bruno', undefined, {
    tellNewcomers: () => void asked++,
  })
  const add = { action: 'add_member', household: 'casa-do-bruno' }
  await c.ok('household', { ...add, person: 'vera' })
  assert.equal(asked, 1)
  await c.error('household', { ...add, person: 'ninguem' })
  assert.equal(asked, 1)
  await c.ok('household', { action: 'create', name: 'Praia' })
  assert.equal(asked, 2)
})

describe('household shared access', () => {
  // Only the site, with her own Conta, gives them back (#3205).
  test('no tool gives the password of the Casa or its link, not even to her Dono', async () => {
    const fixture = useFixture()
    const env = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }
    const as = { owner: 'bruno' }
    const password = 'fixture password of the casa'
    await fixture.ok(
      setHouseholdLogin('casa-do-bruno', 'sala-azul', password),
      env,
      as,
    )
    const { token } = await fixture.ok(
      shareHousehold({ household: 'casa-do-bruno' }),
      env,
      as,
    )
    const c = await connect(fixture, 'bruno', env)

    const answers = JSON.stringify([
      await c.ok('household', { action: 'list' }),
      await c.ok('household', { action: 'read', household: 'casa-do-bruno' }),
    ])

    assert.ok(answers.includes('casa-do-bruno'))
    for (const secret of [password, token, 'household_login', 'sala-azul'])
      assert.ok(
        !answers.includes(secret),
        `the MCP gave ${secret.length} letters`,
      )
    const { tools } = await c.client.listTools()
    assert.deepEqual(
      tools.filter((tool) =>
        /senha da Casa|Link da Casa/u.test(JSON.stringify(tool)),
      ),
      [],
    )
  })
})

describe('household arrivals', () => {
  test('gives the page of the Dono and how many of her Casas have Serviços', async () => {
    const c = await connect(useFixture(), 'bruno')

    const page = await c.ok('household', { action: 'arrivals' })

    assert.deepEqual(page.items, [])
    assert.equal(page.next, null)
    assert.equal(page.households >= 1, true)
    assert.deepEqual(
      await c.ok('household', {
        action: 'arrivals',
        household: 'casa-do-bruno',
      }),
      page,
    )
  })

  test('a Casa that is not hers does not exist', async () => {
    const c = await connect(useFixture(), 'bruno')

    const refused = await c.call('household', {
      action: 'arrivals',
      household: 'casa-de-ninguem',
    })

    assert.equal(refused.isError, true)
  })
})

describe('household collection', () => {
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
        ['As Horas Lentas', 'Sal & Ferrugem'],
      )
      assert.equal(opened.constraints.only_ours.household, 'casa-do-bruno')

      const removed = await c.ok('household', {
        action: 'collection_remove',
        household: 'casa-do-bruno',
        film: 'tt9000105',
      })
      assert.deepEqual(removed.films, [])
    })
  })
})

describe('stats', () => {
  test("a Pessoa's totals, all time", async () => {
    const { ok } = await connect(useFixture(), 'bruno')

    const stats = await ok('stats', { person: 'dono' })

    assert.equal(stats.person, 'bruno')
    assert.equal(stats.period, 'all')
    assert.deepEqual(stats.totals, {
      films: 11,
      viewings: 11,
      minutes: 1186,
      withoutDuration: 0,
      directors: 5,
      countries: 2,
    })
    // Every section the engine has comes along, not a list kept here.
    assert.ok(stats.ratings && stats.decades && stats.calendar)
  })

  test('her anime alone, a cut of the same totals', async () => {
    const { ok, error } = await connect(useFixture(), 'bruno')
    const seen = { action: 'seen', person: 'dono', film: 'tt9271301' }
    await ok('person', seen)

    const all = await ok('stats', { person: 'dono' })
    const anime = await ok('stats', { person: 'dono', kind: 'anime' })
    const group = await error('stats', { people: ['dono'], kind: 'anime' })

    assert.deepEqual([all.totals.films, anime.totals.films], [12, 1])
    assert.equal(group.error.code, 'invalid_usage')
  })

  test('a group: the Sessions they shared', async () => {
    const { ok } = await connect(useFixture(), 'bruno')
    await ok('recommend', { attendees: ['dono', 'iara'] })
    await ok('recommend', { attendees: ['dono', 'teo'] })

    const stats = await ok('stats', { people: ['dono', 'iara'] })

    assert.deepEqual(stats.people, ['bruno', 'iara'])
    assert.equal(stats.sessions, 1)
    assert.equal(stats.withFeedback, 0)
  })

  test('a Pessoa outside her data is refused', async () => {
    const { error } = await connect(useFixture(), 'bruno')

    const refused = await error('stats', { person: 'ninguem' })

    assert.equal(refused.error.code, 'unknown_person')
  })
})
