// The `person` tool (#110): the old MCP's pessoa.test and remover.test (the
// `pessoa` part), through an SDK client on the engine fixture.
import assert from 'node:assert/strict'
import { describe, test } from 'vite-plus/test'
import { doc, useFixture } from '../../engine/test/fixture.ts'
import { connect, failureText, type Connected } from './connect.ts'

const person = (c: Connected, args: Record<string, unknown>) =>
  c.ok('person', args)

describe('person', () => {
  test('creates, states, reports, vetoes and shows a Pessoa', async () => {
    const c = await connect(useFixture())

    await person(c, {
      action: 'create',
      name: 'Ana',
      slug: 'ana',
      aliases: ['Aninha'],
    })
    const stated = await person(c, {
      action: 'state',
      person: 'ana',
      text: 'adoro a Sofia Rangel',
      entity: 'Q9000018',
      reaction: 'like',
      source: 'questionário',
    })
    const report = await person(c, {
      action: 'report',
      person: 'ana',
      text: '-- odeia filme lento',
    })
    await person(c, {
      action: 'veto',
      person: 'ana',
      text: 'nunca vê terror',
      entity: 'Q9001801',
    })
    const view = await person(c, { action: 'view', person: 'Aninha' })

    assert.equal(stated.stated.strength, 'strong')
    assert.equal(report.report.text, '-- odeia filme lento')
    assert.equal(view.person, 'ana')
    assert.equal(view.stated.length, 1)
    assert.equal(view.reports.length, 1)
    assert.deepEqual(
      view.vetoes.map((v: { label: string }) => v.label),
      ['Terror'],
    )
    // The Veto acts in the Recomendação.
    const recommendation = await c.ok('recommend', {
      attendees: ['dono', 'ana'],
      count: 50,
    })
    assert.deepEqual(
      recommendation.vetoes.map((v: { person: string }) => v.person),
      ['ana'],
    )
  })

  test('vetoes a tag group and takes the Veto back', async () => {
    const c = await connect(useFixture())

    const veto = await person(c, {
      action: 'veto',
      person: 'teo',
      text: 'não quer comédia boba',
      group: 'silly_comedy',
    })
    const removed = await person(c, {
      action: 'remove',
      person: 'teo',
      remove: { kind: 'veto', id: 'silly_comedy' },
    })

    assert.deepEqual(
      [veto.veto.target, veto.veto.label],
      ['silly_comedy', 'comédia boba'],
    )
    assert.equal(removed.removed.target, 'silly_comedy')
    assert.deepEqual(
      (await person(c, { action: 'view', person: 'teo' })).vetoes,
      [],
    )
  })

  test('sets an elo weight through Como o app escolhe and undoes it', async () => {
    const c = await connect(useFixture())

    const set = await person(c, {
      action: 'set_settings',
      person: 'teo',
      settings: { links: { cast: 0 } },
    })
    assert.deepEqual([set.settings, set.new], [{ links: { cast: 0 } }, true])
    assert.equal(
      (await person(c, { action: 'settings', person: 'teo' })).values.links
        .cast,
      0,
    )

    await person(c, { action: 'set_settings', person: 'teo', settings: {} })
    assert.deepEqual(
      (await person(c, { action: 'settings', person: 'teo' })).settings,
      {},
    )
    const missing = await c.error('person', {
      action: 'set_settings',
      person: 'teo',
    })
    assert.deepEqual(missing.error, {
      code: 'invalid_usage',
      message: 'person set_settings precisa de: settings',
    })
  })

  test('keeps, lists and drops open questions; skipped twice, one leaves', async () => {
    const c = await connect(useFixture())

    const skipped = await person(c, {
      action: 'skip',
      person: 'teo',
      text: 'o Teo curte a Helena Prado?',
      entity: 'Q9000001',
    })
    const other = await person(c, {
      action: 'skip',
      person: 'teo',
      text: '-- topa comédia boba?',
      group: 'silly_comedy',
    })
    const open = await person(c, { action: 'questions', person: 'teo' })
    const again = await person(c, {
      action: 'skip',
      person: 'teo',
      text: 'e a Helena Prado?',
      entity: 'Q9000001',
    })
    await person(c, {
      action: 'remove',
      person: 'teo',
      remove: { kind: 'open_question', id: 'silly_comedy' },
    })

    assert.deepEqual(
      [skipped.openQuestion.label, skipped.openQuestion.skips, skipped.dropped],
      ['Helena Prado', 1, false],
    )
    assert.equal(other.openQuestion.text, '-- topa comédia boba?')
    assert.deepEqual(
      open.openQuestions.map((q: { subject: string }) => q.subject),
      ['Q9000001', 'silly_comedy'],
    )
    assert.deepEqual([again.openQuestion.skips, again.dropped], [2, true])
    assert.deepEqual(
      (await person(c, { action: 'questions', person: 'teo' })).openQuestions,
      [],
    )
  })

  test('records a Já visto with a Nota out of 10; unseen leaves the film out', async () => {
    const c = await connect(useFixture())

    const seen = await person(c, {
      action: 'seen',
      person: 'teo',
      film: 'tt9000601',
      rating: '8/10',
      date: '2026-11-19',
    })
    const recommendation = await c.ok('recommend', {
      attendees: ['teo'],
      count: 50,
      unseen: true,
    })

    assert.deepEqual([seen.seen.rating, seen.seen.date], [4, '2026-11-19'])
    assert.ok(
      !recommendation.films.some((f: { id: string }) => f.id === 'tt9000601'),
    )
  })

  test('seen gives the day watched, what she thought and "só eu"; edit changes them and keeps the factId', async () => {
    const c = await connect(useFixture())
    await person(c, { action: 'create', name: 'Ana', slug: 'ana' })

    const today = await person(c, {
      action: 'seen',
      person: 'ana',
      film: 'tt9000101',
    })
    const given = await person(c, {
      action: 'seen',
      person: 'ana',
      film: 'tt9000601',
      rating: '8/10',
      watched: '2026-11-15',
      text: 'Lindo.',
      spoiler: true,
      onlyMe: true,
      seenBefore: true,
    })
    const edited = await person(c, {
      action: 'edit',
      person: 'ana',
      edit: { kind: 'seen', id: given.seen.factId },
      watched: null,
      clear: ['text'],
      onlyMe: false,
    })

    assert.equal(today.seen.watched, '2026-11-20')
    assert.deepEqual(
      [
        given.seen.watched,
        given.seen.text,
        given.seen.spoiler,
        given.seen.private,
        given.seen.rewatch,
      ],
      ['2026-11-15', 'Lindo.', true, true, true],
    )
    assert.equal(edited.edited.factId, given.seen.factId)
    assert.deepEqual(
      [
        edited.edited.watched,
        edited.edited.text,
        edited.edited.private,
        edited.edited.rewatch,
      ],
      [undefined, undefined, undefined, true],
    )
  })

  test('removes a Veto by its factId and a Já visto by its film', async () => {
    const c = await connect(useFixture())
    const { veto } = await person(c, {
      action: 'veto',
      person: 'teo',
      text: 'nunca vê terror',
      entity: 'Q9001801',
    })
    await person(c, { action: 'seen', person: 'teo', film: 'tt9000601' })

    const removed = await person(c, {
      action: 'remove',
      person: 'teo',
      remove: { kind: 'veto', id: veto.factId },
    })
    await person(c, {
      action: 'remove',
      person: 'teo',
      remove: { kind: 'seen', id: 'tt9000601' },
    })

    assert.equal(removed.removed.target, 'Q9001801')
    const view = await person(c, { action: 'view', person: 'teo' })
    assert.deepEqual([view.vetoes, view.seen], [[], []])
  })

  test('an action without what it needs is invalid_usage; a bad field never reaches the engine', async () => {
    const c = await connect(useFixture())

    for (const [args, message] of [
      [{ action: 'seen', person: 'teo' }, 'person seen precisa de: film'],
      [{ action: 'view' }, 'person view precisa de: person'],
      [{ action: 'remove', person: 'teo' }, 'person remove precisa de: remove'],
      [{ action: 'edit', person: 'teo' }, 'person edit precisa de: edit'],
      [
        { action: 'veto', person: 'teo', text: 'nunca vê terror' },
        'person veto precisa de film, entity ou group',
      ],
      [
        {
          action: 'veto',
          person: 'teo',
          text: 'x',
          group: 'slow',
          film: 'tt9000601',
        },
        'o Veto tem um alvo só',
      ],
      [
        {
          action: 'state',
          person: 'teo',
          text: 'x',
          film: 'tt9000601',
          entity: 'Q9000001',
        },
        'mande film ou entity, um só',
      ],
    ] as const)
      assert.deepEqual((await c.error('person', args)).error, {
        code: 'invalid_usage',
        message,
      })
    assert.match(
      failureText(
        await c.call('person', {
          action: 'seen',
          person: 'teo',
          film: 'Toy Story',
        }),
      ),
      /tt seguido de dígitos/,
    )
    assert.match(
      failureText(await c.call('person', { action: 'view', person: '--x' })),
      /não pode começar com '-'/,
    )
  })

  test('"dono" is the logged-in Pessoa, and she signs every write', async () => {
    const fixture = useFixture()
    const changes = fixture.trackChanges()
    const c = await connect(fixture, 'iara')

    const view = await person(c, { action: 'view', person: 'dono' })
    await person(c, {
      action: 'state',
      person: 'dono',
      text: 'gosto de drama',
    })

    assert.equal(view.person, 'iara')
    assert.equal(
      `${changes()[0]?.author}|${changes()[0]?.message}`,
      'Iara <iara@example.org>|pessoa declarar dono: gosto de drama',
    )
  })

  test('without a login, the Dono of the data signs', async () => {
    const fixture = useFixture()
    const changes = fixture.trackChanges()
    const c = await connect(fixture)

    await person(c, { action: 'state', person: 'dono', text: 'gosto de drama' })

    assert.equal(changes()[0]?.author, 'Bruno <bruno@example.org>')
  })

  test('create makes a Dono with her e-mail, signed by the logged-in Dono; without the e-mail, no', async () => {
    const fixture = useFixture()
    const changes = fixture.trackChanges()
    const c = await connect(fixture, 'bruno')

    const refused = await c.error('person', {
      action: 'create',
      name: 'Luana',
      owner: true,
    })
    const created = await person(c, {
      action: 'create',
      name: 'Luana',
      owner: true,
      email: 'Luana@Example.org',
    })

    assert.deepEqual(refused.error, {
      code: 'invalid_usage',
      message: 'um Dono precisa do e-mail do Google, para entrar no site',
      reason: 'email_required',
    })
    assert.deepEqual(created, {
      person: 'luana',
      name: 'Luana',
      aliases: [],
      owner: true,
    })
    assert.match(
      fixture.docs.read(doc('people', 'luana.md')),
      /^email: luana@example\.org$/m,
    )
    assert.equal(
      `${changes()[0]?.author}|${changes()[0]?.message}`,
      'Bruno <bruno@example.org>|pessoa criar Luana',
    )
  })

  test('with no Dono in the data, the engine signs; create makes the slug', async () => {
    const fixture = useFixture()
    for (const slug of ['bruno', 'vera']) {
      const file = doc('people', `${slug}.md`)
      fixture.docs.write(
        file,
        fixture.docs.read(file).replace(/^owner: true\n/m, ''),
      )
    }
    const changes = fixture.trackChanges()
    const c = await connect(fixture)

    const created = await person(c, { action: 'create', name: 'Zé Lima' })

    assert.deepEqual(created, {
      person: 'ze-lima',
      name: 'Zé Lima',
      aliases: [],
      owner: false,
    })
    assert.equal(changes()[0]?.author, 'filmes <>')
  })

  test('edits a Já visto in place: a new Nota, the date kept, and clear takes the Nota', async () => {
    const c = await connect(useFixture())
    await person(c, { action: 'create', name: 'Ana', slug: 'ana' })
    await person(c, {
      action: 'seen',
      person: 'ana',
      film: 'tt9000601',
      rating: '4',
      date: '2023-05-01',
    })

    const edited = await person(c, {
      action: 'edit',
      person: 'ana',
      edit: { kind: 'seen', id: 'tt9000601' },
      rating: '9/10',
    })
    assert.equal(edited.changed, true)
    assert.equal(edited.edited.rating, 4.5)
    assert.equal(edited.edited.date, '2023-05-01')
    assert.equal(edited.edited.edited, '2026-11-20')

    const cleared = await person(c, {
      action: 'edit',
      person: 'ana',
      edit: { kind: 'seen', id: 'tt9000601' },
      clear: ['rating'],
    })
    assert.equal(cleared.edited.rating, null)
  })

  test('watchlist_add and watchlist_remove keep the Lista do filmes', async () => {
    const c = await connect(useFixture(), 'vera')

    const added = await person(c, {
      action: 'watchlist_add',
      person: 'teo',
      film: 'tt9000301',
    })
    assert.equal(added.new, true)
    assert.equal(added.entry.label, 'Jardim Suspenso')
    assert.equal(added.entry.addedBy, 'vera')

    const removed = await person(c, {
      action: 'watchlist_remove',
      person: 'teo',
      film: 'tt9000301',
    })
    assert.equal(removed.entry.film, 'tt9000301')

    const again = await c.call('person', {
      action: 'watchlist_remove',
      person: 'teo',
      film: 'tt9000301',
    })
    assert.match(failureText(again), /unknown_watchlist/)
  })
})
