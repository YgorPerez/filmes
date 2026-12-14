import { Effect } from 'effect'
import { expect, test, describe } from 'vite-plus/test'
import {
  answerBillboard,
  billboard,
  currentVersion,
  readSession,
  recommendSession,
  sessionAsksRequest,
  shownFilms,
  yamlToJson,
  attendeeOptions,
  block,
  createHousehold,
  follow,
  personCreate,
  setProfilePublic,
  editSessionAttendees,
  listSessions,
  personVeto,
  recordedFeedback,
  recordFeedback,
  castVotes,
  editSessionRequest,
  sessionRequestEditDraft,
  type RecommendSessionRequest,
  type SessionRecommendation,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { AUTHOR, signUp } from '../data/accounts.ts'
import { RECORDINGS } from '../sources/support.ts'

// Ask request

// Nada agradou? (#549, map #454): after two consecutive versions in which
// every film on the screen was Trocado or Já vi, the request is wrong, and
// the next Cartaz asks for a new one (`askRequest`) above the list.

/** The current version's screen and number. */
const screenOf = (fixture: Fixture, id: string) =>
  fixture.ok(
    Effect.gen(function* () {
      const version = currentVersion((yield* readSession(id)).frontmatter)
      return {
        screen: shownFilms(version),
        number: String(yamlToJson(version.get('version') ?? null)),
      }
    }),
  )

/** Marks each film of the current screen (`marks(film index)`), pastes the
 * Cartaz back and redoes the Session with what it keeps. */
const answerAndRedo = async (
  fixture: Fixture,
  id: string,
  marks: (index: number) => string | null,
) => {
  const { screen, number } = await screenOf(fixture, id)
  const lines = screen.flatMap((film, index) => {
    const mark = marks(index)
    return mark === null ? [] : [`${film.position} ${film.id} · ${mark}`]
  })
  const reply = await fixture.ok(
    answerBillboard({
      session: id,
      text: [`#cartaz ${id} v${number}`, ...lines, ''].join('\n'),
    }),
  )
  await fixture.ok(
    recommendSession({ attendees: ['dono'], session: id, keep: reply.keep }),
  )
}

const asks = async (fixture: Fixture, id: string) => ({
  engine: await fixture.ok(sessionAsksRequest(id)),
  cartaz: (await fixture.ok(billboard({ session: id }))).billboard.askRequest,
})

const open = async (fixture: Fixture) =>
  (
    await fixture.ok(
      recommendSession({
        attendees: ['dono'],
        count: 3,
        request: 'algo bom',
      }),
    )
  ).session.id

test('two versions all Trocado or Já vi ask for a new request on the third', async () => {
  const fixture = useFixture()
  const id = await open(fixture)

  // v1: two Trocados and a Já vi.
  await answerAndRedo(fixture, id, (i) => (i === 0 ? 'já vi: dono' : 'trocar'))
  expect((await asks(fixture, id)).engine).toBe(false)
  expect((await asks(fixture, id)).cartaz).toBeUndefined()

  // v2: everything Trocado.
  await answerAndRedo(fixture, id, () => 'trocar')
  const third = await asks(fixture, id)
  expect(third.engine).toBe(true)
  expect(third.cartaz?.presets.length).toBeGreaterThan(0)
})

test('a version that kept a film does not count', async () => {
  const fixture = useFixture()
  const id = await open(fixture)

  await answerAndRedo(fixture, id, () => 'trocar')
  // v2 keeps its first film.
  await answerAndRedo(fixture, id, (i) => (i === 0 ? null : 'trocar'))

  expect(await asks(fixture, id)).toEqual({
    engine: false,
    cartaz: undefined,
  })
})

test('"outras opções" (the whole screen in swap) counts as all Trocado', async () => {
  const fixture = useFixture()
  const id = await open(fixture)
  for (let round = 0; round < 2; round++) {
    const { screen } = await screenOf(fixture, id)
    await fixture.ok(
      recommendSession({
        attendees: ['dono'],
        session: id,
        swap: screen.map((film) => film.id),
      }),
    )
  }

  expect((await asks(fixture, id)).engine).toBe(true)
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

// Edit attendees

test('editing the Presentes refills the place of a film vetoed by the newcomer', async () => {
  const fixture = useFixture()
  const owner = { owner: 'bruno' }
  const first = await fixture.ok(
    recommendSession({ attendees: ['bruno'], count: 3, request: 'até 2h' }),
    undefined,
    owner,
  )
  const [vetoed, kept, alsoKept] = first.films
  const id = first.session.id
  await fixture.ok(
    personVeto({ person: 'iara', target: vetoed!.id, text: 'não vejo este' }),
  )

  const outsider = await fixture.run(
    editSessionAttendees(id, ['bruno', 'iara']),
    undefined,
    { owner: 'vera' },
  )
  expect(outsider.output).toMatchObject({ error: { code: 'invalid_usage' } })

  const edited = await fixture.ok(
    editSessionAttendees(id, ['bruno', 'iara']),
    undefined,
    owner,
  )

  expect(edited.session).toMatchObject({ id, version: 2 })
  expect(edited.attendees).toEqual(['bruno', 'iara'])
  expect(edited.kept).toEqual([kept!.id, alsoKept!.id])
  expect(edited.films).toMatchObject([
    { position: 1, new: true },
    { position: 2, id: kept!.id },
    { position: 3, id: alsoKept!.id },
  ])
  expect(edited.dropped).toMatchObject([
    { position: 1, id: vetoed!.id, cause: 'veto', person: 'iara' },
  ])
  const { sessions } = await fixture.ok(listSessions)
  expect(sessions.find((s) => s.id === id)).toMatchObject({
    request: 'até 2h',
    attendees: ['bruno', 'iara'],
  })
})

test('correcting Feedback replaces a departed Presente with a newcomer', async () => {
  const fixture = useFixture()
  const owner = { owner: 'bruno' }
  const first = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'iara'], count: 3 }),
    undefined,
    owner,
  )
  const session = first.session.id
  const film = first.films[0]!.id
  await fixture.ok(
    recordFeedback({ session, film, ratings: ['bruno=4', 'iara=2'] }),
    undefined,
    owner,
  )
  const correction = recordFeedback({
    session,
    film,
    correct: true,
    attendees: ['bruno', 'teo'],
    ratings: ['bruno=4', 'teo=5'],
  })

  const outsider = await fixture.run(correction, undefined, { owner: 'vera' })
  expect(outsider.output).toMatchObject({ error: { code: 'invalid_usage' } })
  await fixture.ok(correction, undefined, owner)

  const { sessions } = await fixture.ok(listSessions)
  expect(sessions.find((s) => s.id === session)).toMatchObject({
    attendees: ['bruno', 'teo'],
    open: false,
  })
  expect(await fixture.ok(recordedFeedback(session))).toMatchObject({
    chosen: film,
    reactions: [
      { person: 'bruno', rating: 8 },
      { person: 'teo', rating: 10 },
    ],
  })
})

// Edit request

// Editing an open Session's request and Restrições (#372, map #369): the
// app's form replaces the request of the current version, and saving is a
// refazer with Mantidos (every film on the screen is kept where it still
// passes). No Python twin.

const ESCREVER_CARTAS = 'tt9006701'

const plain = <A>(value: A): A => JSON.parse(JSON.stringify(value)) as A

const editRequestOpen = async (
  fixture: Fixture,
  request: RecommendSessionRequest,
): Promise<SessionRecommendation> =>
  plain(await fixture.ok(recommendSession(request)))

/** "dono" is Bruno in the fixture: he edits. */
const AS_DONO = { owner: 'bruno' }

const ids = (out: SessionRecommendation) => out.films.map((f) => f.id)

describe('editSessionRequest', () => {
  test('a new Restrição drops the kept film that breaks it and the place refills', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, {
      attendees: ['dono'],
      count: 7,
    })
    // Sal e Ferrugem, among the seven, runs 1h57.
    const f = first.films
    const at = f.findIndex((g) => g.id === 'tt9000105')
    expect(f[at]!.runtimeMinutes).toBeGreaterThan(110)
    expect(f[0]!.runtimeMinutes).toBeLessThanOrEqual(110)

    const edited = plain(
      await fixture.ok(
        editSessionRequest(first.session.id, { moods: [], maxDuration: 110 }),
        undefined,
        AS_DONO,
      ),
    )

    expect(edited.session.version).toBe(2)
    expect(edited.films).toHaveLength(7)
    expect(edited.kept).toContain(f[0]!.id)
    expect(edited.kept).not.toContain(f[at]!.id)
    expect(edited.dropped).toContainEqual(
      expect.objectContaining({ id: f[at]!.id, cause: 'constraint' }),
    )
    expect(edited.films[at]).toMatchObject({ new: true, position: at + 1 })
    expect(edited.films[0]).toMatchObject({ id: f[0]!.id, new: false })
    expect(edited.warnings.filter((w) => w.startsWith('--manter'))).toEqual([])
  })

  test('the films that still pass keep their numbers', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, {
      attendees: ['dono'],
      request: 'algo',
    })

    const edited = plain(
      await fixture.ok(
        editSessionRequest(first.session.id, {
          moods: [],
          request: 'algo bom',
        }),
        undefined,
        AS_DONO,
      ),
    )

    expect(ids(edited)).toEqual(ids(first))
    expect(edited.films.every((film) => !film.new)).toBe(true)
  })

  test('a kept film with yes Votos keeps its number', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, {
      attendees: ['dono', 'iara'],
    })
    await fixture.ok(
      castVotes({
        session: first.session.id,
        person: 'iara',
        version: 1,
        votes: [{ film: first.films[3]!.id, vote: 'yes' }],
      }),
    )

    const edited = plain(
      await fixture.ok(
        editSessionRequest(first.session.id, { moods: [], request: 'algo' }),
        undefined,
        AS_DONO,
      ),
    )

    expect(ids(edited)).toEqual(ids(first))
  })

  test('an edit of a version that is no longer the current one refuses', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, { attendees: ['dono'] })
    await editRequestOpen(fixture, {
      attendees: ['dono'],
      session: first.session.id,
      swap: [first.films[0]!.id],
    })

    const out = await fixture.run(
      editSessionRequest(first.session.id, {
        moods: [],
        maxDuration: 110,
        version: 1,
      }),
      undefined,
      AS_DONO,
    )

    expect(out.output).toMatchObject({
      error: {
        code: 'invalid_usage',
        message: 'a Sessão mudou; tente de novo',
      },
    })
  })

  test('a new Clima replaces the list', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, {
      attendees: ['vera'],
      count: 10,
    })

    const edited = plain(
      await fixture.ok(
        editSessionRequest(first.session.id, { moods: ['leve'] }),
        undefined,
        { owner: 'vera' },
      ),
    )

    expect(edited.kept).toEqual([])
    expect(edited.moods).toEqual(['leve'])
    const left = ids(first).filter((id) => !ids(edited).includes(id))
    expect(left.length).toBeGreaterThan(0)
    expect(edited.dropped?.map((film) => film.id).toSorted()).toEqual(
      left.toSorted(),
    )
    expect(edited.warnings.filter((w) => w.startsWith('--manter'))).toEqual([])
  })

  test('a Restrição the Session inherits is removed when the edit leaves it out', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, {
      attendees: ['dono'],
      count: 10,
      similar: [ESCREVER_CARTAS],
      withPeople: ['Q9000001'],
      seriesOrder: 'all',
    })
    expect(first.constraints['similar']).toBeDefined()
    expect(first.constraints['with_person']).toBeDefined()

    const edited = plain(
      await fixture.ok(
        editSessionRequest(first.session.id, { moods: [] }),
        undefined,
        AS_DONO,
      ),
    )

    expect(edited.constraints['similar']).toBeUndefined()
    expect(edited.constraints['with_person']).toBeUndefined()
    expect(edited.constraints['series_order']?.['mode']).toBe('previous')
  })

  test('a told Session refuses', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, { attendees: ['dono'] })
    await fixture.ok(recordFeedback({ session: first.session.id, film: null }))

    const out = await fixture.run(
      editSessionRequest(first.session.id, { moods: [], maxDuration: 110 }),
      undefined,
      AS_DONO,
    )

    expect(out.exitCode).not.toBe(0)
    expect(out.output).toMatchObject({ error: { code: 'closed_session' } })
  })

  test('an edit with no Dono logged in refuses', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, { attendees: ['dono'] })

    const out = await fixture.run(
      editSessionRequest(first.session.id, { moods: [], maxDuration: 110 }),
    )

    expect(out.output).toMatchObject({
      error: {
        code: 'invalid_usage',
        message: 'Só um Dono entre os Presentes pode editar a Sessão.',
      },
    })
  })

  test('a Dono who is not among the Presentes cannot edit', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, { attendees: ['iara'] })

    const out = await fixture.run(
      editSessionRequest(first.session.id, { moods: [], maxDuration: 110 }),
      {},
      { owner: 'bruno' },
    )

    expect(out.output).toMatchObject({ error: { code: 'invalid_usage' } })
  })

  test('the draft is the current request, with the inherited Restrições', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, {
      attendees: ['dono'],
      count: 10,
      request: 'algo bom',
      moods: ['leve'],
      maxDuration: 130,
      minDuration: 80,
      noSlow: true,
      minRating: 7,
      minVotes: 1000,
      noViolence: true,
      tags: ['enemies to lovers'],
      similar: [ESCREVER_CARTAS],
      seriesOrder: 'all',
    })

    const draft = await fixture.ok(sessionRequestEditDraft(first.session.id))

    // "dono" is Bruno in the fixture.
    expect(draft).toEqual({
      attendees: ['bruno'],
      request: 'algo bom',
      moods: ['leve'],
      count: 10,
      maxDuration: 130,
      minDuration: 80,
      noSlow: true,
      minRating: 7,
      minVotes: 1000,
      noViolence: true,
      tags: ['enemies to lovers'],
      similar: [ESCREVER_CARTAS],
      seriesOrder: 'all',
    })
  })

  test('the draft brings the Painel and the kind, which the form shows (#933)', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, {
      attendees: ['dono'],
      panel: { popularity: 4 },
    })

    const draft = await fixture.ok(sessionRequestEditDraft(first.session.id))

    expect(draft.panel).toEqual({ popularity: 4 })
    expect(draft.kind).toBeUndefined()
  })

  test('an edit with every slider back at its default clears the Painel (#933)', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, {
      attendees: ['dono'],
      panel: { popularity: 4 },
    })

    await fixture.ok(
      editSessionRequest(first.session.id, { moods: [], panel: {} }),
      undefined,
      AS_DONO,
    )

    const draft = await fixture.ok(sessionRequestEditDraft(first.session.id))
    expect(draft.panel).toBeUndefined()
  })

  test("the draft brings Com fulano's people (#649)", async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, {
      attendees: ['dono'],
      withPeople: ['Q9000001'],
    })

    const draft = await fixture.ok(sessionRequestEditDraft(first.session.id))

    expect(draft.withPeople).toEqual(['Q9000001'])
  })

  test('a Nota mínima the edit asks drops the kept films below it', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, { attendees: ['dono'] })

    const edited = plain(
      await fixture.ok(
        editSessionRequest(first.session.id, { moods: [], minRating: 8 }),
        undefined,
        AS_DONO,
      ),
    )

    // Only Obra-Prima (8,5) has a rating that high in the fixture.
    expect(edited.films.map((f) => f.title)).toEqual(['Obra-Prima'])
    expect(edited.dropped).toContainEqual(
      expect.objectContaining({
        id: first.films[0]!.id,
        cause: 'constraint',
      }),
    )
  })
})

describe('editSessionRequest with the Presentes (#548)', () => {
  test('a new group and a new request make one new version of the same Session', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, {
      attendees: ['dono'],
      count: 3,
    })

    const edited = plain(
      await fixture.ok(
        editSessionRequest(first.session.id, {
          moods: [],
          request: 'algo bom',
          attendees: ['dono', 'iara'],
        }),
        undefined,
        AS_DONO,
      ),
    )

    expect(edited.session).toMatchObject({ id: first.session.id, version: 2 })
    expect(edited.attendees).toEqual(['bruno', 'iara'])
    expect(edited.films).toHaveLength(3)
  })

  test('with no Presentes, the group stays', async () => {
    const fixture = useFixture()
    const first = await editRequestOpen(fixture, {
      attendees: ['dono', 'iara'],
      count: 3,
    })

    const edited = plain(
      await fixture.ok(
        editSessionRequest(first.session.id, { moods: [], request: 'outro' }),
        undefined,
        AS_DONO,
      ),
    )

    expect(edited.attendees).toEqual(['bruno', 'iara'])
  })
})

describe('editSessionRequest, with Só o que temos (#496)', () => {
  const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

  test('the draft carries the services, and an edit without them turns it off', async () => {
    const fixture = useFixture()
    const first = plain(
      await fixture.ok(
        recommendSession({
          attendees: ['dono'],
          count: 5,
          onlyOurs: { services: [8] },
        }),
        TMDB,
      ),
    )
    const id = first.session.id

    const draft = await fixture.ok(sessionRequestEditDraft(id))
    expect(draft.onlyOurs).toEqual({ services: [8] })

    const kept = plain(
      await fixture.ok(editSessionRequest(id, draft), TMDB, AS_DONO),
    )
    expect(kept.constraints['only_ours']).toMatchObject({ services: [8] })

    const edited = plain(
      await fixture.ok(editSessionRequest(id, { moods: [] }), TMDB, AS_DONO),
    )
    expect(edited.constraints['only_ours']).toBeUndefined()
  })
})

describe('editSessionRequest, with the list filters (#988)', () => {
  test('the draft carries them, and an edit without them drops them', async () => {
    const fixture = useFixture()
    const filters = {
      include: { genres: ['Drama'] },
      exclude: { people: ['Q9000001'] },
    }
    const first = await editRequestOpen(fixture, {
      attendees: ['dono'],
      count: 5,
      filters,
    })
    const id = first.session.id

    const draft = await fixture.ok(sessionRequestEditDraft(id))
    expect(draft.filters).toEqual(filters)

    const kept = plain(
      await fixture.ok(editSessionRequest(id, draft), {}, AS_DONO),
    )
    expect(kept.constraints['list_filters']).toMatchObject(filters)

    const edited = plain(
      await fixture.ok(editSessionRequest(id, { moods: [] }), {}, AS_DONO),
    )
    expect(edited.constraints['list_filters']).toBeUndefined()
  })
})
