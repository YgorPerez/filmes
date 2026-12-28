import assert from 'node:assert/strict'
import { personCreate, recommendSession, signIn } from '@filmes/engine'
import { describe, test } from 'vite-plus/test'
import { INSTRUCTIONS, SERVER_INFO, TOOLS } from '../src/index.ts'
import { useFixture, type Fixture, doc } from '../../engine/test/fixture.ts'
import { connect } from './connect.ts'
import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { ADMIN_ONLY } from '../src/server.ts'

describe('server', () => {
  describe('the server', () => {
    test('lists the tools, English names and PT-BR descriptions', async () => {
      const { client } = await connect(useFixture())

      const { tools } = await client.listTools()

      assert.deepEqual(
        tools.map((t) => t.name),
        [
          'open_sessions',
          'recommend',
          'billboard',
          'answer_billboard',
          'verify_answer',
          'confirm_tonight',
          'surprise',
          'record_feedback',
          'edit_attendees',
          'edit_session_request',
          'delete_session',
          'search_catalog',
          'content_notes',
          'releases',
          'episode_calendar',
          'shelves',
          'tip',
          'film_details',
          'browse_catalog',
          'search_tags',
          'person',
          'stats',
          'household',
          'history',
          'list_create',
          'list_add_film',
          'lists',
          'search_sagas',
          'saga_films',
          'watch_order',
          'record_seen',
          'import',
          'import_queue',
          'export',
          'consult',
          'evaluate',
          'failures',
          'set_failure_state',
          'failure_link',
        ],
      )
      for (const tool of tools)
        assert.match(
          tool.description ?? '',
          /Sessão|Pessoa|Recomendação|banco|Falha/,
        )
      assert.doesNotMatch(JSON.stringify(tools), /Força|●|\bstrength\b/u)
      assert.deepEqual(
        TOOLS.map((t) => t.name),
        tools.map((t) => t.name),
      )
    })

    test('sends the instructions, which say how to quote a reason and nothing of Força (#3827)', async () => {
      const { client } = await connect(useFixture())

      assert.deepEqual(client.getServerVersion(), SERVER_INFO)
      const instructions = client.getInstructions()
      assert.equal(instructions, INSTRUCTIONS)
      assert.doesNotMatch(instructions ?? '', /Força|●|\bstrength\b/u)
      assert.match(
        instructions ?? '',
        /Copie o `text` inteiro, com os números/u,
      )
      // Every tool is in the instructions, and none is said to be missing.
      assert.doesNotMatch(instructions ?? '', /ainda não dá para fazer/)
      const named = new Set(
        [...(instructions ?? '').matchAll(/`([a-z]+(?:_[a-z]+)*)`/g)].map(
          (m) => m[1],
        ),
      )
      for (const tool of TOOLS) assert.ok(named.has(tool.name), tool.name)
    })

    test('explains that a comment about the film leaves it on screen', async () => {
      const { client } = await connect(useFixture())
      assert.match(client.getInstructions() ?? '', /Só sobre o filme/)
      assert.match(
        client.getInstructions() ?? '',
        /Um comentário, mesmo negativo, deixa o filme na tela/,
      )
    })
  })
})

describe('owners', () => {
  describe('two Donos', () => {
    test('each is herself: "dono", "Você", her Feedback and her commits', async () => {
      const fixture = useFixture()
      const changes = fixture.trackChanges()
      const lastAuthor = () => changes()[0]?.author

      for (const [slug, author] of [
        ['vera', 'Vera <vera@example.org>'],
        ['bruno', 'Bruno <bruno@example.org>'],
      ] as const) {
        const { ok } = await connect(fixture, slug)

        const recommendation = await ok('recommend', {
          attendees: ['dono', 'iara'],
        })
        assert.deepEqual(recommendation.attendees, [slug, 'iara'])
        assert.equal(lastAuthor(), author)

        const session = recommendation.session.id
        const cartaz = await ok('billboard', { session })
        assert.deepEqual(
          cartaz.billboard.attendees.map(
            (p: { slug: string; label: string }) => [p.slug, p.label],
          ),
          [
            [slug, 'Você'],
            ['iara', 'Iara'],
          ],
        )

        const feedback = await ok('record_feedback', {
          session,
          film: recommendation.films[0].id,
          ratings: [
            { person: 'dono', rating: 4.5 },
            { person: 'iara', rating: 4 },
          ],
        })
        assert.deepEqual(
          feedback.facts
            .filter((f: { kind: string }) => f.kind === 'rating')
            .map((f: { person: string; source: string }) => [
              f.person,
              f.source.endsWith('repassado pelo Dono'),
            ]),
          [
            [slug, false],
            ['iara', true],
          ],
        )
        assert.equal(lastAuthor(), author)

        const view = await ok('person', { action: 'view', person: 'dono' })
        assert.equal(view.person, slug)
        await ok('person', {
          action: 'state',
          person: 'dono',
          text: 'gosto de drama',
        })
        assert.equal(lastAuthor(), author)
      }
    })
  })
})

describe('isolation', () => {
  const signUp = async (fixture: Fixture, sub: string, name: string) => {
    const result = await fixture.ok(
      signIn({ sub, email: `${sub}@example.org`, name }),
    )
    assert.equal(result.kind, 'account')
    return result.kind === 'account' ? result.login.person : ''
  }

  describe('account isolation', () => {
    test('a Conta reaches none of another Conta’s Pessoas and Sessions', async () => {
      const fixture = useFixture()
      const ana = await signUp(fixture, 'ana', 'Ana')
      const author = { name: 'Ana', email: 'ana@example.org' }
      await fixture.ok(
        personCreate({ name: 'Caio', author }),
        {},
        { owner: ana },
      )
      const opened = await fixture.ok(
        recommendSession({ attendees: ['ana', 'caio'], count: 3 }),
        {},
        { owner: ana },
      )
      const beto = await signUp(fixture, 'beto', 'Beto')

      const as = await connect(fixture, beto)

      assert.deepEqual((await as.ok('open_sessions')).sessions, [])
      assert.equal(
        (await as.error('person', { action: 'view', person: 'caio' })).error
          .code,
        'unknown_person',
      )
      assert.equal(
        (await as.error('billboard', { session: opened.session.id })).error
          .code,
        'unknown_session',
      )
      const own = await connect(fixture, ana)
      assert.deepEqual(
        (await own.ok('open_sessions')).sessions.map(
          (s: { id: string }) => s.id,
        ),
        [opened.session.id],
      )
    })
  })

  describe('the server of a Conta (#524)', () => {
    test('a Conta that is gone sees no Pessoa, not even the token’s', async () => {
      const fixture = useFixture()
      await fixture.ok(
        signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
      )

      const as = await connect(
        fixture,
        'bruno',
        {},
        { account: 'no-such-account' },
      )

      assert.equal(
        (await as.error('person', { action: 'view', person: 'bruno' })).error
          .code,
        'unknown_person',
      )
    })

    test('meets the Conta’s quotas of #527 on a tool call', async () => {
      const fixture = useFixture()
      const limits = join(fixture.config, 'limits.toml')
      writeFileSync(
        limits,
        readFileSync(limits, 'utf8').replace(/^people = \d+/m, 'people = 1'),
      )
      const ana = await fixture.ok(
        signIn({ sub: 'ana', email: 'ana@example.org', name: 'Ana' }),
      )
      assert.equal(ana.kind, 'account')
      if (ana.kind !== 'account') return

      const as = await connect(
        fixture,
        ana.login.person,
        {},
        { account: ana.account },
      )

      await as.ok('person', { action: 'create', name: 'Caio' })
      assert.equal(
        (await as.error('person', { action: 'create', name: 'Duda' })).error
          .code,
        'quota_exceeded',
      )
    })
  })
})

describe('admin', () => {
  /** Gives the Pessoa `admin: true` in her file. */
  const makeAdmin = (fixture: Fixture, slug: string) => {
    const file = doc('people', `${slug}.md`)
    fixture.docs.write(
      file,
      fixture.docs.read(file).replace(/^---\n/, '---\nadmin: true\n'),
    )
  }

  describe('consult', () => {
    test('refuses a Pessoa without admin: true, with a code', async () => {
      const c = await connect(useFixture(), 'bruno')

      const refused = await c.error('consult', { sql: 'SELECT 1' })

      assert.deepEqual(refused, ADMIN_ONLY)
      assert.equal(refused.error.code, 'admin_only')
    })

    test('a logged-in Pessoa whose file is gone is no admin', async () => {
      const c = await connect(useFixture(), 'ninguem')

      assert.deepEqual(
        await c.error('consult', { sql: 'SELECT 1' }),
        ADMIN_ONLY,
      )
    })
  })

  describe('the admin option of an edge that knows the Pessoa', () => {
    test('false leaves consult and evaluate out: not listed, not callable', async () => {
      const fixture = useFixture()
      // Her file says admin, but the edge's word is the one that counts.
      makeAdmin(fixture, 'bruno')
      const c = await connect(fixture, 'bruno', {}, { admin: false })

      const names = (await c.client.listTools()).tools.map((t) => t.name)

      assert.ok(names.includes('person'))
      assert.ok(!names.includes('consult'))
      assert.ok(!names.includes('evaluate'))
      await assert.rejects(
        c.call('consult', { sql: 'SELECT 1' }),
        /Tool consult not found/,
      )
    })

    test('true serves them without reading her file', async () => {
      const c = await connect(useFixture(), 'bruno', {}, { admin: true })

      assert.deepEqual(await c.ok('consult', { sql: 'SELECT 1 AS n' }), {
        columns: ['n'],
        rows: [[1]],
      })
    })
  })
})

describe('admin evaluate', () => {
  /** Gives the Pessoa `admin: true` in her file. */
  const makeAdmin = (fixture: Fixture, slug: string) => {
    const file = doc('people', `${slug}.md`)
    fixture.docs.write(
      file,
      fixture.docs.read(file).replace(/^---\n/, '---\nadmin: true\n'),
    )
  }

  test('tries the weight grid without progress, and is admin only', async () => {
    const fixture = useFixture()
    // On this day only Bruno has Notas: the grid measures one Pessoa, not
    // the fixture's four. The engine's tests check the grid itself.
    const vars = {
      FILMES_AVALIACOES: join(fixture.root, 'avaliacoes'),
      FILMES_HOJE: '2025-01-01',
    }
    assert.deepEqual(
      await (await connect(fixture, 'bruno', vars)).error('evaluate'),
      ADMIN_ONLY,
    )
    makeAdmin(fixture, 'bruno')

    const evaluation = await (
      await connect(fixture, 'bruno', vars)
    ).ok('evaluate', { grid: true })

    assert.equal(evaluation.offline.people.people, 1)
    assert.equal(evaluation.grid.best.length, 3)
    assert.ok(existsSync(evaluation.file))
  })
})

describe('admin replay', () => {
  /** Gives the Pessoa `admin: true` in her file. */
  const makeAdmin = (fixture: Fixture, slug: string) => {
    const file = doc('people', `${slug}.md`)
    fixture.docs.write(
      file,
      fixture.docs.read(file).replace(/^---\n/, '---\nadmin: true\n'),
    )
  }

  test('replays the Sessions without a report (#553)', async () => {
    const fixture = useFixture()
    makeAdmin(fixture, 'bruno')
    const reports = join(fixture.root, 'avaliacoes')
    // In the admin worker, as the app runs it (#1032).
    const c = await connect(
      fixture,
      'bruno',
      { FILMES_AVALIACOES: reports },
      { worker: true },
    )
    const opened = await c.ok('recommend', { attendees: ['bruno'], count: 5 })

    const replay = await c.ok('evaluate', { replaySessions: true })

    assert.deepEqual(
      replay.sessions.map((s: any) => s.top5.map((f: any) => f.id)),
      [opened.films.map((f: any) => f.id)],
    )
    assert.equal(replay.summary.sessions, 1)
    assert.equal(replay.summary.refusedTop5, 0)
    assert.equal(existsSync(reports), false)
  })
})
