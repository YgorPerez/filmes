import { expect, test, describe } from 'vite-plus/test'
import {
  recommendSession,
  recordFeedback,
  castVotes,
  editSessionRequest,
  sessionRequestEditDraft,
  type RecommendSessionRequest,
  type SessionRecommendation,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'
import { RECORDINGS } from '../sources/support.ts'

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
