import { appendFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, describe, onTestFinished } from 'vite-plus/test'
import {
  openSessionOfToday,
  confirmTonight,
  personSeen,
  prepareSession,
  type Engine,
  staleSessions,
  type Outcome,
  makeEngine,
  answerBillboard,
  answerPairwise,
  castVotes,
  consult,
  pairwiseAnswers,
  pairwiseQuestions,
  readSession,
  sessionDeletion,
  deleteSession,
  markNotified,
  dueNotifications,
  listSessions,
  rebuild,
  recommendSession,
  recordFeedback,
  satisfactionNow,
  attendeeOptions,
  block,
  createHousehold,
  follow,
  personCreate,
  setProfilePublic,
} from '../../src/index.ts'
import { AUTHOR, signUp } from '../data/accounts.ts'
import { doc, useFixture, type Fixture } from '../fixture.ts'

/** "dono" is Bruno in the fixture: he deletes. */
const AS_DONO = { owner: 'bruno' }

function sessionFacts(fixture: Fixture, id: string) {
  return fixture.ok(
    consult(`SELECT fato_id, fonte FROM notas WHERE sessao = '${id}'
             UNION ALL SELECT fato_id, fonte FROM ja_visto WHERE sessao = '${id}'
             UNION ALL SELECT fato_id, fonte FROM declarados WHERE sessao = '${id}'
             ORDER BY fato_id`),
  )
}

async function toldSession(fixture: Fixture) {
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'quim'] }),
  )
  await fixture.ok(
    recordFeedback({
      session: session.id,
      film: 'Pequenos Milagres',
      ratings: ['bruno=1', 'quim=5'],
      comments: ['bruno=longo demais'],
    }),
  )
  return session.id
}

test('erases the Session and its Fatos and Satisfação, including after a rebuild', async () => {
  const fixture = useFixture()
  const id = await toldSession(fixture)
  const satisfaction = () => fixture.ok(satisfactionNow(['bruno', 'quim']))
  expect((await sessionFacts(fixture, id)).rows).toHaveLength(5)
  expect((await satisfaction()).disagreement).toBe(0.8889)

  await fixture.ok(
    deleteSession({ session: id, mode: 'erase' }),
    undefined,
    AS_DONO,
  )
  expect((await sessionFacts(fixture, id)).rows).toEqual([])
  expect(fixture.docs.exists(doc('sessions', `${id}.md`))).toBe(false)

  await fixture.ok(rebuild)
  expect((await sessionFacts(fixture, id)).rows).toEqual([])
  expect((await satisfaction()).disagreement).toBeNull()
  expect((await fixture.ok(listSessions)).sessions).toEqual([])
})

test('keeps the same Fatos and Fontes while dropping the Session from the list and Satisfação', async () => {
  const fixture = useFixture()
  const id = await toldSession(fixture)
  const before = await sessionFacts(fixture, id)

  await fixture.ok(
    deleteSession({ session: id, mode: 'keep_taste' }),
    undefined,
    AS_DONO,
  )
  expect(await sessionFacts(fixture, id)).toEqual(before)
  expect(fixture.docs.read(doc('sessions', `${id}.md`))).toContain(
    'deleted_on: 2026-11-20',
  )

  await fixture.ok(rebuild)
  expect(await sessionFacts(fixture, id)).toEqual(before)
  expect(
    (await fixture.ok(satisfactionNow(['bruno', 'quim']))).disagreement,
  ).toBeNull()
  expect((await fixture.ok(listSessions)).sessions).toEqual([])
})

test('requires no choice for pending pairwise answers and reserves the erased Link', async () => {
  const fixture = useFixture()
  const request = { attendees: ['bruno', 'quim'] }
  const { session, films } = await fixture.ok(recommendSession(request))
  const link = { session: session.id, person: 'quim' }
  const { pairs } = await fixture.ok(pairwiseQuestions(link))
  const [a, b] = pairs[0]!
  const answer = { ...link, films: [a.id, b.id] as const, choice: a.id }
  await fixture.ok(answerPairwise(answer))
  expect(await fixture.ok(pairwiseAnswers(session.id))).toHaveLength(1)
  expect(
    await fixture.ok(sessionDeletion(session.id), undefined, AS_DONO),
  ).toEqual({
    hasFacts: false,
  })

  await fixture.ok(deleteSession({ session: session.id }), undefined, AS_DONO)
  const replacement = await fixture.ok(recommendSession(request))
  expect(replacement.session.id).not.toBe(session.id)
  const deleted = { error: { code: 'deleted_session' } }
  expect((await fixture.run(readSession(session.id))).output).toMatchObject(
    deleted,
  )
  expect((await fixture.run(answerPairwise(answer))).output).toMatchObject(
    deleted,
  )
  const vote = castVotes({
    ...link,
    version: 1,
    votes: [{ film: films[0]!.id, vote: 'yes' }],
  })
  expect((await fixture.run(vote)).output).toMatchObject(deleted)
})

test('requires a Dono among the Presentes', async () => {
  const fixture = useFixture()
  const { session } = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'quim'] }),
  )
  for (const owner of ['vera', 'quim']) {
    const rejected = await fixture.run(
      deleteSession({ session: session.id }),
      undefined,
      { owner },
    )
    expect(rejected.output).toMatchObject({
      error: {
        code: 'invalid_usage',
        message: 'Só um Dono entre os Presentes pode excluir a Sessão.',
      },
    })
  }
  const anonymous = await fixture.run(deleteSession({ session: session.id }))
  expect(anonymous.output).toMatchObject({ error: { code: 'invalid_usage' } })
  const other = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'vera'] }),
  )
  await fixture.ok(deleteSession({ session: other.session.id }), undefined, {
    owner: 'vera',
  })
  expect(
    (await fixture.ok(listSessions)).sessions.map((item) => item.id),
  ).toEqual([session.id])
})

test.each(['erase', 'keep_taste'] as const)(
  'applies %s to Cartaz Fatos recorded in the Pessoa',
  async (mode) => {
    const fixture = useFixture()
    const { session, films } = await fixture.ok(
      recommendSession({ attendees: ['bruno'] }),
    )
    const film = films[0]!
    await fixture.ok(
      answerBillboard({
        session: session.id,
        text: `#cartaz ${session.id} v1\n1 ${film.id} · já vi: bruno=8 · achou: gostei do final`,
      }),
    )
    const facts = () =>
      fixture.ok(
        consult(
          `SELECT fato_id FROM notas WHERE fonte = 'cartaz ${session.id}'
      UNION ALL SELECT fato_id FROM declarados WHERE fonte = 'cartaz ${session.id}'
     ORDER BY fato_id`,
        ),
      )
    const before = await facts()
    expect(before.rows).toHaveLength(2)
    expect(
      await fixture.ok(sessionDeletion(session.id), undefined, AS_DONO),
    ).toEqual({
      hasFacts: true,
    })
    const omitted = await fixture.run(
      deleteSession({ session: session.id }),
      undefined,
      AS_DONO,
    )
    expect(omitted.output).toMatchObject({ error: { code: 'invalid_usage' } })

    await fixture.ok(
      deleteSession({ session: session.id, mode }),
      undefined,
      AS_DONO,
    )
    await fixture.ok(rebuild)
    expect((await facts()).rows).toEqual(mode === 'erase' ? [] : before.rows)
  },
)

// Today

// Today's open Session (#548): a new Session offers to continue the one the
// Dono already has open today instead.

/** "dono" is Bruno in the fixture. */

describe('openSessionOfToday', () => {
  test('gives the latest open Session of today the Dono is in', async () => {
    const fixture = useFixture()
    await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      AS_DONO,
    )
    const later = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'teo'], count: 3 }),
      undefined,
      AS_DONO,
    )

    const today = await fixture.ok(openSessionOfToday, undefined, AS_DONO)

    expect(today).toEqual({
      id: later.session.id,
      attendees: ['bruno', 'teo'],
      openedAt: expect.stringMatching(/^\d{4}-\d\d-\d\dT/u),
    })
  })

  test('is null for a Dono who is not among the Presentes', async () => {
    const fixture = useFixture()
    await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      AS_DONO,
    )

    expect(
      await fixture.ok(openSessionOfToday, undefined, { owner: 'vera' }),
    ).toBeNull()
  })

  test('is null once the Session was told', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
      undefined,
      AS_DONO,
    )
    await fixture.ok(
      recordFeedback({
        session: opened.session.id,
        film: opened.films[0]!.id,
        ratings: ['bruno=4', 'iara=4'],
      }),
      undefined,
      AS_DONO,
    )

    expect(await fixture.ok(openSessionOfToday, undefined, AS_DONO)).toBeNull()
  })
})

// Prepare

// Pedir filme's Resumo prepares the Recomendação (#1583): a dry run that
// writes nothing, whose list the open of the same request on the same data
// takes instead of computing another.

/** One engine for the whole test, as the app keeps one. */
const engineOf = (fixture: Fixture): Engine => {
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  return engine
}

const valueOf = <A>(outcome: Outcome<A>): A => {
  if (outcome.exitCode !== 0)
    throw new Error(`expected success, got ${JSON.stringify(outcome)}`)
  return outcome.output
}

const sessionsIn = (fixture: Fixture) =>
  fixture.docs.list('sessions').filter((f) => f.endsWith('.md'))

/** A Clima the config gains after the dry run: a list computed after it
 * asks for the Clima; the prepared one, computed without it, does not. */
const addMood = (fixture: Fixture) =>
  appendFileSync(
    join(fixture.config, 'moods.toml'),
    '\n[novo]\npopularity = "known"\n',
  )

const request = {
  attendees: ['dono', 'iara'],
  request: 'algo leve',
  moods: ['novo'],
}

const filmIds = (r: { films: ReadonlyArray<{ id: string }> }) =>
  r.films.map((f) => f.id)

describe('preparing the Recomendação of a new Session', () => {
  test('writes no Session', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)

    valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))

    expect(sessionsIn(fixture)).toEqual([])
  })

  test('the open of the same request takes the prepared list', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))
    addMood(fixture)

    const opened = valueOf(
      await engine.run(recommendSession(request), { owner: 'bruno' }),
    )
    const fresh = valueOf(
      await engineOf(fixture).run(recommendSession(request), {
        owner: 'bruno',
      }),
    )

    // Computed before the Clima existed: not computed again.
    expect(opened.moods).not.toContain('novo')
    expect(fresh.moods).toContain('novo')
    expect(sessionsIn(fixture)).toEqual(['sessions/2026-11-20-iara.md'])
  })

  test('the open gets the same list and Aposta as the dry run', async () => {
    const fixture = useFixture()
    const plain = valueOf(
      await engineOf(fixture).run(recommendSession(request), {
        owner: 'bruno',
      }),
    )
    const other = useFixture()
    const engine = engineOf(other)
    valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))

    const opened = valueOf(
      await engine.run(recommendSession(request), { owner: 'bruno' }),
    )

    expect(filmIds(opened)).toEqual(filmIds(plain))
    expect(opened.films.filter((f) => f.bet).map((f) => f.id)).toEqual(
      plain.films.filter((f) => f.bet).map((f) => f.id),
    )
    expect(opened.session.id).toBe(plain.session.id)
  })

  test('an open that does not wait for the dry run joins it', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)

    const [prepared, opened] = await Promise.all([
      engine.run(prepareSession(request), { owner: 'bruno' }),
      engine.run(recommendSession(request), { owner: 'bruno' }),
    ])

    expect(valueOf(prepared).films).toBe(valueOf(opened).films.length)
    expect(sessionsIn(fixture)).toEqual(['sessions/2026-11-20-iara.md'])
  })

  test('another request computes its own list', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    valueOf(await engine.run(prepareSession(request), { owner: 'bruno' }))
    addMood(fixture)

    const opened = valueOf(
      await engine.run(
        recommendSession({ ...request, request: 'algo leve hoje' }),
        { owner: 'bruno' },
      ),
    )

    expect(opened.moods).toContain('novo')
  })

  test('a write after the dry run computes the list again', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    const prepared = valueOf(
      await engine.run(recommendSession(request), { owner: 'bruno' }),
    )
    const film = prepared.films[0]!.id
    const other = useFixture()
    const again = engineOf(other)
    valueOf(await again.run(prepareSession(request), { owner: 'bruno' }))

    valueOf(
      await again.run(personSeen({ person: 'iara', film }), {
        owner: 'bruno',
      }),
    )
    const opened = valueOf(
      await again.run(recommendSession(request), { owner: 'bruno' }),
    )

    expect(filmIds(opened)).not.toContain(film)
  })

  test('a Session already open is not prepared', async () => {
    const fixture = useFixture()
    const engine = engineOf(fixture)
    const opened = valueOf(
      await engine.run(recommendSession(request), { owner: 'bruno' }),
    )

    const outcome = await engine.run(
      prepareSession({ ...request, session: opened.session.id }),
      { owner: 'bruno' },
    )

    expect(outcome.exitCode).not.toBe(0)
  })
})

// Stale

// Como foi? (#546): an open Session of the logged-in Dono whose current
// version is from before today is stale, and the home asks how it went.

const YESTERDAY = { FILMES_HOJE: '2026-11-19' }

const staleOpen = async (
  fixture: Fixture,
  attendees: string[],
  vars?: Record<string, string>,
) => (await fixture.ok(recommendSession({ attendees }), vars)).session.id

const stale = (fixture: Fixture, owner?: string) =>
  fixture.ok(staleSessions, undefined, owner === undefined ? {} : { owner })

describe('staleSessions', () => {
  test('lists her open Sessions whose last version is before today', async () => {
    const fixture = useFixture()
    const old = await staleOpen(fixture, ['dono', 'iara'], YESTERDAY)
    await staleOpen(fixture, ['dono', 'teo'])

    expect(await stale(fixture, 'bruno')).toEqual({
      sessions: [
        {
          id: old,
          date: '2026-11-19',
          attendees: ['bruno', 'iara'],
          tonight: null,
        },
      ],
    })
  })

  test('a Session redone today is not stale', async () => {
    const fixture = useFixture()
    const id = await staleOpen(fixture, ['dono', 'iara'], YESTERDAY)
    await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'], session: id }),
    )

    expect(await stale(fixture, 'bruno')).toEqual({ sessions: [] })
  })

  test('nor one with Feedback, nor one she was not in', async () => {
    const fixture = useFixture()
    const told = await staleOpen(fixture, ['dono', 'iara'], YESTERDAY)
    await fixture.ok(recordFeedback({ session: told, film: null }), YESTERDAY)
    await staleOpen(fixture, ['dono', 'teo'], YESTERDAY)

    expect(await stale(fixture, 'vera')).toEqual({ sessions: [] })
    expect(await stale(fixture)).toEqual({ sessions: [] })
    expect((await stale(fixture, 'bruno')).sessions.map((s) => s.id)).toEqual([
      '2026-11-19-teo',
    ])
  })

  test('names the film confirmed for tonight', async () => {
    const fixture = useFixture()
    const out = await fixture.ok(
      recommendSession({ attendees: ['dono', 'iara'] }),
      YESTERDAY,
    )
    const film = out.films[0]!
    await fixture.ok(
      confirmTonight({ session: out.session.id, film: film.id }),
      YESTERDAY,
      { owner: 'bruno' },
    )

    const [session] = (await stale(fixture, 'bruno')).sessions
    expect(session?.tonight).toEqual({ film: film.id, title: film.title })
  })
})

// Reminder

// The Lembrete [reminder] (#580, map #457): the day after a Session's last
// activity, each Presente without a reaction gets one, once per Session.

const ON = (date: string) => ({ FILMES_HOJE: date })
const openOn = (fixture: Fixture, date: string) =>
  staleOpen(fixture, ['dono', 'iara'], ON(date))

const due = (fixture: Fixture, date: string) =>
  fixture.ok(dueNotifications('reminder'), ON(date))

// Lembrete:
test('a Session with no film reminds only its Donos, the next day', async () => {
  const fixture = useFixture()
  const id = await openOn(fixture, '2026-11-19')

  expect(await due(fixture, '2026-11-20')).toEqual([
    {
      kind: 'reminder',
      session: id,
      person: 'bruno',
      title: 'O que vocês viram ontem?',
      body: 'Conte como foi a Sessão',
      target: 'tell',
      tag: `reminder:${id}`,
    },
  ])
})
test('a told Session reminds each Presente without a reaction, with its film', async () => {
  const fixture = useFixture()
  const id = await openOn(fixture, '2026-11-19')
  await fixture.ok(
    recordFeedback({
      session: id,
      film: 'Pequenos Milagres',
      ratings: ['bruno=4'],
    }),
    ON('2026-11-19'),
  )

  expect(await due(fixture, '2026-11-20')).toEqual([
    {
      kind: 'reminder',
      session: id,
      person: 'iara',
      title: 'Como foi Pequenos Milagres?',
      body: 'Dá a nota em 1 toque',
      target: 'quickReaction',
      tag: `reminder:${id}`,
    },
  ])
})

test('tonight’s film reminds every Presente, until three days after', async () => {
  const fixture = useFixture()
  const out = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
    ON('2026-11-15'),
  )
  const film = out.films[0]!
  await fixture.ok(
    confirmTonight({ session: out.session.id, film: film.id }),
    ON('2026-11-17'),
    { owner: 'bruno' },
  )

  expect(await due(fixture, '2026-11-17')).toEqual([])
  const reminders = await due(fixture, '2026-11-20')
  expect(reminders.map((r) => [r.person, r.title, r.target])).toEqual([
    ['bruno', `Como foi ${film.title}?`, 'quickReaction'],
    ['iara', `Como foi ${film.title}?`, 'quickReaction'],
  ])
  expect(await due(fixture, '2026-11-21')).toEqual([])
})

test('a Presente is reminded once per Session, ever', async () => {
  const fixture = useFixture()
  const id = await openOn(fixture, '2026-11-19')
  await fixture.ok(
    markNotified({
      kind: 'reminder',
      session: id,
      person: 'bruno',
      date: '2026-11-20',
    }),
  )

  expect(await due(fixture, '2026-11-20')).toEqual([])
  expect(await due(fixture, '2026-11-21')).toEqual([])
})

test('a Session of five days ago is not due', async () => {
  const fixture = useFixture()
  await openOn(fixture, '2026-11-15')

  expect(await due(fixture, '2026-11-20')).toEqual([])
})

test('a deleted Session and "não vimos nada" are not due', async () => {
  const fixture = useFixture()
  const kept = await openOn(fixture, '2026-11-19')
  await fixture.ok(
    recordFeedback({
      session: kept,
      film: 'Pequenos Milagres',
      ratings: ['bruno=4'],
    }),
    ON('2026-11-19'),
  )
  await fixture.ok(
    deleteSession({ session: kept, mode: 'keep_taste' }),
    ON('2026-11-19'),
    { owner: 'bruno' },
  )
  const nothing = await fixture.ok(
    recommendSession({ attendees: ['dono', 'iara'] }),
    ON('2026-11-19'),
  )
  await fixture.ok(
    recordFeedback({ session: nothing.session.id, film: null }),
    ON('2026-11-19'),
  )

  expect(await due(fixture, '2026-11-20')).toEqual([])
})

// Attendee options

// Quem vai assistir (#1156, map #1151): the one read Nova Sessão offers
// the Presentes from. The Casas of the Dono with their members, the Casa
// of her last Session, and the rest to pick: whom she follows and the
// Pessoas without a Conta she keeps. Nobody she cannot see is named, and a
// Session takes a Presente from the same set.

const slugs = (people: readonly { person: string }[]) =>
  people.map((p) => p.person)

/** `ok`, or the error's code. */
const codeOf = async (outcome: ReturnType<Fixture['run']>) => {
  const done = await outcome
  return done.exitCode === 0 ? 'ok' : done.output.error.code
}

/** Ana keeps Caio and follows Beto; Dora has a Conta Ana does not follow. */
const circle = async (fixture: Fixture) => {
  const ana = await signUp(fixture, 'ana', 'Ana')
  await fixture.ok(personCreate({ name: 'Caio', author: AUTHOR }), {}, ana.as)
  const beto = await signUp(fixture, 'beto', 'Beto')
  const dora = await signUp(fixture, 'dora', 'Dora')
  await fixture.ok(follow({ handle: 'beto' }), {}, ana.as)
  return { ana, beto, dora }
}

test('without a Casa: herself, whom she follows and the Pessoas she keeps', async () => {
  const fixture = useFixture()
  const { ana } = await circle(fixture)

  const options = await fixture.ok(attendeeOptions, {}, ana.as)

  expect(options).toEqual({
    owner: { person: 'ana', name: 'Ana' },
    lastHousehold: null,
    households: [],
    others: [
      { person: 'beto', name: 'Beto', account: true },
      { person: 'caio', name: 'Caio', account: false },
    ],
  })
})

test('a closed Perfil and a Bloqueio leave the list', async () => {
  const fixture = useFixture()
  const { ana, beto, dora } = await circle(fixture)
  await fixture.ok(follow({ handle: 'dora' }), {}, ana.as)

  await fixture.ok(
    setProfilePublic({ person: 'beto', public: false, author: AUTHOR }),
    {},
    beto.as,
  )
  expect(slugs((await fixture.ok(attendeeOptions, {}, ana.as)).others)).toEqual(
    ['caio', 'dora'],
  )

  await fixture.ok(block({ handle: 'ana', author: AUTHOR }), {}, dora.as)
  expect(slugs((await fixture.ok(attendeeOptions, {}, ana.as)).others)).toEqual(
    ['caio'],
  )
})

test('her Casas come with their members, and the last one used', async () => {
  const fixture = useFixture()
  const { ana } = await circle(fixture)
  const sala = await fixture.ok(
    createHousehold({ name: 'Sala', members: ['caio'] }),
    {},
    ana.as,
  )
  const atico = await fixture.ok(createHousehold({ name: 'Ático' }), {}, ana.as)

  const before = await fixture.ok(attendeeOptions, {}, ana.as)
  expect(before.lastHousehold).toBeNull()
  expect(before.households).toEqual([
    {
      household: atico.household,
      name: 'Ático',
      members: [{ person: 'ana', name: 'Ana' }],
    },
    {
      household: sala.household,
      name: 'Sala',
      members: [
        { person: 'ana', name: 'Ana' },
        { person: 'caio', name: 'Caio' },
      ],
    },
  ])

  await fixture.ok(
    recommendSession({ attendees: [], household: sala.household }),
    {},
    ana.as,
  )
  expect((await fixture.ok(attendeeOptions, {}, ana.as)).lastHousehold).toBe(
    sala.household,
  )
})

test('a Session takes whom she follows, and nobody she cannot see', async () => {
  const fixture = useFixture()
  const { ana } = await circle(fixture)

  expect(
    await codeOf(
      fixture.run(recommendSession({ attendees: ['ana', 'beto'] }), {}, ana.as),
    ),
  ).toBe('ok')
  expect(
    await codeOf(
      fixture.run(recommendSession({ attendees: ['ana', 'dora'] }), {}, ana.as),
    ),
  ).toBe('unknown_person')
})

test('a member of her Casa with a Conta of her own is a Presente', async () => {
  const fixture = useFixture()
  const { ana } = await circle(fixture)
  // A Casa from before the Contas split: Dora, whom Ana neither keeps nor
  // follows, is in it.
  const casa = await fixture.ok(createHousehold({ name: 'Casa' }), {}, ana.as)
  fixture.docs.write(
    `households/${casa.household}.md`,
    fixture.docs
      .read(`households/${casa.household}.md`)
      .replace(/^members:.*(\n\s*- .*)*/m, 'members: [ana, dora]'),
  )

  const options = await fixture.ok(attendeeOptions, {}, ana.as)
  expect(slugs(options.households[0]?.members ?? [])).toEqual(['ana', 'dora'])
  expect(slugs(options.others)).not.toContain('dora')
  expect(
    await codeOf(
      fixture.run(recommendSession({ attendees: ['ana', 'dora'] }), {}, ana.as),
    ),
  ).toBe('ok')
})

test('a Dono with no Conta sees the fixture as before', async () => {
  const fixture = useFixture()

  const options = await fixture.ok(attendeeOptions, {}, { owner: 'bruno' })

  expect(options.owner).toEqual({ person: 'bruno', name: 'Bruno' })
  expect(options.households.map((h) => h.household)).toEqual(['casa-do-bruno'])
  expect(slugs(options.households[0]?.members ?? [])).toEqual([
    'bruno',
    'iara',
    'teo',
  ])
  expect(slugs(options.others)).toEqual(['iara', 'quim', 'rosa', 'teo', 'vera'])
})
