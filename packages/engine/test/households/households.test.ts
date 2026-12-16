import { join } from 'node:path'
import { describe, expect, test, vi } from 'vite-plus/test'
import {
  addToCollection,
  deleteHousehold,
  editSessionRequest,
  householdCollection,
  recommendSession,
  removeFromCollection,
  sessionRequestEditDraft,
  type RecommendSessionRequest,
  addToHouseholdList,
  billboard,
  householdSeen,
  recordSeenBatch,
  type Recommendation,
  readHousehold,
  setHouseholdServices,
  streamingServices,
  householdProgress,
  markEpisodes,
  markHouseholdEpisodes,
  progress,
  recordFeedback,
  unmarkHouseholdEpisodes,
  addHouseholdMember,
  type DebridService,
  type EngineServices,
  type Run,
  createHousehold,
  readHouseholdDebrid,
  removeHouseholdDebrid,
  setHouseholdDebrid,
  listHouseholds,
  removeHouseholdMember,
  renameHousehold,
  editSessionAttendees,
  listSessions,
  sessionRedoRequest,
  setHouseholdDefaults,
  signIn,
  dueNotifications,
  householdArrivals,
  importImdb,
  removeFromHouseholdList,
  personSeen,
  personView,
  recommend,
  showEpisodes,
  unmarkEpisode,
  unmarkEpisodes,
  makeEngine,
  type TraktConnection,
  personState,
  billboardModel,
  pairTv,
  signInDevice,
  signOutDevice,
  setHouseholdLogin,
  signInHousehold,
  sharedProfiles,
  sharedGroup,
  sharedShelves,
  revokeTv,
  tvDebrid,
  householdTvs,
  tvProfiles,
  setProfilePin,
  unlockProfile,
  tvPosition,
  playbackPosition,
  tvShelves,
  tvSession,
  tvTonight,
  tvWatched,
  sessionTonight,
  audioProfileSet,
  DEFAULT_AUDIO_PROFILE,
} from '../../src/index.ts'
import { useFixture, type Fixture, FIXTURE_TODAY, ROOT } from '../fixture.ts'
import { RECORDINGS, recordingsCopy } from '../sources/support.ts'
import { type Effect } from 'effect'
import { DatabaseSync } from 'node:sqlite'
import { writeFileSync } from 'node:fs'
import { engineRecommendation, titles } from '../recommendation/support.ts'

const AS_BRUNO = { owner: 'bruno' }
const AS_VERA = { owner: 'vera' }
const CASA = 'casa-do-bruno'
const casa = { household: CASA }

async function signUp(f: Fixture, sub: string, name: string) {
  const email = sub + '@example.org'
  const result = await f.ok(signIn({ sub, email, name }))
  if (result.kind !== 'account') throw new Error('no account')
  return { account: result.account, owner: result.login.person }
}

async function errorOf(outcome: ReturnType<Fixture['run']>) {
  const result = await outcome
  expect(result.exitCode).not.toBe(0)
  return result.exitCode === 0 ? null : result.output.error
}

describe('collection', () => {
  const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

  const NO_TMDB = { FILMES_TMDB_CHAVE: undefined }

  // Coleção da Casa (#656): the films a Casa owns on disc or as a file, and
  // Só o que temos passing them even with no offer in Brazil. Recorded TMDB
  // offers (tests/fixture/gravacoes/tmdb): As Horas Lentas is on Netflix;
  // Sal e Ferrugem and Noite de Estreia have no Brazilian offer.

  const SAL = 'tt9000105'
  // Noite de Estreia, no offer in Brazil

  const add = (fixture: Fixture, film: string, format: 'disc' | 'file') =>
    fixture.ok(
      addToCollection({ household: CASA, film, format }),
      undefined,
      AS_BRUNO,
    )

  describe('the Coleção', () => {
    test('removing the last film takes the file out', async () => {
      const fixture = useFixture()
      await add(fixture, SAL, 'disc')

      const out = await fixture.ok(
        removeFromCollection({ household: CASA, film: SAL }),
        undefined,
        AS_BRUNO,
      )

      expect(out.films).toEqual([])
      expect(
        fixture.docs.exists(join('household-collections', `${CASA}.json`)),
      ).toBe(false)
    })

    test('to a Dono outside the Casa it does not exist', async () => {
      const fixture = useFixture()
      expect(
        await errorOf(
          fixture.run(householdCollection(casa), undefined, AS_VERA),
        ),
      ).toMatchObject({
        code: 'unknown_household',
      })
      expect(
        await errorOf(
          fixture.run(
            addToCollection({ household: CASA, film: SAL, format: 'disc' }),
            undefined,
            AS_VERA,
          ),
        ),
      ).toMatchObject({ code: 'unknown_household' })
    })

    test('goes with the Casa when it is deleted', async () => {
      const fixture = useFixture()
      await add(fixture, SAL, 'disc')

      await fixture.ok(deleteHousehold(casa), undefined, AS_BRUNO)

      expect(
        fixture.docs.exists(join('household-collections', `${CASA}.json`)),
      ).toBe(false)
    })
  })

  describe('Só o que temos with the Coleção', () => {
    const open = (
      fixture: Fixture,
      request: RecommendSessionRequest,
      vars: Record<string, string | undefined> = TMDB,
    ) =>
      fixture.ok(recommendSession({ count: 100, ...request }), vars, AS_BRUNO)

    test('"só o que temos" in a Casa with only a Coleção, and Editar o pedido keeps it', async () => {
      const fixture = useFixture()
      await add(fixture, SAL, 'disc')
      const opened = await open(fixture, {
        attendees: [],
        household: CASA,
        onlyOurs: {},
        count: 5,
      })
      expect(opened.films.map((f) => f.title)).toEqual(['Sal & Ferrugem'])
      const id = opened.session.id

      const draft = await fixture.ok(sessionRequestEditDraft(id))
      expect(draft.onlyOurs).toEqual({ services: [], household: CASA })
      const kept = await fixture.ok(
        editSessionRequest(id, draft),
        TMDB,
        AS_BRUNO,
      )
      expect(kept.films.map((f) => f.title)).toEqual(['Sal & Ferrugem'])
    })
  })

  // Household list

  // The Lista da Casa (#502): any member of the Casa puts a film on it or
  // takes it off, and in a Session of that Casa each film on it gets a bonus
  // on the Regra's score and the line "na lista da Casa (X pôs)", which is
  // not a Fato and changes nobody's utility.

  const JARDIM = 'tt9000301'

  const PIADA = 'tt9005602'

  const householdListAdd = (fixture: Fixture, film: string, person?: string) =>
    fixture.ok(
      addToHouseholdList({
        household: CASA,
        film,
        ...(person !== undefined && { person }),
      }),
      undefined,
      AS_BRUNO,
    )

  const lineOf = (out: Recommendation, id: string) =>
    out.films
      .find((f) => f.id === id)
      ?.filmLines.find((l) => l.text.startsWith('na lista da Casa'))

  test('the Session records its Casa, its redo keeps it, and the Cartaz says the line', async () => {
    const fixture = useFixture()
    await householdListAdd(fixture, JARDIM, 'iara')
    const opened = await fixture.ok(
      recommendSession({
        attendees: ['bruno', 'iara'],
        count: 100,
        household: CASA,
        // Bruno has seen Jardim Suspenso; off, it stays and the redo keeps it off (#996).
        unseen: false,
      }),
    )
    const file = opened.session.file
    expect(fixture.docs.read(file)).toContain(`household: ${CASA}\n`)
    expect(fixture.docs.read(file)).toContain(
      'household_list: na lista da Casa (Iara pôs)',
    )

    const redone = await fixture.ok(
      recommendSession({
        attendees: ['bruno', 'iara'],
        count: 100,
        session: opened.session.id,
      }),
    )
    expect(lineOf(redone, JARDIM)?.text).toBe('na lista da Casa (Iara pôs)')

    const cartaz = await fixture.ok(billboard({ session: opened.session.id }))
    expect(cartaz.billboard.household).toBe(CASA)
    const card = cartaz.billboard.films.find((f) => f.id === JARDIM)
    expect(card?.householdList).toBe('na lista da Casa (Iara pôs)')
  })

  test('the Queremos ver search learns which members saw each film, and when', async () => {
    const fixture = useFixture()
    for (const person of ['teo', 'iara'])
      await fixture.ok(
        recordSeenBatch({ person, films: [{ film: PIADA }] }),
        undefined,
        AS_BRUNO,
      )

    const seen = await fixture.ok(
      householdSeen({ household: CASA, films: [PIADA, JARDIM, 'tt9000903'] }),
      undefined,
      AS_BRUNO,
    )

    // In the Casa's order; Bruno rated Jardim Suspenso in the fixture, and
    // nobody saw tt9000903.
    expect(seen.members).toEqual(['bruno', 'iara', 'teo'])
    expect(seen.films).toEqual({
      [PIADA]: [
        { person: 'iara', name: 'Iara', date: '2026-11-20' },
        { person: 'teo', name: 'Teo', date: '2026-11-20' },
      ],
      [JARDIM]: [{ person: 'bruno', name: 'Bruno', date: '2024-05-05' }],
    })
    expect(
      await errorOf(
        fixture.run(
          householdSeen({ household: CASA, films: [PIADA] }),
          undefined,
          { owner: 'vera' },
        ),
      ),
    ).toMatchObject({ code: 'unknown_household' })
  })

  test('without TMDB there is no list, and the request warns', async () => {
    const fixture = useFixture()
    const out = await fixture.ok(streamingServices, NO_TMDB, AS_BRUNO)
    expect(out.services).toBeNull()
    expect(out.attributions).toEqual([])
    expect(out.warnings).toHaveLength(1)
    expect(out.warnings[0]).toContain('TMDB')
  })

  test('refuses a provider id that is no service of Brazil, and writes nothing', async () => {
    const fixture = useFixture()
    expect(
      await errorOf(
        fixture.run(
          setHouseholdServices({
            household: CASA,
            services: [8, 9999],
          }),
          TMDB,
          AS_BRUNO,
        ),
      ),
    ).toEqual({
      code: 'invalid_usage',
      message: 'nenhum Serviço 9999 no Brasil',
      reason: 'unknown_service',
    })
    expect(
      (await fixture.ok(readHousehold(casa), undefined, AS_BRUNO)).services,
    ).toEqual([])
  })

  // Household progress

  // The Progresso da Casa (#526): where a Casa stopped in each Série de TV.
  // A show Sessão with every member advances it; one with a member missing
  // does not. Marking "pela Casa" advances it and marks the episodes in each
  // member's own history too, and its undo takes both back.

  // Vila Serena: T1E1 tt9050711, T1E2 tt9050712, T2E1 tt9050713,
  // T2E2 tt9050714, T3E1 tt9050715, special T0E1 tt9050716.
  const VILA = 'tt9050701'

  const night = async (fixture: Fixture, attendees: string[], upTo: string) => {
    const opened = await fixture.ok(
      recommendSession({ attendees, count: 2, kind: 'show' }),
    )
    const id = opened.session.id
    await fixture.ok(recordFeedback({ session: id, film: VILA, upTo }))
    return id
  }

  const progressOfCasa = (fixture: Fixture) =>
    fixture.ok(householdProgress(casa), undefined, AS_BRUNO)

  const nextOf = async (fixture: Fixture, person: string) =>
    (await fixture.ok(progress({ person }))).shows.find((s) => s.show === VILA)
      ?.next.code

  test('a Sessão with a member missing leaves the Casa where it was', async () => {
    const fixture = useFixture()
    await night(fixture, ['dono', 'iara'], 'tt9050712')

    expect((await progressOfCasa(fixture)).shows).toEqual([])
    expect(fixture.docs.read(`households/${CASA}.md`)).not.toContain(
      'episodes:',
    )
  })

  test('correcting the Sessão moves the Casa with it', async () => {
    const fixture = useFixture()
    const id = await night(fixture, ['dono', 'iara', 'teo'], 'tt9050713')

    await fixture.ok(
      recordFeedback({
        session: id,
        film: VILA,
        upTo: 'tt9050711',
        attendees: ['dono', 'iara', 'teo'],
        correct: true,
      }),
      undefined,
      AS_BRUNO,
    )

    expect(
      (await progressOfCasa(fixture)).shows.map((s) => s.last.code),
    ).toEqual(['T1E1'])
  })

  test('marking "pela Casa" marks every member, and the undo takes it back', async () => {
    const fixture = useFixture()
    await fixture.ok(
      markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
    )

    const marked = await fixture.ok(
      markHouseholdEpisodes({ household: CASA, show: VILA, upTo: 'tt9050713' }),
      undefined,
      AS_BRUNO,
    )

    expect(marked.marked.map((e) => e.code)).toEqual(['T1E1', 'T1E2', 'T2E1'])
    expect(marked.progress).toMatchObject({
      last: { code: 'T2E1' },
      next: { code: 'T2E2' },
      source: 'pela Casa',
      by: 'bruno',
    })
    for (const person of ['bruno', 'iara', 'teo'])
      expect(await nextOf(fixture, person)).toBe('T2E2')
    // Hers from before keeps its line; the new ones say the Casa marked them.
    const iara = fixture.docs.read('episodes/iara.md')
    expect(iara).toContain(
      'conversa com o Dono · Vila Serena (tt9050701) · T1E1',
    )
    expect(iara).toContain(
      '- 2026-11-20 · pela Casa casa-do-bruno · Vila Serena (tt9050701) · T1E2 A Maré Volta (tt9050712) · sem data\n',
    )

    const undone = await fixture.ok(
      unmarkHouseholdEpisodes({
        household: CASA,
        show: VILA,
        episodes: marked.marked.map((e) => e.episode),
      }),
      undefined,
      AS_BRUNO,
    )

    expect(undone.progress).toBeNull()
    expect((await progressOfCasa(fixture)).shows).toEqual([])
    expect(await nextOf(fixture, 'bruno')).toBeUndefined()
    // Only the Casa's lines go: hers from before stays.
    expect(await nextOf(fixture, 'iara')).toBe('T1E2')
  })
})

describe('households', () => {
  const CASA_DO_BRUNO = {
    household: CASA,
    name: 'Casa do Bruno',
    members: ['bruno', 'iara', 'teo'],
    createdBy: 'bruno',
    createdOn: '2026-11-01',
    defaults: {},
    services: [],
  }

  test('reads the fixture Casa to a Dono who is a member', async () => {
    const fixture = useFixture()
    expect(await fixture.ok(readHousehold(casa), undefined, AS_BRUNO)).toEqual(
      CASA_DO_BRUNO,
    )
  })

  test('a Dono who is not a member neither sees nor edits the Casa', async () => {
    const fixture = useFixture()
    const asVera = <A, E>(effect: Effect.Effect<A, E, EngineServices | Run>) =>
      errorOf(fixture.run(effect, undefined, AS_VERA))
    const unknown = {
      code: 'unknown_household',
      message: "nenhuma Casa 'casa-do-bruno'",
    }
    expect(await asVera(readHousehold(casa))).toEqual(unknown)
    expect(
      await asVera(renameHousehold({ household: CASA, name: 'Minha' })),
    ).toEqual(unknown)
    expect(
      await asVera(addHouseholdMember({ household: CASA, person: 'vera' })),
    ).toEqual(unknown)
    expect(await asVera(deleteHousehold(casa))).toEqual(unknown)
    expect(await fixture.ok(listHouseholds({}), undefined, AS_VERA)).toEqual({
      households: [],
    })
    expect(
      (await fixture.ok(readHousehold(casa), undefined, AS_BRUNO)).name,
    ).toBe('Casa do Bruno')
  })

  test("never gives a Casa the slug of the app's new-Casa page", async () => {
    const fixture = useFixture()
    const made = await fixture.ok(
      createHousehold({ name: 'Nova' }),
      undefined,
      AS_BRUNO,
    )
    expect(made.household).toBe('nova-2')
  })

  test('refuses a Casa without a name or with one too long', async () => {
    const fixture = useFixture()
    const reason = async (name: string) =>
      (
        await errorOf(
          fixture.run(createHousehold({ name }), undefined, AS_BRUNO),
        )
      )?.reason
    expect(await reason('   ')).toBe('name_required')
    expect(await reason('x'.repeat(61))).toBe('name_too_long')
  })

  // Defaults

  const DEFAULTS = {
    moods: ['leve'],
    noMoods: ['assustador'],
    maxDuration: 120,
    noSad: true,
    unseen: true,
  }

  const withDefaults = (fixture: Fixture) =>
    fixture.ok(
      setHouseholdDefaults({ household: CASA, defaults: DEFAULTS }),
      undefined,
      AS_BRUNO,
    )

  const sessionFile = (fixture: Fixture, id: string) =>
    fixture.docs.read(`sessions/${id}.md`)

  test('a Session opened with a Casa gets its members as Presentes, its defaults as Restrições and records it', async () => {
    const fixture = useFixture()
    await withDefaults(fixture)
    const opened = await fixture.ok(
      recommendSession({ attendees: [], household: 'Casa do Bruno', count: 3 }),
      undefined,
      AS_BRUNO,
    )
    expect(opened.attendees).toEqual(['bruno', 'iara', 'teo'])
    const id = opened.session.id
    expect(sessionFile(fixture, id)).toMatch(/\nhousehold: casa-do-bruno\n/)
    const asked = await fixture.ok(sessionRedoRequest(id), undefined, AS_BRUNO)
    expect(asked).toMatchObject({
      moods: ['leve'],
      noMoods: ['assustador'],
      maxDuration: 120,
      noSad: true,
      // "Só filmes que ninguém viu" is on by default and goes unstored (#996).
    })
    const { sessions } = await fixture.ok(listSessions, undefined, AS_BRUNO)
    expect(sessions.find((s) => s.id === id)?.household).toEqual({
      household: CASA,
      name: 'Casa do Bruno',
      deleted: false,
    })

    // Editing the Presentes keeps the Casa.
    await fixture.ok(
      editSessionAttendees(id, ['bruno', 'iara']),
      undefined,
      AS_BRUNO,
    )
    expect(sessionFile(fixture, id)).toMatch(/\nhousehold: casa-do-bruno\n/)
  })

  test('a Session without a Casa has none on its summary', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['bruno'], count: 3 }),
      undefined,
      AS_BRUNO,
    )
    const { sessions } = await fixture.ok(listSessions, undefined, AS_BRUNO)
    expect(
      sessions.find((s) => s.id === opened.session.id)?.household,
    ).toBeNull()
    expect(sessionFile(fixture, opened.session.id)).not.toContain('household')
  })

  test('refuses Casa defaults with a slider the Painel lacks or a step out of 1 to 5', async () => {
    const fixture = useFixture()
    for (const panel of [{ colour: 2 }, { tone: 7 }]) {
      const refused = await fixture.run(
        setHouseholdDefaults({
          household: CASA,
          defaults: { panel: panel as never },
        }),
        undefined,
        AS_BRUNO,
      )
      expect(refused.output).toMatchObject({ error: { code: 'invalid_usage' } })
    }
  })

  /** The rows of the derived `follows` table, as `follower>followed since`. */
  const followRows = (fixture: Fixture) => {
    const db = new DatabaseSync(fixture.database, { readOnly: true })
    try {
      return db
        .prepare(
          'SELECT follower, followed, since FROM follows ORDER BY follower, followed',
        )
        .all()
        .map(
          (row) =>
            `${String(row['follower'])}>${String(row['followed'])} ${String(row['since'])}`,
        )
    } finally {
      db.close()
    }
  }

  test('adding a member twice changes nothing, and leaving keeps the follows', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await fixture.ok(
      createHousehold({ name: 'Casa da Ana', members: ['ana'] }),
      {},
      AS_BRUNO,
    )
    await fixture.ok(
      addHouseholdMember({ household: 'casa-da-ana', person: 'beto' }),
      {},
      AS_BRUNO,
    )
    const both = [`ana>beto ${FIXTURE_TODAY}`, `beto>ana ${FIXTURE_TODAY}`]
    expect(followRows(fixture)).toEqual(both)
    const anaFile = fixture.docs.read('follows/ana.md')

    await fixture.ok(
      addHouseholdMember({ household: 'casa-da-ana', person: 'beto' }),
      { FILMES_HOJE: '2026-11-25' },
      AS_BRUNO,
    )
    expect(fixture.docs.read('follows/ana.md')).toBe(anaFile)
    expect(followRows(fixture)).toEqual(both)

    await fixture.ok(
      removeHouseholdMember({ household: 'casa-da-ana', person: 'beto' }),
      {},
      AS_BRUNO,
    )
    expect(followRows(fixture)).toEqual(both)
  })

  // Arrivals

  // The Chegou page's read (#1176, map #1173): what the daily check (#657)
  // recorded as arrived on the Serviços of the Dono's Casas, by day, and the
  // Lista da Casa in that check.

  const AUTHOR = { name: 'Dono', email: 'dono@example.org' }

  const SAL = 'tt9000105'

  const provider = (id: number, name: string) => ({
    logo_path: `/${id}.jpg`,
    provider_id: id,
    provider_name: name,
    display_priority: id,
  })

  /** Casa do Bruno (Bruno, Iara, Teo) with Netflix, and Sal e Ferrugem
   * only for rent on the 20th and on Netflix from the 28th. */
  const setUp = async (fixture: Fixture) => {
    const recordings = recordingsCopy(fixture)
    const tmdb = (date: string) => ({
      FILMES_TMDB_CHAVE: 'x',
      FILMES_GRAVACOES: recordings,
      FILMES_HOJE: date,
    })
    const offers = (kind: 'rent' | 'flatrate') =>
      writeFileSync(
        join(recordings, 'tmdb', 'provedores-9105-BR.json'),
        JSON.stringify({
          id: 9105,
          results: { BR: { [kind]: [provider(8, 'Netflix')] } },
        }),
      )
    offers('rent')
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [8] }),
      tmdb('2026-11-20'),
      AS_BRUNO,
    )
    /** The first check on the 20th, the arrival on the 28th. */
    const arrive = async () => {
      await fixture.ok(dueNotifications('arrival'), tmdb('2026-11-20'))
      offers('flatrate')
      return fixture.ok(dueNotifications('arrival'), tmdb('2026-11-28'))
    }
    const page = (owner: string, input = {}) =>
      fixture.ok(householdArrivals(input), tmdb('2026-11-29'), { owner })
    return { tmdb, arrive, page }
  }

  const onWatchlist = (fixture: Fixture, person: string, film: string) =>
    fixture.ok(
      importImdb({
        person,
        original: 'WATCHLIST.csv',
        content: new TextEncoder().encode(
          `Position,Const,Created,Title\n1,${film},2026-10-01,Filme\n`,
        ),
        author: AUTHOR,
      }),
    )

  describe('the Chegou page', () => {
    test('before anything arrives the page is empty and says what the Dono has', async () => {
      const fixture = useFixture()
      const { tmdb, page } = await setUp(fixture)
      await onWatchlist(fixture, 'iara', SAL)

      expect(await page('bruno')).toEqual({
        items: [],
        next: null,
        households: 1,
        withServices: 1,
      })
      await fixture.ok(
        setHouseholdServices({ household: CASA, services: [] }),
        tmdb('2026-11-29'),
        AS_BRUNO,
      )
      expect((await page('bruno')).withServices).toBe(0)
    })
  })

  describe('what leaves the Chegou page', () => {
    test('a film nobody wants any more, or on a service the Casa dropped, leaves the page', async () => {
      const fixture = useFixture()
      const { tmdb, arrive, page } = await setUp(fixture)
      await fixture.ok(
        addToHouseholdList({ household: CASA, film: SAL }),
        {},
        AS_BRUNO,
      )
      await arrive()
      expect((await page('bruno')).items).toHaveLength(1)

      await fixture.ok(
        setHouseholdServices({ household: CASA, services: [307] }),
        tmdb('2026-11-29'),
        AS_BRUNO,
      )
      expect((await page('bruno')).items).toEqual([])
      await fixture.ok(
        setHouseholdServices({ household: CASA, services: [307, 8] }),
        tmdb('2026-11-29'),
        AS_BRUNO,
      )
      expect((await page('bruno')).items).toHaveLength(1)

      await fixture.ok(
        removeFromHouseholdList({ household: CASA, film: SAL }),
        {},
        AS_BRUNO,
      )
      expect((await page('bruno')).items).toEqual([])
    })

    test('a Casa the Dono is not in is not read', async () => {
      const fixture = useFixture()
      const { arrive, page, tmdb } = await setUp(fixture)
      await onWatchlist(fixture, 'iara', SAL)
      await arrive()

      const outcome = await fixture.run(
        householdArrivals({ household: 'casa-de-ninguem' }),
        tmdb('2026-11-29'),
        AS_BRUNO,
      )

      expect(outcome.exitCode).not.toBe(0)
      expect((await page('bruno', casa)).items).toHaveLength(1)
    })
  })

  describe('the Lista da Casa in the daily check', () => {
    test('a film on Queremos ver that arrives gives the Aviso, saying it is the Casa list', async () => {
      const fixture = useFixture()
      const { arrive } = await setUp(fixture)
      await fixture.ok(
        addToHouseholdList({ household: CASA, film: SAL }),
        {},
        AS_BRUNO,
      )

      const due = await arrive()

      expect(Object.fromEntries(due.map((n) => [n.person, n.body]))).toEqual({
        bruno: 'Está na lista da Casa',
        iara: 'Está na lista da Casa',
        teo: 'Está na lista da Casa',
      })
    })
  })
})

// The Casa's debrid service and key (#1812): encrypted, write-only, out of the export, and gone with the Casa.
const DEBRID_KEY = 'fake-debrid-key-for-tests'
const debrid = (service: DebridService, key = DEBRID_KEY) =>
  setHouseholdDebrid({ household: CASA, service, key })
const DEBRID_ENV = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }
const readDebrid = (fixture: Fixture) =>
  fixture.ok(readHouseholdDebrid(casa), DEBRID_ENV, AS_BRUNO)

test('debrid: stores an encrypted write-only key and returns only its service and date', async () => {
  const fixture = useFixture()

  const saved = await fixture.ok(debrid('torbox'), DEBRID_ENV, AS_BRUNO)
  expect(saved).toEqual({ service: 'torbox', configuredOn: '2026-11-20' })
  expect(JSON.stringify(saved)).not.toContain(DEBRID_KEY)
  expect(await readDebrid(fixture)).toEqual(saved)
  const tv = await fixture.ok(pairTv(CASA), {}, AS_BRUNO)
  expect(await fixture.ok(tvDebrid(tv.deviceToken), DEBRID_ENV)).toEqual({
    debrid: { service: 'torbox', key: DEBRID_KEY },
  })
})

test('debrid: replaces the credential, removes it, and refuses to return the key without the encryption key', async () => {
  const fixture = useFixture()
  await fixture.ok(debrid('torbox'), DEBRID_ENV, AS_BRUNO)
  const replacement = await fixture.ok(
    debrid('real-debrid', 'another-fake-key'),
    DEBRID_ENV,
    AS_BRUNO,
  )
  expect(replacement.service).toBe('real-debrid')
  const tv = await fixture.ok(pairTv(CASA), {}, AS_BRUNO)
  expect(await fixture.ok(tvDebrid(tv.deviceToken), DEBRID_ENV)).toEqual({
    debrid: { service: 'real-debrid', key: 'another-fake-key' },
  })
  expect(
    await fixture.run(tvDebrid(tv.deviceToken), {
      FILMES_DEBRID_CHAVE: undefined,
    }),
  ).toMatchObject({
    exitCode: 2,
    output: { error: { code: 'invalid_usage' } },
  })
  await fixture.ok(removeHouseholdDebrid(casa), DEBRID_ENV, AS_BRUNO)
  expect(await readDebrid(fixture)).toBeNull()
  expect(await fixture.ok(tvDebrid(tv.deviceToken), DEBRID_ENV)).toEqual({
    debrid: null,
  })
})

test('debrid: only a Dono member can manage a credential', async () => {
  const fixture = useFixture()
  const outcome = await fixture.run(debrid('premiumize'), DEBRID_ENV, {
    owner: 'vera',
  })
  expect(outcome).toMatchObject({
    exitCode: 1,
    output: { error: { code: 'unknown_household' } },
  })
})

test('debrid: never puts the key in an error, and goes with the Casa when it is deleted', async () => {
  const fixture = useFixture()
  const refused = await fixture.run(
    debrid('not-a-service' as 'torbox'),
    DEBRID_ENV,
    AS_BRUNO,
  )
  expect(refused.exitCode).toBe(2)
  expect(JSON.stringify(refused.output)).not.toContain(DEBRID_KEY)

  await fixture.ok(debrid('alldebrid'), DEBRID_ENV, AS_BRUNO)
  await fixture.ok(deleteHousehold(casa), DEBRID_ENV, AS_BRUNO)
  const again = await fixture.ok(
    createHousehold({ name: 'Casa do Bruno' }),
    DEBRID_ENV,
    AS_BRUNO,
  )
  expect(again.household).toBe(CASA)
  expect(await readDebrid(fixture)).toBeNull()
})

describe('episodes', () => {
  const VILA = 'tt9050701'
  const person = 'iara'
  const mark = (upTo: string) => markEpisodes({ person, show: VILA, upTo })
  const single = (episode: string) =>
    markEpisodes({ person, show: VILA, episodes: [episode] })
  const next = async (f: Fixture) =>
    (await f.ok(progress({ person }))).shows.map((s) => s.next.code)

  test('one watched episode makes the show Já visto, and unseen removes it', async () => {
    const f = useFixture()
    const request = { attendees: [person], kind: 'show' as const, count: 50 }
    const ids = async () =>
      (await f.ok(recommend({ ...request, unseen: true }))).films.map(
        (f) => f.id,
      )
    expect(await ids()).toContain(VILA)

    await f.ok(single('tt9050711'))

    expect(await ids()).not.toContain(VILA)
    const out = await f.ok(recommend(request))
    const vila = out.films.find((f) => f.id === VILA)
    expect(vila?.evidence['iara']?.map((e) => e.text)).toContain('já viu')
  })

  test('three rated episodes give a derived Nota, which her own Nota of the show replaces', async () => {
    const f = useFixture()
    for (const [episode, rating] of [
      ['tt9050711', 6],
      ['tt9050712', 8],
      ['tt9050713', 9],
    ] as const)
      await f.ok(
        markEpisodes({
          person,
          show: VILA,
          episodes: [episode],
          rating,
          date: `2026-11-1${rating}`,
        }),
      )
    const ratingOf = async () =>
      (await f.ok(personView(person))).ratings?.find((r) => r.filmId === VILA)
    // The median, 8 of 10, dated at the latest episode rating.
    expect(await ratingOf()).toMatchObject({
      rating: 4,
      date: '2026-11-19',
      kind: 'rating',
    })

    await f.ok(
      personSeen({
        person,
        film: VILA,
        rating: '6/10',
        date: '2026-11-01',
      }),
    )
    expect(await ratingOf()).toMatchObject({ rating: 3, date: '2026-11-01' })
  })

  test('unmarking an episode moves progress back', async () => {
    const f = useFixture()
    await f.ok(mark('tt9050713'))
    const out = await f.ok(unmarkEpisode({ person, episode: 'tt9050713' }))
    expect(out.removed).toBe(true)
    expect(await next(f)).toEqual(['T2E1'])
  })

  test('an episode of another show is refused', async () => {
    const f = useFixture()
    const out = await f.run(single('tt9050721'))
    expect(out.exitCode).toBe(2)
  })

  test('the rebuild loads the fixture history', async () => {
    const f = useFixture()
    const shows = (await f.ok(progress({ person: 'vera' }))).shows
    expect(shows).toEqual([
      expect.objectContaining({
        show: 'tt9050703',
        next: expect.objectContaining({ code: 'T2E1', title: 'Linha Nova' }),
      }),
    ])
  })

  test("a show's episodes in watching order, specials, pilots and unnumbered left out", async () => {
    const f = useFixture()
    const out = await f.ok(showEpisodes({ show: VILA }))
    expect(out.episodes.map((e) => e.code).join(' ')).toBe(
      'T1E1 T1E2 T2E1 T2E2 T3E1',
    )
    const film = await f.run(showEpisodes({ show: 'tt0000001' }))
    expect(film.exitCode).not.toBe(0)
  })

  test('unmarking several episodes at once undoes a marking', async () => {
    const f = useFixture()
    await f.ok(single('tt9050711'))
    const marked = await f.ok(mark('tt9050714'))
    const out = await f.ok(
      unmarkEpisodes({
        person,
        episodes: marked.marked.map((e) => e.episode),
      }),
    )
    expect(out.removed).toEqual(['tt9050712', 'tt9050713', 'tt9050714'])
    expect(await next(f)).toEqual(['T1E2'])
  })

  // Trakt recordings match each POST's exact body. Unmarking takes nothing back.

  type Token = Awaited<ReturnType<TraktConnection['accessToken']>>

  const setup = (
    fixture: Fixture,
    token: (person: string) => Token = (person) =>
      person === 'iara' ? 'fixture-token' : null,
  ) => {
    const accessToken = vi.fn<TraktConnection['accessToken']>(async (person) =>
      token(person),
    )
    const engine = makeEngine(
      {
        ...fixture.vars,
        FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
      },
      { trakt: { clientId: 'fixture', accessToken } },
    )
    return { engine, accessToken }
  }

  test('without consent nothing is sent', async () => {
    const { engine, accessToken } = setup(useFixture(), () => null)
    try {
      const out = await engine.run(
        markEpisodes({ person: 'iara', show: VILA, upTo: 'tt9050712' }),
      )
      expect(out.output).not.toHaveProperty('warnings')
      expect(accessToken).toHaveBeenCalledTimes(1)
    } finally {
      await engine.dispose()
    }
  })

  // Shows

  // A Recomendação of Séries de TV (#512, map #460 decisions 4 and 5): one
  // kind per list, and the Restrições read a show by its episodes.
  //
  // The fixture's shows (LEIAME, "Séries de TV"): Vila Serena (45-minute
  // episodes), O Vale Calado (55) and Estação Norte, whose runtime the IMDb
  // does not give, with episodes of 29, 31 and 30 minutes.

  const SHOWS = ['Vila Serena', 'O Vale Calado', 'Estação Norte']

  // a Recomendação of Séries de TV:
  test('kind show returns only shows, with the Evidência for them', async () => {
    const fixture = useFixture()
    await fixture.ok(
      personState({
        person: 'bruno',
        text: 'adora Vila Serena',
        target: 'tt9050701',
        reaction: 'love',
      }),
    )

    const out = await engineRecommendation(fixture, {
      attendees: ['dono'],
      count: 10,
      kind: 'show',
    })

    expect(titles(out).toSorted()).toEqual(SHOWS.toSorted())
    const evidence = (title: string) =>
      out.films
        .find((f) => f.title === title)
        ?.evidence['bruno']?.map((e) => [e.text, e.kind])
    // A Declarado of love on a title reads as a seen one.
    expect(evidence('Vila Serena')).toEqual([['já viu', 'stated']])
    // Its creator, Leo Matos, also made Estação Norte (#509).
    expect(titles(out)[0]).toBe('Estação Norte')
    expect(evidence('Estação Norte')).toEqual([
      [
        'disse que ama Vila Serena (2019), também criada por Leo Matos',
        'stated',
      ],
      [
        'criada por Leo Matos, como 1 série a que deu nota alta: Vila Serena (2019)',
        'metadata',
      ],
    ])
  })

  test('without kind the list has only films', async () => {
    const out = await engineRecommendation(useFixture(), {
      attendees: ['dono'],
      count: 200,
    })

    expect(titles(out)).not.toContain('Vila Serena')
    expect(out.films.length).toBeGreaterThan(10)
  })

  // a Sessão of Séries de TV:
  test('the version keeps the kind, and a refazer inherits it', async () => {
    const fixture = useFixture()
    const opened = await fixture.ok(
      recommendSession({ attendees: ['dono'], count: 2, kind: 'show' }),
    )
    const id = opened.session.id
    const file = fixture.docs.read(`sessions/${id}.md`)

    const redone = await fixture.ok(
      recommendSession({ attendees: ['dono'], session: id, swap: [] }),
    )

    expect(opened.kind).toBe('show')
    expect(file).toContain('kind: show')
    expect(titles(redone).every((t) => SHOWS.includes(t))).toBe(true)
    expect(redone.kind).toBe('show')
    expect(await fixture.ok(sessionRedoRequest(id))).toMatchObject({
      kind: 'show',
    })
  })

  test('a refazer cannot change the kind: the other kind is another Sessão', async () => {
    const fixture = useFixture()
    const attendees = ['dono']
    const { session } = await fixture.ok(
      recommendSession({ attendees, count: 2 }),
    )
    const redo = recommendSession({
      attendees,
      session: session.id,
      kind: 'show',
    })
    const outcome = await fixture.run(redo)
    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage' } },
    })
  })

  async function sessionBillboard(f: Fixture, kind?: 'show') {
    const request = { attendees: ['dono'], count: 1, kind }
    const { session } = await f.ok(recommendSession(request))
    return f.ok(billboardModel({ session: session.id }))
  }

  test('only a show Cartaz says its kind (#804)', async () => {
    const f = useFixture()
    const film = await sessionBillboard(f)
    expect(film).not.toHaveProperty('kind')
    expect(film.films[0]).not.toHaveProperty('show')
    expect((await sessionBillboard(f, 'show')).kind).toBe('show')
  })
})

// Finder TV (#1810)
const member = { ...casa, person: 'iara' }
const refuses = async (outcome: Promise<{ exitCode: number }>) =>
  expect((await outcome).exitCode).not.toBe(0)

test('Finder TV: only a Dono member can pair, list or revoke, and a new Casa with the same slug inherits no TV', async () => {
  const f = useFixture()
  for (const owner of ['vera', 'iara']) {
    await refuses(f.run(pairTv(CASA), {}, { owner }))
  }
  const { deviceToken: token, id } = await f.ok(pairTv(CASA), {}, AS_BRUNO)
  const doc = f.docs.read('households/' + CASA + '.md')
  expect(doc).not.toContain(token.split('.')[1])
  const devices = await f.ok(householdTvs(CASA), {}, AS_BRUNO)
  expect(devices).toEqual([{ id, pairedOn: FIXTURE_TODAY }])
  await refuses(f.run(householdTvs(CASA), {}, AS_VERA))
  await refuses(f.run(revokeTv(CASA, id), {}, AS_VERA))
  await refuses(f.run(tvProfiles(token + 'x')))
  const second = await f.ok(pairTv(CASA), {}, AS_BRUNO)
  await f.ok(revokeTv(CASA, id), {}, AS_BRUNO)
  await refuses(f.run(tvProfiles(token)))
  await refuses(f.run(tvDebrid(token)))
  expect(await f.ok(tvDebrid(second.deviceToken))).toEqual({ debrid: null })
  expect(await f.ok(tvProfiles(second.deviceToken))).toHaveProperty('profiles')
  await f.ok(deleteHousehold(casa), {}, AS_BRUNO)
  await f.ok(createHousehold({ name: 'Casa do Bruno' }), {}, AS_BRUNO)
  await refuses(f.run(tvProfiles(second.deviceToken)))
})

test('Finder TV: each profile carries the member’s audio and subtitle profile, the default when she set none', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const iara = {
    ...DEFAULT_AUDIO_PROFILE,
    preferredAudioLanguage: 'en',
    subtitleStyle: 'yellow',
  } as const
  await f.ok(audioProfileSet({ person: 'iara', profile: iara }), {}, AS_BRUNO)
  const { profiles } = await f.ok(tvProfiles(token))
  const audio = profiles.map((p) => [p.person, p.playbackProfile])
  const defaults = DEFAULT_AUDIO_PROFILE
  const expected = { bruno: defaults, iara, teo: defaults }
  expect(Object.fromEntries(audio)).toEqual(expected)
})

test('Finder TV: profiles and shelves use current members only and reveal no personal evidence', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const { profiles } = await f.ok(tvProfiles(token))
  expect(profiles.map((p) => p.person)).toEqual(['bruno', 'iara', 'teo'])
  const avatar = { initial: 'I', color: expect.any(Number) }
  expect(profiles[1]).toMatchObject({ name: 'Iara', avatar })
  const result = await f.ok(tvShelves(token, 'iara'))
  expect(result.shelves[0]?.films[0]).toHaveProperty('id')
  expect(result.shelves[0]?.films[0]).not.toHaveProperty('evidence')
  await f.ok(removeHouseholdMember(member), {}, AS_BRUNO)
  await refuses(f.run(tvShelves(token, 'iara')))
  await refuses(f.run(tvSession(token, ['bruno', 'iara'])))
})

test('Finder TV: even two guests can watch together, and only this TV can confirm its own list', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const { deviceToken: other } = await f.ok(pairTv(CASA), {}, AS_BRUNO)
  const attendees = ['iara', 'teo']
  const { session, films } = await f.ok(tvSession(token, attendees))
  const film = films[0]!.id
  expect(films[0]).not.toHaveProperty('evidence')
  const request = { attendees, household: CASA }
  const web = await f.ok(recommendSession(request), {}, AS_BRUNO)
  await refuses(f.run(tvTonight(token, web.session.id, web.films[0]!.id)))
  await refuses(f.run(tvTonight(other, session, film)))
  await refuses(f.run(tvTonight(token, session, 'tt9999999')))
  await f.ok(tvTonight(token, session, film))
  expect(await f.ok(sessionTonight(session))).toMatchObject({ film })
})

async function viewingFixture(f: Fixture) {
  const { deviceToken: token } = await f.ok(pairTv(CASA), {}, AS_BRUNO)
  const film = 'tt9000301'
  const watched = async (person = 'iara') => {
    const { seen } = await f.ok(personView(person))
    return seen.filter((entry) => entry.source === 'Finder TV')
  }
  const report = (day?: string, rating?: number) =>
    tvWatched(token, film, [{ person: 'iara', rating }], day)
  return { f, token, film, watched, report }
}

test('Finder TV: one dated viewing per selected member, ratings can arrive later and retries keep them', async () => {
  const { f, token, film, watched } = await viewingFixture(useFixture())
  const both = [{ person: 'iara' }, { person: 'bruno' }]
  for (const invalid of [{ person: 'vera' }, { person: 'bruno', rating: 11 }]) {
    await refuses(f.run(tvWatched(token, film, [{ person: 'iara' }, invalid])))
    expect(await watched('iara')).toHaveLength(0)
  }
  await f.ok(tvWatched(token, film, both))
  await f.ok(tvWatched(token, film, [{ person: 'bruno', rating: 9 }]))
  await f.ok(tvWatched(token, film, both))
  const viewing = { film, watched: FIXTURE_TODAY }
  expect(await watched('bruno')).toMatchObject([{ ...viewing, rating: 4.5 }])
  expect(await watched('iara')).toMatchObject([{ ...viewing, rating: null }])
  expect(await watched('teo')).toHaveLength(0)
})

test('Finder TV: a queued report keeps the day it was watched, up to 7 days back, and a later Nota on that day updates it', async () => {
  const { f, film, watched, report } = await viewingFixture(useFixture())
  const outside = ['2026-11-21', '2026-11-12']
  const invalid = ['2026-11-19T22:00', '19/11/2026', '2026-11-31']
  for (const day of [...outside, ...invalid])
    expect((await errorOf(f.run(report(day))))?.code).toBe('invalid_usage')
  expect(await watched()).toHaveLength(0)
  const day = '2026-11-19'
  expect(await f.ok(report(day))).toEqual({ film, watched: day })
  await f.ok(report(day, 8))
  await f.ok(report('2026-11-13'))
  expect(await watched()).toMatchObject([
    { film, watched: '2026-11-19', rating: 4 },
    { film, watched: '2026-11-13', rating: null },
  ])
})

test('playback position follows the group and rejects replay after completion', async () => {
  const { f, token, film, watched } = await viewingFixture(useFixture())
  const { deviceToken: tv } = await f.ok(pairTv(CASA, true), {}, AS_BRUNO)
  const position = () => f.ok(playbackPosition(film), {}, AS_BRUNO)
  const both = ['bruno', 'iara']
  await refuses(f.run(tvPosition(tv, ['vera'], film, 1000, [0])))
  await f.ok(tvPosition(token, both, film, 1000, [0, 0]))
  expect((await f.ok(tvPosition(tv, both, film))).position).toBe(1000)
  await f.ok(tvPosition(tv, ['bruno'], film, 0, [1]))
  expect(await position()).toBeNull()
  await f.ok(tvPosition(tv, ['bruno'], film, 900, [2]))
  expect(await position()).toEqual({ household: CASA, position: 900 })
  expect(await f.ok(playbackPosition(film), {}, AS_VERA)).toBeNull()
  await f.ok(tvPosition(tv, ['bruno'], film, 0, [3]))
  await f.ok(tvWatched(token, film, [{ person: 'bruno', rating: 8 }]))
  await refuses(f.run(tvPosition(token, both, film, 1000, [0, 0])))
  expect(await position()).toBeNull()
  expect((await f.ok(tvShelves(tv, 'iara'))).unfinished).toHaveLength(1)
  expect(await watched('bruno')).toMatchObject([{ film, rating: 4 }])
})

test('completion fences delayed pauses, and stale completion and history retries preserve replay', async () => {
  const { f, token, film, watched, report } = await viewingFixture(useFixture())
  const progress = (position?: number, revision = 0) =>
    tvPosition(token, ['iara'], film, position, [revision])
  await f.ok(progress(0))
  await f.ok(report())
  await refuses(f.run(progress(500)))
  const { revisions } = await f.ok(progress())
  await f.ok(progress(8000, revisions[0]))
  await refuses(f.run(progress(0, revisions[0])))
  await f.ok(report())
  for (const day of ['2026-11-19', FIXTURE_TODAY]) {
    await f.ok(report(day, 8))
    const entry = { film, watched: day, rating: 4 }
    expect(await watched()).toContainEqual(expect.objectContaining(entry))
    const replay = { film, position: 8000, revisions: [2] }
    expect(await f.ok(progress())).toEqual(replay)
  }
})

const credentials = ['sala-azul', 'uma senha comprida'] as const
test('a shared group respects membership, preserves history and expires on reset', async () => {
  const { f, token, film, watched, report } = await viewingFixture(useFixture())
  const set = setHouseholdLogin(CASA, ...credentials)
  await refuses(f.run(set, {}, AS_VERA))
  await refuses(f.run(set, {}, { owner: 'iara' }))
  await f.ok(set, {}, AS_BRUNO)
  await refuses(f.run(signInHousehold('sala-azul', 'outra senha comprida')))
  const access = await f.ok(signInHousehold('Sala-Azul', credentials[1]))
  const roster = async () =>
    (await f.ok(sharedProfiles(access))).profiles.map((p) => p.person)
  const group = ['iara', 'teo']
  const films = await f.ok(sharedGroup(access, group))
  expect(films).toEqual((await f.ok(tvSession(token, group))).films)
  expect(films[0]).not.toHaveProperty('evidence')
  expect(await f.ok(sharedGroup(access, ['bruno', 'iara']))).not.toEqual(films)
  expect(await roster()).toEqual(['bruno', 'iara', 'teo'])
  await refuses(f.run(sharedGroup(access, ['bruno', 'bruno'])))
  await refuses(f.run(sharedGroup(access, ['bruno'])))
  const { shelves } = await f.ok(sharedShelves(access, 'iara'))
  expect(shelves[0]?.films[0]).toHaveProperty('id')
  await refuses(f.run(sharedShelves(access, 'vera')))
  await f.ok(report(undefined, 8))
  await f.ok(removeHouseholdMember(member), {}, AS_BRUNO)
  expect(await roster()).toEqual(['bruno', 'teo'])
  await refuses(f.run(sharedGroup(access, group)))
  expect(await watched()).toMatchObject([{ film, rating: 4 }])
  await refuses(f.run(sharedShelves(access, 'iara')))
  await f.ok(addHouseholdMember(member), {}, AS_BRUNO)
  expect(await roster()).toContain('iara')
  expect(await watched()).toMatchObject([{ film, rating: 4 }])
  await signUp(f, 'bruno', 'Bruno')
  await f.ok(setProfilePin('iara', '0482'), {}, AS_BRUNO)
  await refuses(f.run(sharedGroup(access, group)))
  const { unlock } = await f.ok(unlockProfile(access, 'iara', '0482'))
  await f.ok(sharedGroup(access, group, [unlock]))
  await refuses(f.run(sharedShelves(access, 'iara')))
  await f.ok(sharedShelves(access, 'iara', unlock))
  const replacement = ['sala-verde', 'nova senha comprida'] as const
  await f.ok(setHouseholdLogin(CASA, ...replacement), {}, AS_BRUNO)
  await refuses(f.run(sharedGroup(access, group, [unlock])))
  await refuses(f.run(sharedProfiles(access)))
  await refuses(f.run(sharedShelves(access, 'bruno')))
  await refuses(f.run(signInHousehold(...credentials)))
  await f.ok(signInHousehold(...replacement))
})

test('two Casas cannot claim the same identifier or use each other’s login', async () => {
  const f = useFixture()
  const password = 'uma senha da fixture'
  const otherPassword = 'outra senha da fixture'
  const create = createHousehold({ name: 'Sala da Vera' })
  const { household } = await f.ok(create, {}, AS_VERA)
  const login = (id: string) => setHouseholdLogin(household, id, otherPassword)
  await f.ok(setHouseholdLogin(CASA, 'casa-azul', password), {}, AS_BRUNO)
  await refuses(f.run(login('CASA-AZUL'), {}, AS_VERA))
  await f.ok(login('casa-verde'), {}, AS_VERA)
  await refuses(f.run(signInHousehold('casa-verde', password)))
  const access = await f.ok(signInHousehold('casa-verde', otherPassword))
  const { profiles } = await f.ok(sharedProfiles(access))
  expect(profiles.map((p) => p.person)).toEqual(['vera'])
  await refuses(f.run(sharedProfiles({ ...access, household: CASA })))
  await refuses(f.run(sharedShelves(access, 'bruno')))
})

test('Casa installations are individually revocable, cannot read keys and expire on reset without unpairing QR devices', async () => {
  const f = useFixture()
  const reset = setHouseholdLogin(CASA, ...credentials)
  await f.ok(reset, {}, AS_BRUNO)
  await refuses(f.run(signInDevice('sala-azul', 'outra senha comprida')))
  const first = await f.ok(signInDevice(...credentials))
  const second = await f.ok(signInDevice(...credentials))
  const qr = await f.ok(pairTv(CASA, true), {}, AS_BRUNO)
  await refuses(f.run(tvDebrid(first.deviceToken)))
  expect((await f.ok(tvProfiles(first.deviceToken))).target).toBe(false)
  await f.ok(signOutDevice(first.deviceToken))
  await refuses(f.run(signOutDevice(first.deviceToken)))
  await refuses(f.run(tvProfiles(first.deviceToken)))
  expect((await f.ok(tvProfiles(second.deviceToken))).id).toBe(second.id)
  await f.ok(reset, {}, AS_BRUNO)
  await refuses(f.run(tvProfiles(second.deviceToken)))
  expect((await f.ok(tvProfiles(qr.deviceToken))).target).toBe(true)
})

test('profile PIN requires a personal account with access and binds an unlock to one device and revision', async () => {
  const { f, token: deviceToken } = await viewingFixture(useFixture())
  const pin = '0482'
  const set = (value: string | null) => setProfilePin('iara', value)
  await refuses(f.run(set(pin)))
  await signUp(f, 'bruno', 'Bruno')
  const outsider = await signUp(f, 'luz', 'Luz')
  await refuses(f.run(set('12'), {}, AS_BRUNO))
  await refuses(f.run(set(pin), {}, outsider))
  await f.ok(set(pin), {}, AS_BRUNO)
  const { profiles } = await f.ok(tvProfiles(deviceToken))
  expect(profiles[1]).toMatchObject({ locked: true })
  expect(JSON.stringify(profiles)).not.toContain(pin)
  await refuses(f.run(tvShelves(deviceToken, 'iara')))
  await f.ok(tvShelves(deviceToken, 'teo'))
  await refuses(f.run(unlockProfile(deviceToken, 'iara', '1234')))
  const { unlock } = await f.ok(unlockProfile(deviceToken, 'iara', pin))
  const authorized = deviceToken + '.' + unlock
  await f.ok(tvShelves(authorized, 'iara'))
  const other = await f.ok(pairTv(CASA), {}, AS_BRUNO)
  await refuses(f.run(tvShelves(other.deviceToken + '.' + unlock, 'iara')))
  await f.ok(set('5683'), {}, AS_BRUNO)
  await refuses(f.run(tvShelves(authorized, 'iara')))
  await f.ok(set(null), {}, AS_BRUNO)
  await f.ok(tvShelves(deviceToken, 'iara'))
})

test('episode position follows each viewer across devices and seasons', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const show = 'tt9050701'
  const episode = { episode: 'tt9050712', season: 1, number: 2 }
  const both = ['bruno', 'iara']
  const browser = { household: CASA }
  const bruno = ['bruno']
  const read = tvPosition(browser, bruno, show, undefined, undefined, episode)
  await f.ok(tvPosition(token, both, show, 41234, [0, 0], episode))
  expect(await f.ok(read, {}, AS_BRUNO)).toMatchObject({
    position: 41234,
    revisions: [1],
  })
  const shelf = async (person: string) =>
    (await f.ok(tvShelves(token, person))).unfinished
  expect(await shelf('iara')).toMatchObject([
    { id: show, episode, position: 41234 },
  ])
  const done = { ...episode, completed: true }
  const finish = tvPosition(token, bruno, show, 0, [1], done)
  await f.ok(finish)
  await refuses(f.run(finish))
  await refuses(f.run(tvPosition(token, both, show, 15000, [1, 1], episode)))
  expect(await shelf('iara')).toMatchObject([{ episode, position: 41234 }])
  expect(await shelf('bruno')).toMatchObject([
    { episode: { episode: 'tt9050713', season: 2, number: 1 }, position: 0 },
  ])
  const finale = { ...done, episode: 'tt9050715', season: 3, number: 1 }
  await f.ok(tvPosition(token, bruno, show, 0, [2], finale))
  expect(await shelf('bruno')).toEqual([])
})
