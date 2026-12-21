import { Effect } from 'effect'
import { TestClock } from 'effect/testing'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vite-plus/test'
import {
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
  personEdit,
  recommend,
  showEpisodes,
  unmarkEpisode,
  unmarkEpisodes,
  makeEngine,
  tvSync,
  personState,
  billboardModel,
  pairTv,
  tvEpisodes,
  signInDevice,
  signOutDevice,
  setHouseholdLogin,
  signInHousehold,
  sharedProfiles,
  sharedShelves,
  revokeTv,
  nameDevice,
  tvDebrid,
  householdTvs,
  tvProfiles,
  avatarSet,
  setProfilePin,
  unlockProfile,
  tvPosition,
  castTitles,
  playbackCredential,
  restoreGroup,
  playbackPositions,
  tvShelves,
  unfinishedFilms,
  tvSession,
  tvTonight,
  tvWatched,
  sessionTonight,
  audioProfileSet,
  DEFAULT_AUDIO_PROFILE,
  childBirthYearSet,
  childMayPlay,
  tvSearch,
  dismissPlayback,
} from '../../src/index.ts'
import { ROOT, useFixture, type Fixture, FIXTURE_TODAY } from '../fixture.ts'
import { RECORDINGS, recordingsCopy } from '../sources/support.ts'
import { DatabaseSync } from 'node:sqlite'
import { writeFileSync } from 'node:fs'
import { engineRecommendation, titles } from '../recommendation/support.ts'

const AS_BRUNO = { owner: 'bruno' }
const AS_VERA = { owner: 'vera' }
const CASA = 'casa-do-bruno'
const VILA = 'tt9050701'
const casa = { household: CASA }
const both = ['bruno', 'iara']
const asBruno = <A, E>(
  fixture: Fixture,
  action: Effect.Effect<A, E, EngineServices | Run>,
) => fixture.ok(action, undefined, AS_BRUNO)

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

test('debrid: stores an encrypted write-only key and returns only its service and date', async () => {
  const fixture = useFixture()

  const saved = await fixture.ok(debrid('torbox'), DEBRID_ENV, AS_BRUNO)
  expect(saved).toEqual({ service: 'torbox', configuredOn: '2026-11-20' })
  expect(JSON.stringify(saved)).not.toContain(DEBRID_KEY)
  expect(await readDebrid(fixture)).toEqual(saved)
  const tv = await asBruno(fixture, pairTv(CASA))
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
  const tv = await asBruno(fixture, pairTv(CASA))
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
  const outcome = await fixture.run(debrid('premiumize'), DEBRID_ENV, AS_VERA)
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
  const again = await asBruno(
    fixture,
    createHousehold({ name: 'Casa do Bruno' }),
  )
  expect(again.household).toBe(CASA)
  expect(await readDebrid(fixture)).toBeNull()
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
const member = { ...casa, person: 'iara' }
const refuses = async (outcome: Promise<{ exitCode: number }>) =>
  expect((await outcome).exitCode).not.toBe(0)

test('Finder TV: only a Dono member can pair, list or revoke, and a new Casa with the same slug inherits no TV', async () => {
  const f = useFixture()
  for (const owner of ['vera', 'iara'])
    await refuses(f.run(pairTv(CASA), {}, { owner }))
  const { deviceToken, id } = await asBruno(f, pairTv(CASA))
  expect(f.docs.read('households/' + CASA + '.md')).not.toContain(
    deviceToken.split('.')[1],
  )
  expect(await asBruno(f, householdTvs(CASA))).toEqual([
    { id, pairedOn: FIXTURE_TODAY },
  ])
  await refuses(f.run(householdTvs(CASA), {}, AS_VERA))
  await refuses(f.run(revokeTv(CASA, id), {}, AS_VERA))
  await refuses(f.run(tvProfiles(deviceToken + 'x')))
  await f.ok(nameDevice(deviceToken, 'Pixel', true))
  await f.ok(nameDevice(deviceToken, 'Meu celular'))
  await f.ok(nameDevice(deviceToken, 'Pixel', true))
  expect(await f.ok(tvProfiles(deviceToken))).toHaveProperty(
    'deviceName',
    'Meu celular',
  )
  expect(await asBruno(f, householdTvs(CASA))).toMatchObject([
    { id, name: 'Meu celular' },
  ])
  await refuses(f.run(nameDevice(deviceToken, '   ')))
  const second = await asBruno(f, pairTv(CASA))
  await asBruno(f, revokeTv(CASA, id))
  await refuses(f.run(tvProfiles(deviceToken)))
  await refuses(f.run(tvDebrid(deviceToken)))
  expect(await f.ok(tvDebrid(second.deviceToken))).toEqual({ debrid: null })
  expect(await f.ok(tvProfiles(second.deviceToken))).toHaveProperty('profiles')
  await asBruno(f, deleteHousehold(casa))
  await asBruno(f, createHousehold({ name: 'Casa do Bruno', members: [] }))
  await refuses(f.run(tvProfiles(second.deviceToken)))
})

test('Finder TV: only Iara enables auto-skip, disables autoplay and changes her audio and subtitles', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const defaults = DEFAULT_AUDIO_PROFILE
  const iara = {
    ...defaults,
    preferredAudioLanguage: 'en',
    autoplay: false,
    autoSkip: true,
    maxResolution: 1080,
    subtitleStyle: 'yellow',
  } as const
  await asBruno(f, audioProfileSet({ person: 'iara', profile: iara }))
  const { profiles } = await f.ok(tvProfiles(token))
  const audio = profiles.map((p) => p.playbackProfile)
  expect(audio).toEqual([defaults, iara, defaults])
  expect(audio[0]?.autoSkip).toBe(false)
})

test('Finder TV: the picker shows the Avatar Iara chose, and the initial for the others (#1951)', async () => {
  const { f, token } = await viewingFixture(useFixture())
  await asBruno(f, avatarSet({ person: 'iara', avatar: 'anime/amber' }))
  const { profiles } = await f.ok(tvProfiles(token))
  expect(profiles.map((p) => p.avatar.id)).toEqual([
    undefined,
    'anime/amber',
    undefined,
  ])
  expect(profiles[1]?.avatar.initial).toBe('I')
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
  await asBruno(f, removeHouseholdMember(member))
  await refuses(f.run(tvShelves(token, 'iara')))
  await refuses(f.run(tvSession(token, ['bruno', 'iara'])))
})

test('Finder TV: even two guests can watch together, and only this TV can confirm its own list', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const { deviceToken: other } = await asBruno(f, pairTv(CASA))
  const attendees = ['iara', 'teo']
  const { session, films } = await f.ok(tvSession(token, attendees))
  const film = films[0]!.id
  expect(films[0]).not.toHaveProperty('evidence')
  const request = { attendees, household: CASA }
  const web = await asBruno(f, recommendSession(request))
  await refuses(f.run(tvTonight(token, web.session.id, web.films[0]!.id)))
  await refuses(f.run(tvTonight(other, session, film)))
  await refuses(f.run(tvTonight(token, session, 'tt9999999')))
  await f.ok(tvTonight(token, session, film))
  expect(await f.ok(sessionTonight(session))).toMatchObject({ film })
})

test('Finder TV: the home leads with a trailer where TMDB has one and lists the Lançamentos it can play', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const tmdb = { FILMES_TMDB_CHAVE: 'x', FILMES_GRAVACOES: RECORDINGS }
  const home = async (person: string) =>
    (await f.ok(tvShelves(token, person), tmdb)).shelves
  const [bruno, iara] = [await home('bruno'), await home('iara')]
  const lead = (rows: typeof bruno) =>
    rows.find((row) => row.slug === 'para-voce')?.films[0]
  expect(lead(bruno)).toMatchObject({
    id: 'tt9000104',
    trailer: 'https://www.youtube.com/watch?v=hOrAsPtBr01',
  })
  expect(lead(iara)).not.toHaveProperty('trailer')
  // Guardiões: Hora Final and Longe Demais joined the Catálogo when the
  // list was read (#2459).
  const releases = iara.find((row) => row.slug === 'lancamentos')
  expect(releases?.films.map((film) => film.id)).toEqual([
    'tt9200601',
    'tt9000701',
    'tt9000601',
    'tt9200602',
  ])
  // The original title the Lançamentos page shows comes along (#1971).
  expect(releases?.films.map((film) => film.originalTitle)).toEqual([
    'Guardians: Final Hour',
    null,
    'Small Miracles',
    'Too Far Gone',
  ])
})

// The films of the fixture a child of 12 may see: a rating at or under 12
// in `classificacoes.csv`, ClassInd first (#1957). Fronteira (R), Barulho
// (15), Explosão Final (16) and Ficha Completa (ClassInd 14) are out, and
// so is every film with no rating.
const UP_TO_12 = new Set(
  'tt9000101 tt9000102 tt9000103 tt9000104 tt9000105 tt9000202 tt9000203 tt9000303 tt9000403 tt9000503'.split(
    ' ',
  ),
)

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

test('Finder: a child profile is "Infantil" and sees and plays only what her age allows, the youngest in a group', async () => {
  const { f, token } = await viewingFixture(useFixture())
  // Born in 2013: 12 on the fixture's day (#1116).
  await asBruno(f, childBirthYearSet({ person: 'teo', birthYear: 2013 }))
  const { profiles } = await f.ok(tvProfiles(token))
  const child = { age: 12, maxRating: '12' }
  expect(profiles.find((p) => p.person === 'teo')).toMatchObject({ child })
  expect(profiles.find((p) => p.person === 'bruno')).not.toHaveProperty('child')
  const { shelves, unfinished } = await f.ok(tvShelves(token, 'teo'))
  const shown = [...unfinished, ...shelves.flatMap((row) => row.films)]
  expect(shown.length).toBeGreaterThan(0)
  for (const film of shown) expect(UP_TO_12).toContain(film.id)
  const found = async (person: string) =>
    (await f.ok(tvSearch(token, person, 'Fronteira'))).films.map((m) => m.id)
  expect(await found('bruno')).toContain('tt9000401')
  expect(await found('teo')).not.toContain('tt9000401')
  const group = await f.ok(tvSession(token, ['bruno', 'teo']))
  expect(group.films.length).toBeGreaterThan(0)
  for (const film of group.films) expect(UP_TO_12).toContain(film.id)
  // In the group's home, the chooser's rows and progress keep to Teo too.
  const adult = await f.ok(tvShelves(token, 'bruno'))
  const allOf = (rows: typeof adult) => [
    ...rows.unfinished,
    ...rows.shelves.flatMap((row) => row.films),
  ]
  expect(allOf(adult).some((film) => !UP_TO_12.has(film.id))).toBe(true)
  const together = await f.ok(
    tvShelves(token, 'bruno', undefined, ['bruno', 'teo']),
  )
  expect(allOf(together).length).toBeGreaterThan(0)
  for (const film of allOf(together)) expect(UP_TO_12).toContain(film.id)
  await refuses(f.run(tvShelves(token, 'bruno', undefined, ['bruno', 'vera'])))
  const plays = (people: string[], film: string) =>
    f.ok(childMayPlay(people, film))
  expect(await plays(['bruno'], 'tt9000401')).toBe(true)
  expect(await plays(['bruno', 'teo'], 'tt9000401')).toBe(false)
  expect(await plays(['bruno', 'teo'], 'tt9000104')).toBe(true)
  // A younger child narrows the group: at 9 she keeps to L.
  await asBruno(f, childBirthYearSet({ person: 'iara', birthYear: 2016 }))
  expect(await plays(['teo', 'iara'], 'tt9000104')).toBe(false)
  expect(await plays(['teo', 'iara'], 'tt9000101')).toBe(true)
})

async function viewingFixture(f: Fixture) {
  const { deviceToken: token } = await asBruno(f, pairTv(CASA))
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

test('removing a viewer invalidates the selection without revoking the TV', async () => {
  const { f, token, film, watched } = await viewingFixture(useFixture())
  const group = ['bruno', 'iara']
  const viewers = group.map((person) => ({ person }))
  const saved = await f.ok(tvPosition(token, group, film, 500, [0, 0]))
  await asBruno(f, removeHouseholdMember(member))
  for (const result of [
    await f.run(playbackCredential(CASA, group, token)),
    await f.run(tvPosition(token, group, film)),
    await f.run(tvPosition(token, group, film, 900, saved.revisions)),
    await f.run(tvWatched(token, film, viewers)),
  ])
    expect(result.output).toMatchObject({ error: { code: 'invalid_usage' } })
  for (const person of group) expect(await watched(person)).toHaveLength(0)
  await asBruno(f, addHouseholdMember(member))
  expect(await f.ok(tvPosition(token, group, film))).toEqual(saved)
})

test('poster progress follows the newest save even after rewinding or finishing', async () => {
  const { f, film } = await viewingFixture(useFixture())
  const path = 'people/bruno.md'
  const original = f.docs.read(path)
  const save = (position: number) =>
    f.docs.write(
      path,
      original.replace(
        '---',
        `---
playback_positions:
  - { film: ${film}, household: ${CASA}, position: ${position}, duration: 100000 }
  - { film: ${film}, household: ${CASA}, position: 80000, duration: 100000 }`,
      ),
    )
  save(49000)
  expect(await asBruno(f, playbackPositions())).toMatchObject({
    [film]: { fraction: 0.49 },
  })
  save(0)
  expect(await asBruno(f, playbackPositions())).toEqual({})
  // Past its length, the poster has no bar: a fraction is only strictly between 0 and 1.
  save(120_000)
  expect(
    (await asBruno(f, playbackPositions()))[film]?.fraction,
  ).toBeUndefined()
})

test('playback position follows the group and rejects replay after completion', async () => {
  const { f, token, film, watched } = await viewingFixture(useFixture())
  const { deviceToken: tv } = await f.ok(pairTv(CASA, true), {}, AS_BRUNO)
  const position = () => asBruno(f, playbackPositions(film))
  await refuses(f.run(tvPosition(tv, ['vera'], film, 1000, [0])))
  await f.ok(tvPosition(token, both, film, 1000, [0, 0]))
  expect((await f.ok(tvPosition(tv, both, film))).position).toBe(1000)
  await f.ok(tvPosition(tv, ['bruno'], film, 0, [1]))
  expect(await position()).toEqual({})
  await f.ok(tvPosition(tv, ['bruno'], film, 900, [2]))
  expect(await asBruno(f, playbackPositions())).toMatchObject({
    [film]: { household: CASA, position: 900, fraction: 900 / 7_560_000 },
  })
  await f.ok(
    tvPosition(tv, ['bruno'], 'tt9000104', 49_000, [0], '', 'bruno', 100_000),
  )
  expect(await asBruno(f, playbackPositions())).toMatchObject({
    [film]: { position: 900 },
    tt9000104: { fraction: 0.49 },
  })
  expect(await f.ok(playbackPositions(), {}, AS_VERA)).toEqual({})
  await f.ok(tvPosition(tv, ['bruno'], film, 0, [3]))
  await f.ok(tvWatched(token, film, [{ person: 'bruno', rating: 8 }]))
  await refuses(f.run(tvPosition(token, both, film, 1000, [0, 0])))
  expect(await position()).toEqual({})
  expect((await f.ok(tvShelves(tv, 'iara'))).unfinished).toHaveLength(1)
  expect(await watched('bruno')).toMatchObject([{ film, rating: 4 }])
})

test('Continuar assistindo keeps the length she played, Remover hides a title until she plays it again, and a series comes from her episodes', async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  const length = 5_400_000
  const play = (position: number, revision: number, duration?: number) =>
    tvPosition(
      token,
      ['iara'],
      film,
      position,
      [revision],
      '',
      'iara',
      duration,
    )
  const unfinished = async () =>
    (await f.ok(tvShelves(token, 'iara'))).unfinished
  await refuses(f.run(play(1000, 0, 0)))
  await f.ok(play(2_400_000, 0, length))
  expect(await unfinished()).toMatchObject([
    { id: film, position: 2_400_000, lengthMs: length },
  ])
  await f.ok(dismissPlayback(token, 'iara', film))
  expect((await unfinished()).find((t) => t.id === film)).toMatchObject({
    dismissed: true,
  })
  await f.ok(play(2_500_000, 1, length))
  expect(
    (await unfinished()).find((t) => t.id === film)?.dismissed,
  ).toBeUndefined()
  await f.ok(
    markEpisodes({ person: 'iara', show: VILA, episodes: ['tt9050711'] }),
  )
  expect((await unfinished()).find((t) => t.id === VILA)).toMatchObject({
    episode: { code: 'T1E2' },
  })
  await f.ok(dismissPlayback(token, 'iara', VILA))
  expect((await unfinished()).find((t) => t.id === VILA)).toBeUndefined()
})

test("the web home's Continuar assistindo is the TV's: the same titles, with the length she played, Remover and her series", async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  const play = (id: string, position: number) =>
    tvPosition(token, ['bruno'], id, position, [0], '', 'bruno', 6_000_000)
  await f.ok(play(film, 2_400_000))
  await f.ok(play('tt9000302', 60_000))
  await f.ok(play('tt9000303', 3_000_000))
  await f.ok(dismissPlayback(token, 'bruno', 'tt9000303'))
  await f.ok(
    markEpisodes({ person: 'bruno', show: VILA, episodes: ['tt9050711'] }),
  )
  const tv = (await f.ok(tvShelves(token, 'bruno'))).unfinished
  const web = await f.ok(unfinishedFilms(), {}, AS_BRUNO)
  // The TV's carry the backdrop besides.
  expect(tv).toMatchObject(web)
  expect(web).toMatchObject([
    { id: 'tt9000303', position: 3_000_000, dismissed: true },
    { id: 'tt9000302', position: 60_000, lengthMs: 6_000_000 },
    { id: film, position: 2_400_000, lengthMs: 6_000_000, year: 2017 },
    { id: VILA, kind: 'show', episode: { code: 'T1E2' } },
  ])
})

test("Remover on the web is the TV's: her signed-in removal drops the title from both rows and its poster bar, the TV still resumes it, and playing brings it back", async () => {
  const { f, token, film } = await viewingFixture(useFixture())
  const play = (position: number, revision: number) =>
    tvPosition(
      token,
      ['bruno'],
      film,
      position,
      [revision],
      '',
      'bruno',
      6_000_000,
    )
  await f.ok(play(2_400_000, 0))
  await refuses(f.run(dismissPlayback(casa, 'iara', film), {}, AS_BRUNO))
  await f.ok(dismissPlayback(casa, 'bruno', film), {}, AS_BRUNO)
  const tv = (await f.ok(tvShelves(token, 'bruno'))).unfinished
  const row = await f.ok(unfinishedFilms(), {}, AS_BRUNO)
  expect(tv.find((t) => t.id === film)).toMatchObject({ dismissed: true })
  expect(row.find((t) => t.id === film)).toMatchObject({ dismissed: true })
  const saved = await f.ok(playbackPositions(film), {}, AS_BRUNO)
  expect(saved).toMatchObject({
    [film]: { dismissed: true, position: 2_400_000 },
  })
  // Removed, no poster shows how far she got.
  expect(saved[film]?.fraction).toBeUndefined()
  // The TV and the APK resume it as before (#1973); only her signed-in browser starts over.
  const read = await f.ok(tvPosition(token, ['bruno'], film), {}, AS_BRUNO)
  expect(read).toMatchObject({ position: 2_400_000, revisions: [1] })
  const web = await f.ok(tvPosition(casa, ['bruno'], film), {}, AS_BRUNO)
  expect(web).toMatchObject({ position: 0, revisions: [1] })
  await f.ok(play(60_000, 1))
  const back = await f.ok(unfinishedFilms(), {}, AS_BRUNO)
  expect(back.find((t) => t.id === film)?.dismissed).toBeUndefined()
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

async function browserGroup(f: Fixture, locked = false) {
  await asBruno(f, addHouseholdMember({ ...casa, person: 'vera' }))
  await asBruno(f, setHouseholdLogin(CASA, ...credentials))
  const access = await f.ok(signInHousehold(...credentials))
  const proofs = new Map<string, string>()
  const browser = { ...access, browser: 'first', proofs }
  const attendees = ['bruno', 'vera']
  if (locked) {
    for (const person of attendees) {
      const account = await signUp(f, person, person)
      await f.ok(setProfilePin(person, '0482'), {}, account)
      await refuses(f.run(tvSession(browser, attendees)))
      const { unlock } = await f.ok(unlockProfile(access, person, '0482'))
      proofs.set(person, unlock)
    }
  }
  const { session, films } = await f.ok(tvSession(browser, attendees))
  const film = films[0]!.id
  const viewers = attendees.map((person) => ({ person }))
  return { browser, attendees, session, film, viewers }
}

test.each(['edited', 'removed', 'closed', 'PIN reset'])(
  'Casa browser rejects the whole group after the session is %s',
  async (change) => {
    const f = useFixture()
    const { browser, attendees, session, film, viewers } = await browserGroup(
      f,
      change === 'PIN reset',
    )
    await f.ok(restoreGroup(browser, session, attendees))
    await f.ok(tvTonight(browser, session, film, attendees))
    if (change === 'edited') {
      await asBruno(f, editSessionAttendees(session, ['bruno', 'teo']))
      await refuses(f.run(restoreGroup(browser, session, attendees)))
      // Restoring the original viewers does not restore the saved version.
      await asBruno(f, editSessionAttendees(session, attendees))
    } else if (change === 'removed')
      await asBruno(f, removeHouseholdMember({ ...casa, person: 'vera' }))
    else if (change === 'PIN reset')
      await f.ok(setProfilePin('vera', '6421'), {}, AS_VERA)
    else await asBruno(f, recordFeedback({ session, film: null }))
    await refuses(f.run(restoreGroup(browser, session, attendees)))
    await refuses(f.run(playbackCredential(CASA, attendees, browser, session)))
    await refuses(f.run(tvTonight(browser, session, film, attendees)))
    await refuses(f.run(tvWatched(browser, film, viewers, undefined, session)))
    await refuses(
      f.run(tvPosition(browser, attendees, film, 456, [0, 0], session)),
    )
    for (const owner of attendees) {
      expect(await f.ok(playbackPositions(film), {}, { owner })).toEqual({})
      const { seen } = await f.ok(personView(owner))
      expect(seen.some((entry) => entry.source === 'Finder TV')).toBe(false)
    }
  },
)

test('Casa browser binds the full group to its own session and saves every position', async () => {
  const f = useFixture()
  const { browser, attendees, session, film, viewers } = await browserGroup(f)
  const other = { ...browser, browser: 'other' }
  await refuses(f.run(tvTonight(browser, session, film)))
  await refuses(f.run(tvWatched(other, film, viewers, undefined, session)))
  await refuses(f.run(tvPosition(other, attendees, film, 123, [0, 0], session)))
  await refuses(
    f.run(tvWatched(browser, film, viewers.slice(0, 1), undefined, session)),
  )
  await refuses(f.run(tvPosition(browser, attendees, film, 123, [0, 0], '')))
  await refuses(f.run(tvWatched(browser, film, viewers, undefined, '')))
  await f.ok(tvTonight(browser, session, film, attendees))
  const reversed = attendees.toReversed()
  const group = (ms?: number, rev?: number[], who?: string) =>
    tvPosition(browser, reversed, film, ms, rev, session, who)
  const resume = (who: string) => group(undefined, undefined, who)
  const saved = (position: number, revisions: number[]) => ({
    film,
    position,
    revisions,
  })
  await f.ok(tvPosition(browser, ['vera'], film, 123, [0], ''))
  expect(await f.ok(resume('bruno'))).toEqual(saved(0, [1, 0]))
  await refuses(f.run(resume('iara')))
  expect(await f.ok(group())).toEqual(saved(123, [1, 0]))
  await f.ok(tvPosition(browser, ['bruno'], film, 456, [0], ''))
  expect((await f.ok(resume('bruno'))).position).toBe(456)
  await refuses(f.run(group(0, [1, 0])))
  expect(await f.ok(group())).toEqual(saved(123, [1, 1]))
  const personal = await asBruno(f, playbackPositions(film))
  expect(personal[film]).toMatchObject({ household: CASA, position: 456 })
  await f.ok(group(0, [1, 1]))
  const day = '2026-11-19'
  const report = tvWatched(browser, film, viewers, day, session)
  await f.ok(report)
  const pause = { ...browser, checkpoint: 'pause' }
  const exit = { ...browser, previous: 'pause' }
  await f.ok(tvPosition(pause, reversed, film, 789, [2, 2], session))
  await refuses(f.run(tvPosition(exit, ['vera'], film, 900, [2], '')))
  const rated = [{ person: 'bruno', rating: 9 }, { person: 'vera' }]
  await f.ok(tvWatched(browser, film, rated, day, session))
  await f.ok(report)
  expect(await f.ok(group())).toEqual(saved(789, [3, 3]))
  for (const person of attendees) {
    const { seen } = await f.ok(personView(person))
    expect(seen.filter((entry) => entry.source === 'Finder TV')).toMatchObject([
      { film, watched: day, rating: person === 'bruno' ? 4.5 : null },
    ])
  }
  await f.ok(tvPosition(browser, ['bruno'], film, 0, [3], ''))
  // Vera still has the pause. Bruno advanced elsewhere, so neither may change.
  const close = (r: number) =>
    tvPosition(exit, reversed, film, 900, [2, r], session)
  await refuses(f.run(close(2)))
  await refuses(f.run(close(3)))
  expect(await f.ok(group())).toEqual(saved(789, [3, 4]))
  expect(await asBruno(f, playbackPositions(film))).toEqual({})
})

test('Casa login grants playback and shelves to current members until a Dono resets it', async () => {
  const { f, token, watched } = await viewingFixture(useFixture())
  const set = setHouseholdLogin(CASA, ...credentials)
  await refuses(f.run(set, {}, AS_VERA))
  await refuses(f.run(set, {}, { owner: 'iara' }))
  await asBruno(f, set)
  await refuses(f.run(signInHousehold('sala-azul', 'outra senha comprida')))
  const access = await f.ok(signInHousehold('Sala-Azul', credentials[1]))
  const roster = async () =>
    (await f.ok(sharedProfiles(access))).profiles.map((p) => p.person)
  expect(await roster()).toEqual(['bruno', 'iara', 'teo'])
  const { shelves } = await f.ok(sharedShelves(access, 'iara'))
  expect(shelves[0]?.films[0]).toHaveProperty('id')
  await refuses(f.run(sharedShelves(access, 'vera')))
  const browser = { ...access, browser: 'first' }
  const attendees = ['iara', 'teo']
  for (const ids of [['iara', 'vera'], ['bruno'], ['bruno', 'bruno']])
    await refuses(f.run(tvSession(browser, ids)))
  const { session, films } = await f.ok(tvSession(browser, attendees))
  expect(films).toEqual((await f.ok(tvSession(token, attendees))).films)
  expect(films[0]).not.toHaveProperty('evidence')
  const film = films[0]!.id
  const other = { ...access, browser: 'other' }
  await refuses(f.run(tvTonight(other, session, film, attendees)))
  await f.ok(tvTonight(browser, session, film, attendees))
  const play = playbackCredential(CASA, attendees, browser, session)
  const viewer = { person: 'iara', rating: 8 }
  const report = tvWatched(browser, film, [viewer], undefined, '')
  await f.ok(play)
  await f.ok(report)
  await asBruno(f, removeHouseholdMember(member))
  expect(await roster()).toEqual(['bruno', 'teo'])
  await refuses(f.run(tvSession(browser, attendees)))
  expect(await watched()).toMatchObject([{ film, rating: 4 }])
  await refuses(f.run(sharedShelves(access, 'iara')))
  await refuses(f.run(report))
  await refuses(f.run(play))
  await asBruno(f, addHouseholdMember(member))
  expect(await roster()).toContain('iara')
  expect(await watched()).toMatchObject([{ film, rating: 4 }])
  await signUp(f, 'bruno', 'Bruno')
  await f.ok(setProfilePin('iara', '0482'), {}, AS_BRUNO)
  await refuses(f.run(tvSession(browser, attendees)))
  const { unlock } = await f.ok(unlockProfile(access, 'iara', '0482'))
  const unlocked = { ...browser, proofs: new Map([['iara', unlock]]) }
  await f.ok(tvSession(unlocked, attendees))
  await refuses(f.run(sharedShelves(access, 'iara')))
  await f.ok(sharedShelves(access, 'iara', unlock))
  const replacement = ['sala-verde', 'nova senha comprida'] as const
  await f.ok(setHouseholdLogin(CASA, ...replacement), {}, AS_BRUNO)
  await refuses(f.run(tvSession(unlocked, attendees)))
  await refuses(f.run(sharedProfiles(access)))
  await refuses(f.run(report))
  await refuses(f.run(sharedShelves(access, 'bruno')))
  await refuses(f.run(signInHousehold(...credentials)))
  await f.ok(signInHousehold(...replacement))
})

test('a Casa password needs 4 characters after trimming, up to 128', async () => {
  const f = useFixture()
  const set = (password: string) => setHouseholdLogin(CASA, 'sala', password)
  for (const short of ['abc', ' abc ', 'x'.repeat(129)])
    await refuses(f.run(set(short), {}, AS_BRUNO))
  await f.ok(set('ab12'), {}, AS_BRUNO)
  await refuses(f.run(signInHousehold('sala', 'ab13')))
  const access = await f.ok(signInHousehold('sala', 'ab12'))
  expect(access.household).toBe(CASA)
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

const target = { episode: 'tt9050712', season: 1, number: 2 }
test('episode position follows each viewer across devices and seasons', async () => {
  const { f, token } = await viewingFixture(useFixture())
  const bruno = ['bruno']
  const next = { episode: 'tt9050713', season: 2, number: 1 }
  const titles = new Map([[VILA, new Set(['T2E1', 'T1E2', 'T8E1'])]])
  const cast = await f.ok(castTitles(CASA, ['teo'], token, () => titles))
  expect(cast.map((t) => t.item)).toMatchObject([target, next])
  const group = (ms?: number, rev?: number[]) =>
    tvPosition(token, both, VILA, ms, rev, target, 'iara')
  await f.ok(tvPosition(token, bruno, VILA, 12000, [0], target))
  expect((await asBruno(f, playbackPositions(VILA)))[VILA]).toMatchObject({
    episode: target.episode,
    position: 12000,
  })
  expect((await f.ok(group())).position).toBe(0)
  await f.ok(tvPosition(token, ['iara'], VILA, 34000, [0], target))
  expect((await f.ok(group())).position).toBe(34000)
  await f.ok(tvPosition(token, ['iara'], VILA, 56000, [1], next))
  expect(await f.ok(group())).toMatchObject({ position: 0, revisions: [1, 2] })
  await refuses(f.run(group(41234, [2, 1])))
  const read = tvPosition(casa, bruno, VILA, undefined, undefined, target)
  await f.ok(group(41234, [1, 2]))
  const point = { position: 41234, revisions: [2] }
  expect(await asBruno(f, read)).toMatchObject(point)
  const shelf = async (person: string) =>
    (await f.ok(tvShelves(token, person))).unfinished
  const paused = [{ id: VILA, episode: target, position: 41234 }]
  expect(await shelf('iara')).toMatchObject(paused)
  const done = { ...target, completed: true }
  const finish = tvPosition(token, bruno, VILA, 0, [2], done)
  await f.ok(finish)
  await refuses(f.run(finish))
  await refuses(f.run(group(15000, [2, 3])))
  expect(await shelf('iara')).toMatchObject(paused)
  expect(await shelf('bruno')).toMatchObject([{ episode: next, position: 0 }])
  const finale = { ...done, episode: 'tt9050715', season: 3, number: 1 }
  await f.ok(tvPosition(token, bruno, VILA, 0, [3], finale))
  expect(await shelf('bruno')).toEqual([])
})

const day = '2026-10-01'
const at = Date.parse(day + 'T17:00Z')
const viewer = { person: 'iara', day }
const offline = (film: string) => ({ ...viewer, film, id: crypto.randomUUID() })

test.each([true, false])(
  'offline progress follows viewing time, phone first %s',
  async (first) => {
    const { f, token, film, watched } = await viewingFixture(useFixture())
    const { deviceToken: tv } = await asBruno(f, pairTv(CASA))
    const event = { ...offline(film), at, position: 8000 }
    const latest = { ...offline(film), at: at + 5000, position: 300 }
    const a = tvSync(token, event)
    const b = tvSync(tv, latest)
    for (const op of first ? [a, b, a] : [b, a, b]) await f.ok(op)
    const done = { completed: true, position: 0, rating: 8 }
    const report = tvSync(token, { ...offline(film), ...done })
    await f.ok(report)
    await f.ok(tvSync(token, { ...offline(film), ...done, rating: 9, at: 1 }))
    await f.ok(report)
    expect(await watched()).toMatchObject([{ film, watched: day, rating: 4.5 }])
    const read = tvPosition(tv, [event.person], film)
    const saved = await f.ok(read, { FILMES_MAINTENANCE: '1' })
    expect(saved).toMatchObject({ position: 300, revisions: [first ? 2 : 1] })
  },
)
test('offline episode advances once and its receipt survives catalog removal', async () => {
  const { f, token, film: movie } = await viewingFixture(useFixture())
  const { deviceToken: tv } = await asBruno(f, pairTv(CASA))
  const person = 'iara'
  const pause = { ...offline(VILA), at, target, position: 8900 }
  await f.ok(tvSync(token, pause))
  const shelf = async () => (await f.ok(tvShelves(tv, person))).unfinished
  expect(await shelf()).toMatchObject([{ episode: target, position: 8900 }])
  const end = { target, position: 0, completed: true, rating: 8, at: at + 9000 }
  const done = tvSync(token, { ...offline(VILA), ...end })
  await f.ok(done)
  await f.ok(done)
  const episode = { episode: 'tt9050713' }
  expect(await shelf()).toMatchObject([{ episode, position: 0 }])
  const { shows } = await f.ok(progress({ person }))
  expect(shows).toMatchObject([{ show: VILA, date: day, watched: 1 }])
  using db = new DatabaseSync(f.database)
  db.prepare('DELETE FROM episodios WHERE id=?').run(target.episode)
  await f.ok(done)
  await refuses(f.run(tvSync(token, { ...offline(VILA), ...end })))
  await f.ok(tvSync(token, { ...offline(movie), position: 300, at }))
  expect((await f.ok(tvPosition(token, [person], movie))).position).toBe(300)
})

test.each(['older first', 'newer first', 'TV', 'history'])(
  'offline ratings follow viewing time after %s',
  async (order) => {
    const { f, token, film, watched, report } =
      await viewingFixture(useFixture())
    const day = FIXTURE_TODAY
    const now = Date.parse(day + 'T15:00Z')
    const person = 'iara'
    const sync = async (rating: number, at?: number) => {
      const done = { day, position: 0, completed: true, rating, at }
      await f.ok(tvSync(token, { ...offline(film), ...done }))
      await f.ok(tvSync(token, { ...offline(VILA), target, ...done }))
    }
    const older = () => sync(3, Date.parse(day + 'T10:00Z'))
    if (order === 'older first') await older()
    if (order === 'TV' || order === 'history') {
      await sync(4, now - 21600000)
      const edit = { person, kind: 'seen', id: film, rating: '9/10' } as const
      const mark = { person, show: VILA, episodes: [target.episode], rating: 9 }
      await f.ok(
        Effect.gen(function* () {
          yield* TestClock.setTime(now)
          if (order === 'TV') yield* report(day, 9)
          else yield* personEdit(edit)
          yield* markEpisodes(mark)
        }).pipe(Effect.provide(TestClock.layer())),
      )
    } else await sync(9, now)
    if (order !== 'older first') await older()
    await sync(2)
    await sync(1, now)
    const check = async (score: number) => {
      const entry = { watched: day, rating: score / 2 }
      expect.soft(await watched()).toMatchObject([entry])
      const history = f.docs.read('episodes/iara.md')
      expect.soft(history).toContain('(tt9050712) · nota ' + score)
    }
    await check(9)
    await sync(7, now + 1000)
    await check(7)
  },
)

test('phone episodes match the recorded season and retain titles without translated details', async () => {
  const f = useFixture()
  const { deviceToken } = await asBruno(f, pairTv(CASA))
  const list = (season: number) =>
    f.ok(tvEpisodes(deviceToken, 'iara', VILA, season), {
      FILMES_GRAVACOES: join(ROOT, 'tests/fixture/gravacoes'),
      FILMES_TMDB_CHAVE: 'fixture',
    })
  const { episodes } = await list(2)
  expect(episodes).toMatchObject([
    {
      episode: 'tt9050713',
      title: 'O inverno chega',
      still: 'https://image.tmdb.org/t/p/w300/winter.jpg',
      synopsis: 'A vila enfrenta uma tempestade.',
    },
    { episode: 'tt9050714', title: 'O Farol' },
  ])
  expect(episodes[1]).not.toHaveProperty('synopsis')
  expect(episodes[1]).not.toHaveProperty('still')
  expect((await list(3)).episodes).toMatchObject([
    { episode: 'tt9050715', title: 'Despedida' },
  ])
})

test('a manual rating conflict keeps the saved Assistida until the author chooses against its current value', async () => {
  const { f, token, film, watched } = await viewingFixture(useFixture())
  const { deviceToken: other } = await asBruno(f, pairTv(CASA))
  const event = {
    ...offline(film),
    at,
    completed: true,
    position: 0,
    manual: true,
    rating: 8,
  }
  const local = { ...event, id: crypto.randomUUID(), rating: 5 }
  await f.ok(tvSync(token, event))
  expect(await f.ok(tvSync(other, local))).toMatchObject({ conflict: 8 })
  expect(await watched()).toMatchObject([{ film, rating: 4 }])
  const third = {
    ...event,
    id: crypto.randomUUID(),
    expectedRating: 8,
    rating: 9,
  }
  await f.ok(tvSync(token, third))
  expect(
    await f.ok(tvSync(other, { ...local, expectedRating: 8 })),
  ).toMatchObject({ conflict: 9 })
  await f.ok(tvSync(other, { ...local, expectedRating: 9 }))
  await f.ok(tvSync(token, event))
  expect(await watched()).toMatchObject([{ film, rating: 2.5 }])
})
