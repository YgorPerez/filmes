import { Effect } from 'effect'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vite-plus/test'
import {
  childBirthYearSet,
  audioProfileSet,
  DEFAULT_AUDIO_PROFILE,
  accountShelves,
  shelfPage,
  addToCollection,
  deleteHousehold,
  editSessionRequest,
  householdCollection,
  recommendSession,
  removeFromCollection,
  sessionRequestEditDraft,
  addToHouseholdList,
  billboard,
  householdSeen,
  recordSeenBatch,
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
  debridCredentialsOf,
  orderHouseholdDebrid,
  playbackCredential,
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
  personState,
  billboardModel,
} from '../../src/index.ts'
import {
  engineUsersDb,
  useFixture,
  type Fixture,
  FIXTURE_TODAY,
} from '../fixture.ts'
import { RECORDINGS, recordingsCopy } from '../sources/support.ts'
import { DatabaseSync } from 'node:sqlite'
import { writeFileSync } from 'node:fs'
import { engineRecommendation, titles } from '../recommendation/support.ts'
import {
  AS_BRUNO,
  AS_VERA,
  CASA,
  VILA,
  casa,
  asBruno,
  signUp,
  errorOf,
} from './support.ts'

describe('collection', () => {
  const TMDB = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }

  const NO_TMDB = { FILMES_TMDB_CHAVE: undefined }

  const SAL = 'tt9000105'
  const disc = addToCollection({ ...casa, film: SAL, format: 'disc' })
  describe('the Coleção', () => {
    const path = join('household-collections', CASA + '.json')
    test('removing the last film takes the collection file out', async () => {
      const f = useFixture()
      await asBruno(f, disc)
      const remove = removeFromCollection({ ...casa, film: SAL })
      expect((await asBruno(f, remove)).films).toEqual([])
      expect(f.docs.exists(path)).toBe(false)
    })

    test('deleting the Casa removes its collection', async () => {
      const f = useFixture()
      await asBruno(f, disc)
      await asBruno(f, deleteHousehold(casa))
      expect(f.docs.exists(path)).toBe(false)
    })

    test('to a Dono outside the Casa it does not exist', async () => {
      const fixture = useFixture()
      for (const action of [householdCollection(casa), disc]) {
        const error = await errorOf(fixture.run(action, {}, AS_VERA))
        expect(error?.code).toBe('unknown_household')
      }
    })
  })

  test('"só o que temos" in a Casa with only a Coleção, and Editar o pedido keeps it', async () => {
    const fixture = useFixture()
    await asBruno(fixture, disc)
    const request = { ...casa, attendees: [], onlyOurs: {}, count: 5 }
    const opened = await fixture.ok(recommendSession(request), TMDB, AS_BRUNO)
    expect(opened.films.map((f) => f.title)).toEqual(['Sal & Ferrugem'])
    const id = opened.session.id

    const draft = await fixture.ok(sessionRequestEditDraft(id))
    expect(draft.onlyOurs).toEqual({ services: [], household: CASA })
    const kept = await fixture.ok(editSessionRequest(id, draft), TMDB, AS_BRUNO)
    expect(kept.films.map((f) => f.title)).toEqual(['Sal & Ferrugem'])
  })

  const JARDIM = 'tt9000301'

  const PIADA = 'tt9005602'

  test('the Session records its Casa, its redo keeps it, and the Cartaz says the line', async () => {
    const fixture = useFixture()
    const item = { ...casa, film: JARDIM, person: 'iara' }
    await asBruno(fixture, addToHouseholdList(item))
    const request = { attendees: ['bruno', 'iara'], count: 100 }
    // Bruno has seen Jardim Suspenso. The redo must retain unseen: false.
    const opened = await fixture.ok(
      recommendSession({ ...request, ...casa, unseen: false }),
    )
    const file = opened.session.file
    expect(fixture.docs.read(file)).toContain(`household: ${CASA}\n`)
    expect(fixture.docs.read(file)).toContain(
      'household_list: na lista da Casa (Iara pôs)',
    )

    const session = opened.session.id
    const redone = await fixture.ok(recommendSession({ ...request, session }))
    const film = redone.films.find((f) => f.id === JARDIM)
    expect(film?.filmLines.map((l) => l.text)).toContain(
      'na lista da Casa (Iara pôs)',
    )
    const cartaz = await fixture.ok(billboard({ session }))
    expect(cartaz.billboard.household).toBe(CASA)
    const card = cartaz.billboard.films.find((f) => f.id === JARDIM)
    expect(card?.householdList).toBe('na lista da Casa (Iara pôs)')
  })

  test('the Queremos ver search learns which members saw each film, and when', async () => {
    const fixture = useFixture()
    for (const person of ['teo', 'iara'])
      await asBruno(
        fixture,
        recordSeenBatch({ person, films: [{ film: PIADA }] }),
      )

    const seen = await asBruno(
      fixture,
      householdSeen({ ...casa, films: [PIADA, JARDIM, 'tt9000903'] }),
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
    const read = householdSeen({ ...casa, films: [PIADA] })
    const error = await errorOf(fixture.run(read, {}, AS_VERA))
    expect(error?.code).toBe('unknown_household')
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
    const set = setHouseholdServices({ ...casa, services: [8, 9999] })
    expect(await errorOf(fixture.run(set, TMDB, AS_BRUNO))).toEqual({
      code: 'invalid_usage',
      message: 'nenhum Serviço 9999 no Brasil',
      reason: 'unknown_service',
    })
    expect((await asBruno(fixture, readHousehold(casa))).services).toEqual([])
  })

  // Vila Serena: T1E1 tt9050711, T1E2 tt9050712, T2E1 tt9050713,
  // T2E2 tt9050714, T3E1 tt9050715, special T0E1 tt9050716.

  const night = async (f: Fixture, attendees: string[], upTo: string) => {
    const opened = await f.ok(
      recommendSession({ attendees, count: 2, kind: 'show' }),
    )
    const id = opened.session.id
    await f.ok(recordFeedback({ session: id, film: VILA, upTo }))
    return id
  }

  const progressOfCasa = (f: Fixture) => asBruno(f, householdProgress(casa))

  const nextOf = async (f: Fixture, person: string) =>
    (await f.ok(progress({ person }))).shows.find((s) => s.show === VILA)?.next
      .code

  test('the household next episode respects the active reader’s spoiler setting', async () => {
    const f = useFixture()
    await asBruno(
      f,
      markHouseholdEpisodes({ ...casa, show: VILA, upTo: 'tt9050711' }),
    )
    await asBruno(
      f,
      audioProfileSet({
        person: 'bruno',
        profile: { ...DEFAULT_AUDIO_PROFILE, hideSpoilers: true },
      }),
    )
    expect((await progressOfCasa(f)).shows[0]).toMatchObject({
      next: { code: 'T1E2', title: '', hidden: true },
    })
  })
  test('a Sessão with a member missing leaves the Casa where it was', async () => {
    const f = useFixture()
    await night(f, ['dono', 'iara'], 'tt9050712')
    expect((await progressOfCasa(f)).shows).toEqual([])
    expect(f.docs.read(`households/${CASA}.md`)).not.toContain('episodes:')
  })

  test('correcting the Sessão moves the Casa with it', async () => {
    const f = useFixture()
    const attendees = ['dono', 'iara', 'teo']
    const session = await night(f, attendees, 'tt9050713')
    const input = { session, film: VILA, upTo: 'tt9050711', attendees }
    await asBruno(f, recordFeedback({ ...input, correct: true }))
    expect((await progressOfCasa(f)).shows.map((s) => s.last.code)).toEqual([
      'T1E1',
    ])
  })

  test('a household mark adds a watch to a rating alone, and undo keeps the rating', async () => {
    const f = useFixture()
    const episode = 'tt9050711'
    f.docs.write(
      'episodes/teo.md',
      '- 2026-11-01 · Finder TV · Vila Serena (tt9050701) · T1E1 (tt9050711) · só nota · nota 8\n',
    )
    await asBruno(
      f,
      markHouseholdEpisodes({ ...casa, show: VILA, upTo: episode }),
    )
    expect(await nextOf(f, 'teo')).toBe('T1E2')
    expect(f.docs.read('episodes/teo.md')).toContain('nota 8')
    await asBruno(
      f,
      unmarkHouseholdEpisodes({ ...casa, show: VILA, episodes: [episode] }),
    )
    expect(await nextOf(f, 'teo')).toBeUndefined()
    expect(f.docs.read('episodes/teo.md')).toContain('só nota · nota 8')
  })

  test('marking "pela Casa" marks every member, and the undo takes it back', async () => {
    const f = useFixture()
    await f.ok(
      markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
    )
    const marked = await asBruno(
      f,
      markHouseholdEpisodes({ ...casa, show: VILA, upTo: 'tt9050713' }),
    )
    expect(marked.marked.map((e) => e.code)).toEqual(['T1E1', 'T1E2', 'T2E1'])
    expect(marked.progress).toMatchObject({
      last: { code: 'T2E1' },
      next: { code: 'T2E2' },
      source: 'pela Casa',
      by: 'bruno',
    })
    for (const person of ['bruno', 'iara', 'teo'])
      expect(await nextOf(f, person)).toBe('T2E2')
    // Hers from before keeps its line; the new ones say the Casa marked them.
    const iara = f.docs.read('episodes/iara.md')
    expect(iara).toContain(
      'conversa com o Dono · Vila Serena (tt9050701) · T1E1',
    )
    expect(iara).toContain(
      '- 2026-11-20 · pela Casa casa-do-bruno · Vila Serena (tt9050701) · T1E2 A Maré Volta (tt9050712) · sem data\n',
    )
    const undone = await asBruno(
      f,
      unmarkHouseholdEpisodes({
        household: CASA,
        show: VILA,
        episodes: marked.marked.map((e) => e.episode),
      }),
    )
    expect(undone.progress).toBeNull()
    expect((await progressOfCasa(f)).shows).toEqual([])
    expect(await nextOf(f, 'bruno')).toBeUndefined()
    // Only the Casa's lines go: hers from before stays.
    expect(await nextOf(f, 'iara')).toBe('T1E2')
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
    expect(await asBruno(fixture, readHousehold(casa))).toEqual(CASA_DO_BRUNO)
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
    expect(await asVera(renameHousehold({ ...casa, name: 'Minha' }))).toEqual(
      unknown,
    )
    expect(
      await asVera(addHouseholdMember({ ...casa, person: 'vera' })),
    ).toEqual(unknown)
    expect(await asVera(deleteHousehold(casa))).toEqual(unknown)
    expect(await fixture.ok(listHouseholds({}), undefined, AS_VERA)).toEqual({
      households: [],
    })
    expect((await asBruno(fixture, readHousehold(casa))).name).toBe(
      'Casa do Bruno',
    )
  })

  test("never gives a Casa the slug of the app's new-Casa page", async () => {
    const fixture = useFixture()
    const made = await asBruno(fixture, createHousehold({ name: 'Nova' }))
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
    asBruno(fixture, setHouseholdDefaults({ ...casa, defaults: DEFAULTS }))

  const sessionFile = (fixture: Fixture, id: string) =>
    fixture.docs.read(`sessions/${id}.md`)

  test('a Session opened with a Casa gets its members as Presentes, its defaults as Restrições and records it', async () => {
    const fixture = useFixture()
    await withDefaults(fixture)
    const opened = await asBruno(
      fixture,
      recommendSession({ attendees: [], household: 'Casa do Bruno', count: 3 }),
    )
    expect(opened.attendees).toEqual(['bruno', 'iara', 'teo'])
    const id = opened.session.id
    expect(sessionFile(fixture, id)).toMatch(/\nhousehold: casa-do-bruno\n/)
    const asked = await asBruno(fixture, sessionRedoRequest(id))
    expect(asked).toMatchObject({
      moods: ['leve'],
      noMoods: ['assustador'],
      maxDuration: 120,
      noSad: true,
      // "Só filmes que ninguém viu" is on by default and goes unstored (#996).
    })
    const { sessions } = await asBruno(fixture, listSessions)
    expect(sessions.find((s) => s.id === id)?.household).toEqual({
      household: CASA,
      name: 'Casa do Bruno',
      deleted: false,
    })

    // Editing the Presentes keeps the Casa.
    await asBruno(fixture, editSessionAttendees(id, ['bruno', 'iara']))
    expect(sessionFile(fixture, id)).toMatch(/\nhousehold: casa-do-bruno\n/)
  })

  test('a Session without a Casa has none on its summary', async () => {
    const fixture = useFixture()
    const opened = await asBruno(
      fixture,
      recommendSession({ attendees: ['bruno'], count: 3 }),
    )
    const { sessions } = await asBruno(fixture, listSessions)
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
    using db = new DatabaseSync(fixture.database, { readOnly: true })
    const sql =
      "SELECT follower || '>' || followed || ' ' || since AS edge FROM follows ORDER BY follower, followed"
    const rows = db.prepare(sql).all()
    return rows.map((row) => row['edge'])
  }

  test('adding a member twice changes nothing, and leaving keeps the follows', async () => {
    const fixture = useFixture()
    await signUp(fixture, 'ana', 'Ana')
    await signUp(fixture, 'beto', 'Beto')
    await asBruno(
      fixture,
      createHousehold({ name: 'Casa da Ana', members: ['ana'] }),
    )
    const beto = { household: 'casa-da-ana', person: 'beto' }
    await asBruno(fixture, addHouseholdMember(beto))
    const both = [`ana>beto ${FIXTURE_TODAY}`, `beto>ana ${FIXTURE_TODAY}`]
    expect(followRows(fixture)).toEqual(both)
    const anaFile = fixture.docs.read('follows/ana.md')

    const later = { FILMES_HOJE: '2026-11-25' }
    await fixture.ok(addHouseholdMember(beto), later, AS_BRUNO)
    expect(fixture.docs.read('follows/ana.md')).toBe(anaFile)
    expect(followRows(fixture)).toEqual(both)

    await asBruno(fixture, removeHouseholdMember(beto))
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
      setHouseholdServices({ ...casa, services: [8] }),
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
    const services = (services: number[]) =>
      fixture.ok(
        setHouseholdServices({ ...casa, services }),
        tmdb('2026-11-29'),
        AS_BRUNO,
      )
    return { tmdb, arrive, page, services }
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
      const { services, page } = await setUp(fixture)
      await onWatchlist(fixture, 'iara', SAL)

      expect(await page('bruno')).toEqual({
        items: [],
        next: null,
        households: 1,
        withServices: 1,
      })
      await services([])
      expect((await page('bruno')).withServices).toBe(0)
    })
  })

  describe('what leaves the Chegou page', () => {
    test('a film nobody wants any more, or on a service the Casa dropped, leaves the page', async () => {
      const fixture = useFixture()
      const { services, arrive, page } = await setUp(fixture)
      await asBruno(fixture, addToHouseholdList({ ...casa, film: SAL }))
      await arrive()
      expect((await page('bruno')).items).toHaveLength(1)

      await services([307])
      expect((await page('bruno')).items).toEqual([])
      await services([307, 8])
      expect((await page('bruno')).items).toHaveLength(1)

      await asBruno(fixture, removeFromHouseholdList({ ...casa, film: SAL }))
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
      await asBruno(fixture, addToHouseholdList({ ...casa, film: SAL }))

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
  setHouseholdDebrid({ ...casa, service, key })
const DEBRID_ENV = { FILMES_DEBRID_CHAVE: 'fake-encryption-key-for-tests' }
const readDebrid = (fixture: Fixture) =>
  fixture.ok(readHouseholdDebrid(casa), DEBRID_ENV, AS_BRUNO)
/** Every key as the server reads it, in the Casa's order. */
const clearKeys = (fixture: Fixture) =>
  fixture.ok(debridCredentialsOf(CASA), DEBRID_ENV)

test('debrid: stores an encrypted write-only key and returns only its service, date and whether it plays', async () => {
  const fixture = useFixture()

  const saved = await fixture.ok(debrid('torbox'), DEBRID_ENV, AS_BRUNO)
  expect(saved).toEqual({
    service: 'torbox',
    configuredOn: '2026-11-20',
    plays: true,
  })
  expect(JSON.stringify(saved)).not.toContain(DEBRID_KEY)
  expect(await readDebrid(fixture)).toEqual([saved])
  expect(await clearKeys(fixture)).toEqual([
    { service: 'torbox', key: DEBRID_KEY, plays: true },
  ])
  expect(
    await fixture.run(debridCredentialsOf(CASA), {
      FILMES_DEBRID_CHAVE: undefined,
    }),
  ).toMatchObject({
    exitCode: 2,
    output: { error: { code: 'invalid_usage' } },
  })
})

const services = async (fixture: Fixture) =>
  (await readDebrid(fixture)).map((saved) => saved.service)
const order = (fixture: Fixture, ...wanted: DebridService[]) =>
  fixture.ok(
    orderHouseholdDebrid({ ...casa, services: wanted }),
    DEBRID_ENV,
    AS_BRUNO,
  )

test('debrid: a second service joins the end, the same one is replaced in its place, and one leaves without the others', async () => {
  const fixture = useFixture()
  const save = (service: DebridService, key: string) =>
    fixture.ok(debrid(service, key), DEBRID_ENV, AS_BRUNO)
  await save('torbox', 'torbox-1')
  await save('real-debrid', 'real-1')
  await save('torbox', 'torbox-2')
  expect(await clearKeys(fixture)).toEqual([
    { service: 'torbox', key: 'torbox-2', plays: true },
    { service: 'real-debrid', key: 'real-1', plays: true },
  ])

  await save('premiumize', 'premiumize-1')
  await fixture.ok(
    removeHouseholdDebrid({ ...casa, service: 'real-debrid' }),
    DEBRID_ENV,
    AS_BRUNO,
  )
  await save('real-debrid', 'real-2')
  expect(await services(fixture)).toEqual([
    'torbox',
    'premiumize',
    'real-debrid',
  ])

  // An app of before several keys shows the first one, and removes it.
  await fixture.ok(removeHouseholdDebrid(casa), DEBRID_ENV, AS_BRUNO)
  expect(await services(fixture)).toEqual(['premiumize', 'real-debrid'])
})

test('debrid: a Dono member orders the keys, and one saved meanwhile goes after the ones named', async () => {
  const fixture = useFixture()
  for (const service of ['real-debrid', 'torbox', 'alldebrid'] as const)
    await fixture.ok(debrid(service), DEBRID_ENV, AS_BRUNO)
  await order(fixture, 'alldebrid', 'real-debrid', 'torbox')
  expect(await services(fixture)).toEqual([
    'alldebrid',
    'real-debrid',
    'torbox',
  ])
  // The page was read before AllDebrid was there, and Premiumize has gone.
  await order(fixture, 'premiumize', 'torbox', 'real-debrid')
  expect(await services(fixture)).toEqual([
    'torbox',
    'real-debrid',
    'alldebrid',
  ])
  const unknown = await fixture.run(
    orderHouseholdDebrid({ ...casa, services: ['nope' as 'torbox'] }),
    DEBRID_ENV,
    AS_BRUNO,
  )
  expect(unknown.exitCode).toBe(2)
})

test('debrid: a saved Real-Debrid key plays at once, whatever is before it', async () => {
  const fixture = useFixture()
  await fixture.ok(debrid('alldebrid'), DEBRID_ENV, AS_BRUNO)
  await fixture.ok(debrid('real-debrid', 'real'), DEBRID_ENV, AS_BRUNO)
  expect(
    await fixture.ok(
      playbackCredential(CASA, ['bruno'], null),
      DEBRID_ENV,
      AS_BRUNO,
    ),
  ).toEqual({
    service: 'real-debrid',
    key: 'real',
    plays: true,
    reference: expect.any(String),
  })
})

test('debrid: only a Dono member reads, saves, orders or removes the keys', async () => {
  const fixture = useFixture()
  await fixture.ok(debrid('torbox'), DEBRID_ENV, AS_BRUNO)
  // Vera is a Dono of no Casa here; Iara is in this one and is no Dono.
  for (const as of [AS_VERA, { owner: 'iara' }])
    for (const effect of [
      readHouseholdDebrid(casa),
      debrid('premiumize'),
      orderHouseholdDebrid({ ...casa, services: ['torbox'] }),
      removeHouseholdDebrid({ ...casa, service: 'torbox' }),
    ]) {
      const outcome = await fixture.run(effect, DEBRID_ENV, as)
      expect(outcome.exitCode).not.toBe(0)
      expect(JSON.stringify(outcome.output)).not.toContain(DEBRID_KEY)
    }
  expect(await services(fixture)).toEqual(['torbox'])
})

test('debrid: never puts the key in an error, and every key goes with the Casa when it is deleted', async () => {
  const fixture = useFixture()
  const refused = await fixture.run(
    debrid('not-a-service' as 'torbox'),
    DEBRID_ENV,
    AS_BRUNO,
  )
  expect(refused.exitCode).toBe(2)
  expect(JSON.stringify(refused.output)).not.toContain(DEBRID_KEY)

  await fixture.ok(debrid('alldebrid'), DEBRID_ENV, AS_BRUNO)
  await fixture.ok(debrid('real-debrid'), DEBRID_ENV, AS_BRUNO)
  await fixture.ok(deleteHousehold(casa), DEBRID_ENV, AS_BRUNO)
  const again = await asBruno(
    fixture,
    createHousehold({ name: 'Casa do Bruno' }),
  )
  expect(again.household).toBe(CASA)
  expect(await readDebrid(fixture)).toEqual([])
})

/** users.sqlite as it was while a Casa kept one key (#3447): one row per
 * Casa, and the mark of the activation in its document. The opens through the
 * Chaves do Finder (#3452, #3456), the wrong PINs (#3675), the extras of
 * the Títulos acrescentados (#3808), the Pedidos da Chave do Finder (#4022), the
 * proven kinds of TV (#4028), and the kind (#4082) and the Episódios (#4083)
 * of the Títulos acrescentados came after. */
function oneKeyPerHousehold(path: string, activated: string) {
  const db = new DatabaseSync(path)
  try {
    const version = Number(
      db.prepare('PRAGMA user_version').get()?.['user_version'],
    )
    db.exec(`
      ALTER TABLE household_debrid RENAME TO several;
      CREATE TABLE household_debrid (
        household TEXT PRIMARY KEY,
        service TEXT NOT NULL CHECK (service IN ('real-debrid', 'torbox', 'alldebrid', 'premiumize')),
        configured_on TEXT NOT NULL,
        nonce TEXT NOT NULL,
        tag TEXT NOT NULL,
        ciphertext TEXT NOT NULL
      ) STRICT;
      INSERT INTO household_debrid
      SELECT household, service, configured_on, nonce, tag, ciphertext FROM several;
      DROP TABLE several;
      DROP TABLE platform_key_opens;
      DROP TABLE profile_pin_attempts;
      DROP TABLE platform_key_requests;
      DROP TABLE proven_tv_kinds;
      ALTER TABLE catalog_additions DROP COLUMN extras;
      ALTER TABLE catalog_additions DROP COLUMN kind;
      ALTER TABLE catalog_additions DROP COLUMN episodes;
    `)
    const file = `households/${activated}.md`
    const mark = db
      .prepare('SELECT nonce FROM household_debrid WHERE household = ?')
      .get(activated)?.['nonce']
    const body = db
      .prepare(
        'SELECT CAST(body AS TEXT) AS body FROM documents WHERE path = ?',
      )
      .get(file)?.['body']
    db.prepare('UPDATE documents SET body = ? WHERE path = ?').run(
      Buffer.from(
        String(body).replace(/^---\n/, `---\ntorrentio: ${String(mark)}\n`),
      ),
      file,
    )
    db.prepare('DELETE FROM schema_migrations WHERE version >= ?').run(
      version - 8,
    )
    db.exec(`PRAGMA user_version = ${version - 9}`)
  } finally {
    db.close()
  }
}

test('debrid: the migration keeps each key in first place, activated or not, and the activation mark goes', async () => {
  const fixture = useFixture()
  const { household: other } = await asBruno(
    fixture,
    createHousehold({ name: 'Nunca Ativada' }),
  )
  await fixture.ok(debrid('real-debrid', 'activated'), DEBRID_ENV, AS_BRUNO)
  await fixture.ok(
    setHouseholdDebrid({
      household: other,
      service: 'real-debrid',
      key: 'never-activated',
    }),
    DEBRID_ENV,
    AS_BRUNO,
  )
  oneKeyPerHousehold(engineUsersDb(fixture), CASA)

  expect(await clearKeys(fixture)).toEqual([
    { service: 'real-debrid', key: 'activated', plays: true },
  ])
  expect(await fixture.ok(debridCredentialsOf(other), DEBRID_ENV)).toEqual([
    { service: 'real-debrid', key: 'never-activated', plays: true },
  ])
  await fixture.ok(debrid('torbox'), DEBRID_ENV, AS_BRUNO)
  expect(await services(fixture)).toEqual(['real-debrid', 'torbox'])

  await asBruno(fixture, renameHousehold({ ...casa, name: 'Casa Nova' }))
  const document = fixture.docs.read(`households/${CASA}.md`)
  expect(document).toContain('Casa Nova')
  expect(document).not.toContain('torrentio')
})

describe('episodes', () => {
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
    ] as const) {
      const date = `2026-11-1${rating}`
      const input = { person, show: VILA, episodes: [episode], rating, date }
      await f.ok(markEpisodes(input))
    }
    const ratingOf = async () =>
      (await f.ok(personView(person))).ratings?.find((r) => r.filmId === VILA)
    const median = { rating: 4, date: '2026-11-19', kind: 'rating' }
    expect(await ratingOf()).toMatchObject(median)
    const date = '2026-11-01'
    await f.ok(personSeen({ person, film: VILA, rating: '6/10', date }))
    expect(await ratingOf()).toMatchObject({ rating: 3, date })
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
    const next = { code: 'T2E1', title: 'Linha Nova' }
    expect(shows).toMatchObject([{ show: 'tt9050703', next }])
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
    const episodes = marked.marked.map((e) => e.episode)
    const out = await f.ok(unmarkEpisodes({ person, episodes }))
    expect(out.removed).toEqual(['tt9050712', 'tt9050713', 'tt9050714'])
    expect(await next(f)).toEqual(['T1E2'])
  })

  test('without consent nothing is sent', async () => {
    const accessToken = vi.fn<() => Promise<null>>(async () => null)
    const vars = { ...useFixture().vars, FILMES_GRAVACOES: RECORDINGS }
    const engine = makeEngine(vars, {
      trakt: { clientId: 'fixture', accessToken },
    })
    try {
      const out = await engine.run(mark('tt9050712'))
      expect(out.output).not.toHaveProperty('warnings')
      expect(accessToken).toHaveBeenCalledTimes(1)
    } finally {
      await engine.dispose()
    }
  })

  const SHOWS = ['Vila Serena', 'O Vale Calado', 'Estação Norte']

  test('kind show returns only shows, with the Evidência for them', async () => {
    const f = useFixture()
    await f.ok(
      personState({
        person: 'bruno',
        text: 'adora Vila Serena',
        target: 'tt9050701',
        reaction: 'love',
      }),
    )
    const out = await engineRecommendation(f, {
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
    // An actress of a film he rated high is in O Vale Calado.
    expect(titles(out)[0]).toBe('O Vale Calado')
    expect(evidence('O Vale Calado')).toEqual([
      [
        'com Rita Lobo no elenco, como 1 filme a que deu nota alta: Ponte Aérea (2016)',
        'metadata',
      ],
      ['deu 9 de 10 a Ponte Aérea (2016), também com Rita Lobo', 'rating'],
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

  test('the version keeps the kind, and a refazer inherits it', async () => {
    const f = useFixture()
    const opened = await f.ok(
      recommendSession({ attendees: ['dono'], count: 2, kind: 'show' }),
    )
    const id = opened.session.id
    const file = f.docs.read(`sessions/${id}.md`)
    const redone = await f.ok(
      recommendSession({ attendees: ['dono'], session: id, swap: [] }),
    )
    expect(opened.kind).toBe('show')
    expect(file).toContain('kind: show')
    expect(titles(redone).every((t) => SHOWS.includes(t))).toBe(true)
    expect(redone.kind).toBe('show')
    expect(await f.ok(sessionRedoRequest(id))).toMatchObject({
      kind: 'show',
    })
  })

  test('a refazer cannot change the kind: the other kind is another Sessão', async () => {
    const f = useFixture()
    const attendees = ['dono']
    const { session } = await f.ok(recommendSession({ attendees, count: 2 }))
    const redo = recommendSession({
      attendees,
      session: session.id,
      kind: 'show',
    })
    const outcome = await f.run(redo)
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
test('account shelf pages count and skip only films the child can see', async () => {
  const f = useFixture()
  const person = 'teo'
  await asBruno(f, childBirthYearSet({ person, birthYear: 2013 }))
  const rows = await f.ok(accountShelves(person))
  const row = rows.find((r) => r.key === 'for_you')!
  const request = { person, shelf: row.slug }
  const page = await f.ok(shelfPage(request))
  expect(page.shelf.total).toBe(row.total)
  expect(page.films.map((film) => film.id)).toEqual(
    row.films.map((film) => film.id),
  )
  expect(page.next).toBeNull()
  const rest = await f.ok(shelfPage({ ...request, cursor: row.total }))
  expect(rest.films).toEqual([])
  expect(rest.next).toBeNull()
})
