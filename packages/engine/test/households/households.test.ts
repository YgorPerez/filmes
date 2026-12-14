import { type Effect } from 'effect'
import { expect, test, describe } from 'vite-plus/test'
import {
  addHouseholdMember,
  type EngineServices,
  type Run,
  createHousehold,
  deleteHousehold,
  listHouseholds,
  readHousehold,
  recommendSession,
  removeHouseholdMember,
  renameHousehold,
  editSessionAttendees,
  listSessions,
  sessionRedoRequest,
  setHouseholdDefaults,
  householdHistory,
  recordFeedback,
  satisfactionNow,
  type FeedbackRequest,
  type RecommendSessionRequest,
  block,
  follow,
  signIn,
  type RunOptions,
  addToHouseholdList,
  dueNotifications,
  householdArrivals,
  importImdb,
  removeFromHouseholdList,
  setHouseholdServices,
} from '../../src/index.ts'
import { useFixture, type Fixture, FIXTURE_TODAY } from '../fixture.ts'
import { DatabaseSync } from 'node:sqlite'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { recordingsCopy } from '../sources/support.ts'

const AS_BRUNO = { owner: 'bruno' }

const AS_VERA = { owner: 'vera' }

// Households

const CASA_DO_BRUNO = {
  household: 'casa-do-bruno',
  name: 'Casa do Bruno',
  members: ['bruno', 'iara', 'teo'],
  createdBy: 'bruno',
  createdOn: '2026-11-01',
  defaults: {},
  services: [],
}

async function errorOf(outcome: ReturnType<Fixture['run']>) {
  const result = await outcome
  expect(result.exitCode).not.toBe(0)
  return result.exitCode === 0 ? null : result.output.error
}

test('reads the fixture Casa to a Dono who is a member', async () => {
  const fixture = useFixture()
  expect(
    await fixture.ok(
      readHousehold({ household: 'casa-do-bruno' }),
      undefined,
      AS_BRUNO,
    ),
  ).toEqual(CASA_DO_BRUNO)
})

test('a Dono who is not a member neither sees nor edits the Casa', async () => {
  const fixture = useFixture()
  const asVera = <A, E>(effect: Effect.Effect<A, E, EngineServices | Run>) =>
    errorOf(fixture.run(effect, undefined, AS_VERA))
  const unknown = {
    code: 'unknown_household',
    message: "nenhuma Casa 'casa-do-bruno'",
  }
  expect(await asVera(readHousehold({ household: 'casa-do-bruno' }))).toEqual(
    unknown,
  )
  expect(
    await asVera(
      renameHousehold({ household: 'casa-do-bruno', name: 'Minha' }),
    ),
  ).toEqual(unknown)
  expect(
    await asVera(
      addHouseholdMember({ household: 'casa-do-bruno', person: 'vera' }),
    ),
  ).toEqual(unknown)
  expect(await asVera(deleteHousehold({ household: 'casa-do-bruno' }))).toEqual(
    unknown,
  )
  expect(await fixture.ok(listHouseholds({}), undefined, AS_VERA)).toEqual({
    households: [],
  })
  expect(
    (
      await fixture.ok(
        readHousehold({ household: 'casa-do-bruno' }),
        undefined,
        AS_BRUNO,
      )
    ).name,
  ).toBe('Casa do Bruno')
})

test('a Pessoa who is not a Dono manages no Casa', async () => {
  const fixture = useFixture()
  expect(
    await errorOf(
      fixture.run(createHousehold({ name: 'Da Iara' }), undefined, {
        owner: 'iara',
      }),
    ),
  ).toEqual({
    code: 'invalid_usage',
    message: 'só um Dono cuida de uma Casa',
    reason: 'not_owner',
  })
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

test('creates a Casa with its creator in it, renames it and deletes it, keeping its Sessions', async () => {
  const fixture = useFixture()
  const created = await fixture.ok(
    createHousehold({ name: '  Amigos do Vôlei ', members: ['Quim', 'eu'] }),
    undefined,
    AS_VERA,
  )
  expect(created).toEqual({
    household: 'amigos-do-volei',
    name: 'Amigos do Vôlei',
    members: ['vera', 'quim', 'bruno'],
    createdBy: 'vera',
    createdOn: '2026-11-20',
    defaults: {},
    services: [],
  })
  const file = 'households/amigos-do-volei.md'
  expect(fixture.docs.read(file)).toBe(
    [
      '---',
      'name: Amigos do Vôlei',
      'members: [vera, quim, bruno]',
      'created_by: vera',
      'created_on: 2026-11-20',
      '---',
      '',
    ].join('\n'),
  )

  const again = await fixture.ok(
    createHousehold({ name: 'Amigos do vôlei' }),
    undefined,
    AS_BRUNO,
  )
  expect(again.household).toBe('amigos-do-volei-2')

  const renamed = await fixture.ok(
    renameHousehold({
      household: 'amigos-do-volei',
      name: 'Vôlei de domingo',
    }),
    undefined,
    AS_BRUNO,
  )
  expect(renamed).toEqual({ ...created, name: 'Vôlei de domingo' })

  const { session } = await fixture.ok(
    recommendSession({ attendees: ['bruno', 'quim'] }),
  )
  expect(
    await fixture.ok(
      deleteHousehold({ household: 'amigos-do-volei' }),
      undefined,
      AS_BRUNO,
    ),
  ).toEqual({ household: 'amigos-do-volei' })
  expect(fixture.docs.exists(file)).toBe(false)
  expect(fixture.docs.exists(`sessions/${session.id}.md`)).toBe(true)
  expect(
    (
      await errorOf(
        fixture.run(
          readHousehold({ household: 'amigos-do-volei' }),
          undefined,
          AS_BRUNO,
        ),
      )
    )?.code,
  ).toBe('unknown_household')
})

test('refuses a Casa without a name or with one too long', async () => {
  const fixture = useFixture()
  const reason = async (name: string) =>
    (await errorOf(fixture.run(createHousehold({ name }), undefined, AS_BRUNO)))
      ?.reason
  expect(await reason('   ')).toBe('name_required')
  expect(await reason('x'.repeat(61))).toBe('name_too_long')
})

test('adds and removes members; the last Dono member cannot leave', async () => {
  const fixture = useFixture()
  const asBruno = (effect: ReturnType<typeof addHouseholdMember>) =>
    fixture.ok(effect, undefined, AS_BRUNO)

  const added = await asBruno(
    addHouseholdMember({ household: 'casa-do-bruno', person: 'Vera' }),
  )
  expect(added.members).toEqual(['bruno', 'iara', 'teo', 'vera'])
  expect(
    (
      await asBruno(
        addHouseholdMember({ household: 'casa-do-bruno', person: 'vera' }),
      )
    ).members,
  ).toEqual(['bruno', 'iara', 'teo', 'vera'])
  expect(
    (
      await errorOf(
        fixture.run(
          addHouseholdMember({
            household: 'casa-do-bruno',
            person: 'ninguem',
          }),
          undefined,
          AS_BRUNO,
        ),
      )
    )?.code,
  ).toBe('unknown_person')

  // Vera is a member now: she manages it, and Bruno may leave.
  const left = await fixture.ok(
    removeHouseholdMember({ household: 'casa-do-bruno', person: 'bruno' }),
    undefined,
    AS_VERA,
  )
  expect(left.members).toEqual(['iara', 'teo', 'vera'])
  expect(
    (
      await errorOf(
        fixture.run(
          readHousehold({ household: 'casa-do-bruno' }),
          undefined,
          AS_BRUNO,
        ),
      )
    )?.code,
  ).toBe('unknown_household')

  expect(
    (
      await fixture.ok(
        removeHouseholdMember({ household: 'casa-do-bruno', person: 'teo' }),
        undefined,
        AS_VERA,
      )
    ).members,
  ).toEqual(['iara', 'vera'])
  expect(
    await errorOf(
      fixture.run(
        removeHouseholdMember({ household: 'casa-do-bruno', person: 'vera' }),
        undefined,
        AS_VERA,
      ),
    ),
  ).toEqual({
    code: 'invalid_usage',
    message: 'Vera é o último Dono de "Casa do Bruno": ponha outro Dono antes',
    reason: 'last_owner',
  })
  expect(
    (
      await errorOf(
        fixture.run(
          removeHouseholdMember({
            household: 'casa-do-bruno',
            person: 'quim',
          }),
          undefined,
          AS_VERA,
        ),
      )
    )?.reason,
  ).toBe('not_member')
})

test('a Pessoa in two Casas lists both, as a member Dono sees them', async () => {
  const fixture = useFixture()
  await fixture.ok(
    createHousehold({ name: 'Cinema da Iara', members: ['iara'] }),
    undefined,
    AS_BRUNO,
  )
  await fixture.ok(
    createHousehold({ name: 'Só da Vera', members: ['iara'] }),
    undefined,
    AS_VERA,
  )
  const names = async (person: string | undefined, as: { owner: string }) =>
    (
      await fixture.ok(
        listHouseholds(person === undefined ? {} : { person }),
        undefined,
        as,
      )
    ).households.map((h) => h.name)

  expect(await names('iara', AS_BRUNO)).toEqual([
    'Casa do Bruno',
    'Cinema da Iara',
  ])
  expect(await names('iara', AS_VERA)).toEqual(['Só da Vera'])
  expect(await names(undefined, AS_BRUNO)).toEqual([
    'Casa do Bruno',
    'Cinema da Iara',
  ])
})

test('keeps the fields a later version wrote', async () => {
  const fixture = useFixture()
  const file = 'households/casa-do-bruno.md'
  fixture.docs.write(
    file,
    fixture.docs
      .read(file)
      .replace(
        'created_on: 2026-11-01\n',
        'created_on: 2026-11-01\nlater_key:\n- 8\n',
      ),
  )
  await fixture.ok(
    renameHousehold({ household: 'casa-do-bruno', name: 'Lar' }),
    undefined,
    AS_BRUNO,
  )
  expect(fixture.docs.read(file)).toContain(
    'created_on: 2026-11-01\nlater_key: [8]\n',
  )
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
    setHouseholdDefaults({ household: 'casa-do-bruno', defaults: DEFAULTS }),
    undefined,
    AS_BRUNO,
  )

const sessionFile = (fixture: Fixture, id: string) =>
  fixture.docs.read(`sessions/${id}.md`)

test('a Casa keeps its defaults, as the Programa keys, and a Dono member edits them', async () => {
  const fixture = useFixture()
  expect(
    await fixture.ok(
      readHousehold({ household: 'casa-do-bruno' }),
      undefined,
      AS_BRUNO,
    ),
  ).toMatchObject({ defaults: {} })

  expect(await withDefaults(fixture)).toMatchObject({ defaults: DEFAULTS })
  expect(fixture.docs.read('households/casa-do-bruno.md')).toContain(
    'defaults:\n  moods: [leve]\n  no_moods: [assustador]\n  max_duration: 120\n  unseen: true\n  no_sad: true\n',
  )
  expect(
    await fixture.ok(
      readHousehold({ household: 'casa-do-bruno' }),
      undefined,
      AS_BRUNO,
    ),
  ).toMatchObject({ defaults: DEFAULTS })

  // No defaults at all: the key leaves the file.
  await fixture.ok(
    setHouseholdDefaults({ household: 'casa-do-bruno', defaults: {} }),
    undefined,
    AS_BRUNO,
  )
  expect(fixture.docs.read('households/casa-do-bruno.md')).not.toContain(
    'defaults',
  )
})

test('refuses defaults with a Clima outside moods.toml or a Restrição out of range, and a non-member', async () => {
  const fixture = useFixture()
  const refused = await fixture.run(
    setHouseholdDefaults({
      household: 'casa-do-bruno',
      defaults: { moods: ['inexistente'] },
    }),
    undefined,
    AS_BRUNO,
  )
  expect(refused.output).toMatchObject({ error: { code: 'invalid_usage' } })
  const badYears = await fixture.run(
    setHouseholdDefaults({
      household: 'casa-do-bruno',
      defaults: { since: 2000, until: 1990 },
    }),
    undefined,
    AS_BRUNO,
  )
  expect(badYears.output).toMatchObject({ error: { code: 'invalid_usage' } })
  const outsider = await fixture.run(
    setHouseholdDefaults({ household: 'casa-do-bruno', defaults: DEFAULTS }),
    undefined,
    AS_VERA,
  )
  expect(outsider.output).toMatchObject({
    error: { code: 'unknown_household' },
  })
})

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
    household: 'casa-do-bruno',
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

test('a field the request gives wins over the Casa default', async () => {
  const fixture = useFixture()
  await withDefaults(fixture)
  const opened = await fixture.ok(
    recommendSession({
      attendees: ['bruno', 'iara'],
      household: 'casa-do-bruno',
      moods: ['pra rir'],
      maxDuration: 200,
      unseen: false,
      count: 3,
    }),
    undefined,
    AS_BRUNO,
  )
  expect(opened.attendees).toEqual(['bruno', 'iara'])
  const asked = await fixture.ok(
    sessionRedoRequest(opened.session.id),
    undefined,
    AS_BRUNO,
  )
  expect(asked.moods).toEqual(['pra rir'])
  expect(asked.maxDuration).toBe(200)
  expect(asked.unseen).toBeFalsy()
  expect(asked).toMatchObject({ noMoods: ['assustador'], noSad: true })
})

test('a request the Casa already filled records the Casa and takes nothing more from it', async () => {
  const fixture = useFixture()
  await withDefaults(fixture)
  const opened = await fixture.ok(
    recommendSession({
      attendees: ['bruno'],
      household: 'casa-do-bruno',
      householdFilled: true,
      count: 3,
    }),
    undefined,
    AS_BRUNO,
  )
  expect(opened.attendees).toEqual(['bruno'])
  const id = opened.session.id
  expect(sessionFile(fixture, id)).toMatch(/\nhousehold: casa-do-bruno\n/)
  const asked = await fixture.ok(sessionRedoRequest(id), undefined, AS_BRUNO)
  expect(asked.moods ?? []).toEqual([])
  expect(asked.noSad).toBeFalsy()
})

test("a Casa the Dono is not in opens no Session; a deleted one stays on the Session's summary", async () => {
  const fixture = useFixture()
  const outsider = await fixture.run(
    recommendSession({ attendees: ['vera'], household: 'casa-do-bruno' }),
    undefined,
    AS_VERA,
  )
  expect(outsider.output).toMatchObject({
    error: { code: 'unknown_household' },
  })

  const opened = await fixture.ok(
    recommendSession({ attendees: [], household: 'casa-do-bruno', count: 3 }),
    undefined,
    AS_BRUNO,
  )
  const id = opened.session.id
  const summaryAs = async (owner: { owner: string }) =>
    (await fixture.ok(listSessions, undefined, owner)).sessions.find(
      (s) => s.id === id,
    )?.household
  // To a Dono outside it the Casa has no name, and is not said deleted.
  expect(await summaryAs(AS_VERA)).toEqual({
    household: 'casa-do-bruno',
    name: null,
    deleted: false,
  })
  await fixture.ok(
    deleteHousehold({ household: 'casa-do-bruno' }),
    undefined,
    AS_BRUNO,
  )
  expect(await summaryAs(AS_BRUNO)).toEqual({
    household: 'casa-do-bruno',
    name: null,
    deleted: true,
  })
})

test('a Session without a Casa has none on its summary', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['bruno'], count: 3 }),
    undefined,
    AS_BRUNO,
  )
  const { sessions } = await fixture.ok(listSessions, undefined, AS_BRUNO)
  expect(sessions.find((s) => s.id === opened.session.id)?.household).toBeNull()
  expect(sessionFile(fixture, opened.session.id)).not.toContain('household')
})

test('a Casa opens a Session, never redoes one', async () => {
  const fixture = useFixture()
  const opened = await fixture.ok(
    recommendSession({ attendees: ['bruno'], count: 3 }),
    undefined,
    AS_BRUNO,
  )
  const redo = await fixture.run(
    recommendSession({
      attendees: ['bruno'],
      session: opened.session.id,
      household: 'casa-do-bruno',
    }),
    undefined,
    AS_BRUNO,
  )
  expect(redo.output).toMatchObject({
    error: {
      code: 'invalid_usage',
      message: 'a Casa vale só ao abrir uma Sessão',
    },
  })
})

test('a Casa whose defaults are not a map, or hold an unknown key, is invalid data', async () => {
  const fixture = useFixture()
  const file = 'households/casa-do-bruno.md'
  const original = fixture.docs.read(file)
  const withDefaults = (yaml: string) =>
    fixture.docs.write(
      file,
      original.replace(
        'created_on: 2026-11-01\n',
        `created_on: 2026-11-01\n${yaml}`,
      ),
    )
  const read = () =>
    fixture.run(
      readHousehold({ household: 'casa-do-bruno' }),
      undefined,
      AS_BRUNO,
    )
  withDefaults('defaults: 3\n')
  expect((await read()).output).toMatchObject({
    error: { code: 'invalid_data' },
  })
  withDefaults('defaults:\n  colour: blue\n')
  expect((await read()).output).toMatchObject({
    error: { code: 'invalid_data' },
  })
})

test("the Casa's defaults keep the Painel's steps off the default, and a new Session starts there (#505)", async () => {
  const fixture = useFixture()
  const set = await fixture.ok(
    setHouseholdDefaults({
      household: 'casa-do-bruno',
      defaults: {
        moods: ['leve'],
        panel: { popularity: 4, tone: 3, era: 5 },
      },
    }),
    undefined,
    AS_BRUNO,
  )
  // tone 3 is its default step: not a default of the Casa.
  expect(set.defaults).toEqual({
    moods: ['leve'],
    panel: { popularity: 4, era: 5 },
  })
  expect(fixture.docs.read('households/casa-do-bruno.md')).toContain(
    'defaults:\n  moods: [leve]\n  panel: {popularity: 4, era: 5}\n',
  )
  expect(
    await fixture.ok(
      readHousehold({ household: 'casa-do-bruno' }),
      undefined,
      AS_BRUNO,
    ),
  ).toMatchObject({ defaults: { panel: { popularity: 4, era: 5 } } })

  const opened = await fixture.ok(
    recommendSession({ attendees: [], household: 'casa-do-bruno', count: 3 }),
    undefined,
    AS_BRUNO,
  )
  const id = opened.session.id
  expect(sessionFile(fixture, id)).toMatch(
    /\n +panel: {popularity: 4, era: 5}\n/,
  )

  // The Casa changes; the Session made before keeps its own panel.
  await fixture.ok(
    setHouseholdDefaults({
      household: 'casa-do-bruno',
      defaults: { panel: { tone: 5 } },
    }),
    undefined,
    AS_BRUNO,
  )
  expect(
    (await fixture.ok(sessionRedoRequest(id), undefined, AS_BRUNO)).panel,
  ).toEqual({ popularity: 4, era: 5 })

  // A panel the request gives wins over the Casa's, whole.
  const asked = await fixture.ok(
    recommendSession({
      attendees: [],
      household: 'casa-do-bruno',
      panel: { era: 1 },
      count: 3,
    }),
    undefined,
    AS_BRUNO,
  )
  expect(
    (
      await fixture.ok(
        sessionRedoRequest(asked.session.id),
        undefined,
        AS_BRUNO,
      )
    ).panel,
  ).toEqual({ era: 1 })
})

test('refuses Casa defaults with a slider the Painel lacks or a step out of 1 to 5', async () => {
  const fixture = useFixture()
  for (const panel of [{ colour: 2 }, { tone: 7 }]) {
    const refused = await fixture.run(
      setHouseholdDefaults({
        household: 'casa-do-bruno',
        defaults: { panel: panel as never },
      }),
      undefined,
      AS_BRUNO,
    )
    expect(refused.output).toMatchObject({ error: { code: 'invalid_usage' } })
  }
})

// History

// The Casa's own history and Satisfação (#492, map #456). In a Session
// started from a Casa, the Satisfação window counts only that Casa's
// Sessions with Feedback; with none yet, the rule of every Session (#176).
// Bruno and Quim are in two Casas: in the Casa do Vôlei, Bruno hated the
// film and Quim loved it; in the Casa da Praia, the other way round.
// Without a Casa, the two nights even out.

const recommend = async (fixture: Fixture, request: RecommendSessionRequest) =>
  fixture.ok(recommendSession({ count: 5, ...request }), undefined, AS_BRUNO)

const told = async (
  fixture: Fixture,
  request: RecommendSessionRequest,
  reaction: Omit<FeedbackRequest, 'session' | 'film'>,
) => {
  const { session } = await recommend(fixture, request)
  await fixture.ok(
    recordFeedback({
      session: session.id,
      film: 'Pequenos Milagres',
      ...reaction,
    }),
    undefined,
    AS_BRUNO,
  )
  return session.id
}

const casa = async (fixture: Fixture, name: string) =>
  (
    await fixture.ok(
      createHousehold({ name, members: ['quim'] }),
      undefined,
      AS_BRUNO,
    )
  ).household

/** Two Casas of Bruno and Quim, each with one told night. */
const twoCasas = async (fixture: Fixture) => {
  const volei = await casa(fixture, 'Casa do Vôlei')
  const praia = await casa(fixture, 'Casa da Praia')
  const voleiNight = await told(
    fixture,
    { attendees: [], household: volei },
    { ratings: ['bruno=1', 'quim=5'] },
  )
  const praiaNight = await told(
    fixture,
    { attendees: [], household: praia },
    { ratings: ['bruno=5', 'quim=1'] },
  )
  return { volei, praia, voleiNight, praiaNight }
}

describe('the Satisfação of a Session with a Casa', () => {
  test('reads only its Casa’s Sessions, when two Casas share the Pessoas', async () => {
    const fixture = useFixture()
    const { volei, praia } = await twoCasas(fixture)

    const inVolei = await recommend(fixture, {
      attendees: [],
      household: volei,
    })
    const inPraia = await recommend(fixture, {
      attendees: [],
      household: praia,
    })
    const anywhere = await recommend(fixture, {
      attendees: ['bruno', 'quim'],
    })

    expect(inVolei.satisfaction).toEqual({ bruno: 0.1111, quim: 1 })
    expect(inPraia.satisfaction).toEqual({ bruno: 1, quim: 0.1111 })
    // Without a Casa, both nights count, as before (#176).
    expect(anywhere.satisfaction).toEqual({ bruno: 0.5556, quim: 0.5556 })
  })

  test('a redo of the Casa’s Session keeps reading its Casa', async () => {
    const fixture = useFixture()
    const { volei } = await twoCasas(fixture)
    const { session } = await recommend(fixture, {
      attendees: [],
      household: volei,
    })

    const redone = await recommend(fixture, {
      attendees: ['bruno', 'quim'],
      session: session.id,
    })

    expect(redone.satisfaction).toEqual({ bruno: 0.1111, quim: 1 })
  })

  test('a Casa with no told Session yet falls back to every Session', async () => {
    const fixture = useFixture()
    await twoCasas(fixture)
    const nova = await casa(fixture, 'Casa Nova')

    const out = await recommend(fixture, { attendees: [], household: nova })

    expect(out.satisfaction).toEqual({ bruno: 0.5556, quim: 0.5556 })
  })

  test('the satisfaction now of a Session reads its Casa', async () => {
    const fixture = useFixture()
    const { volei } = await twoCasas(fixture)
    const { session } = await recommend(fixture, {
      attendees: [],
      household: volei,
    })
    const now = (id?: string) =>
      fixture.ok(satisfactionNow(['bruno', 'quim'], id), undefined, AS_BRUNO)

    expect((await now(session.id)).people.map((p) => p.satisfaction)).toEqual([
      0.1111, 1,
    ])
    expect((await now(session.id)).people[0]?.line).toBe(
      'Nas últimas noites, você gostou menos (deu 2 de 10 a Pequenos Milagres). A escolha puxa para o seu lado.',
    )
    expect((await now()).people.map((p) => p.satisfaction)).toEqual([
      0.5556, 0.5556,
    ])
  })
})

describe('the Casa’s history', () => {
  test('lists its Sessions, the latest first, with the film and the reactions, and each member’s Satisfação there', async () => {
    const fixture = useFixture()
    const { volei, voleiNight } = await twoCasas(fixture)
    const second = await told(
      fixture,
      { attendees: [], household: volei },
      { ratings: ['bruno=4', 'quim=4'] },
    )
    const { session: open } = await recommend(fixture, {
      attendees: [],
      household: volei,
    })

    const history = await fixture.ok(
      householdHistory({ household: volei }),
      undefined,
      AS_BRUNO,
    )

    expect(history.household).toBe(volei)
    expect(history.sessions.map((s) => s.id)).toEqual([
      open.id,
      second,
      voleiNight,
    ])
    expect(history.sessions[0]).toMatchObject({
      open: true,
      chosen: null,
      chosenTitle: null,
      reactions: [],
    })
    expect(history.sessions[2]).toEqual({
      id: voleiNight,
      date: '2026-11-20',
      open: false,
      attendees: ['bruno', 'quim'],
      chosen: 'tt9000601',
      chosenTitle: 'Pequenos Milagres',
      reactions: [
        { person: 'bruno', rating: 2, report: null, comment: null },
        { person: 'quim', rating: 10, report: null, comment: null },
      ],
    })
    // Bruno: (0,111 + 0,778) / 2; Quim: (1 + 0,778) / 2.
    expect(history.satisfaction).toEqual([
      { person: 'bruno', satisfaction: 0.4444, sessions: 2 },
      { person: 'quim', satisfaction: 0.8889, sessions: 2 },
    ])
  })

  test('a Casa with no told Session has no Satisfação, and another Dono does not see it', async () => {
    const fixture = useFixture()
    const nova = await casa(fixture, 'Casa Nova')
    await told(
      fixture,
      { attendees: ['bruno', 'quim'] },
      { ratings: ['bruno=1', 'quim=5'] },
    )

    const history = await fixture.ok(
      householdHistory({ household: nova }),
      undefined,
      AS_BRUNO,
    )

    expect(history.sessions).toEqual([])
    expect(history.satisfaction).toEqual([
      { person: 'bruno', satisfaction: null, sessions: 0 },
      { person: 'quim', satisfaction: null, sessions: 0 },
    ])
    const refused = await fixture.run(
      householdHistory({ household: nova }),
      undefined,
      { owner: 'vera' },
    )
    expect(refused.exitCode === 0 ? null : refused.output.error.code).toBe(
      'unknown_household',
    )
  })
})

// Household follows

// Seguir da Casa (#1153, map #1151): joining a Casa makes the new member
// and every other member with her own Conta follow each other both ways, in
// the Casa's commit. Leaving does not unfollow, a Bloqueio wins, and a
// Pessoa without a Conta follows nobody and is followed by nobody.

const EARLIER = '2026-11-10'

/** Bruno, a Dono of the fixture with no Conta: he follows nobody and is
 * followed by nobody. */

/** A new Conta and her own Pessoa. */
const signUp = async (fixture: Fixture, sub: string, name: string) => {
  const result = await fixture.ok(
    signIn({ sub, email: `${sub}@example.org`, name }),
  )
  if (result.kind !== 'account') throw new Error('no account')
  const as: RunOptions = {
    account: result.account,
    owner: result.login.person,
  }
  return as
}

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

test('a member put in a Casa and each member with a Conta follow each other', async () => {
  const fixture = useFixture()
  const ana = await signUp(fixture, 'ana', 'Ana')
  await signUp(fixture, 'beto', 'Beto')
  await signUp(fixture, 'carla', 'Carla')
  // Ana followed Carla before: that follow keeps its day.
  await fixture.ok(follow({ handle: 'carla' }), { FILMES_HOJE: EARLIER }, ana)
  // Teo is a Pessoa of the fixture with no Conta, as Bruno.
  await fixture.ok(
    createHousehold({ name: 'Casa da Ana', members: ['ana', 'beto', 'teo'] }),
    {},
    AS_BRUNO,
  )

  expect(followRows(fixture)).toEqual([
    `ana>beto ${FIXTURE_TODAY}`,
    `ana>carla ${EARLIER}`,
    `beto>ana ${FIXTURE_TODAY}`,
  ])

  const changes = fixture.trackChanges()
  await fixture.ok(
    addHouseholdMember({ household: 'casa-da-ana', person: 'carla' }),
    {},
    AS_BRUNO,
  )

  // One commit: the Casa and the follows together.
  expect(changes()).toHaveLength(1)
  expect(followRows(fixture)).toEqual([
    `ana>beto ${FIXTURE_TODAY}`,
    `ana>carla ${EARLIER}`,
    `beto>ana ${FIXTURE_TODAY}`,
    `beto>carla ${FIXTURE_TODAY}`,
    `carla>ana ${FIXTURE_TODAY}`,
    `carla>beto ${FIXTURE_TODAY}`,
  ])
  for (const slug of ['teo', 'bruno'])
    expect(fixture.docs.exists(`follows/${slug}.md`)).toBe(false)
})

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

test('a Bloqueio either way wins: that pair does not follow', async () => {
  const fixture = useFixture()
  await signUp(fixture, 'ana', 'Ana')
  const beto = await signUp(fixture, 'beto', 'Beto')
  await signUp(fixture, 'carla', 'Carla')
  await fixture.ok(block({ handle: 'carla' }), {}, beto)

  await fixture.ok(
    createHousehold({
      name: 'Casa da Ana',
      members: ['ana', 'beto', 'carla'],
    }),
    {},
    AS_BRUNO,
  )

  expect(followRows(fixture)).toEqual([
    `ana>beto ${FIXTURE_TODAY}`,
    `ana>carla ${FIXTURE_TODAY}`,
    `beto>ana ${FIXTURE_TODAY}`,
    `carla>ana ${FIXTURE_TODAY}`,
  ])
})

// Arrivals

// The Chegou page's read (#1176, map #1173): what the daily check (#657)
// recorded as arrived on the Serviços of the Dono's Casas, by day, and the
// Lista da Casa in that check.

const AUTHOR = { name: 'Dono', email: 'dono@example.org' }
const CASA = 'casa-do-bruno'
const SAL = 'tt9000105'
const BRUNO = { owner: 'bruno' }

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
    BRUNO,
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
  test('a film that arrived shows with its day, the service and whose list it is on', async () => {
    const fixture = useFixture()
    const { arrive, page } = await setUp(fixture)
    await onWatchlist(fixture, 'iara', SAL)
    await onWatchlist(fixture, 'bruno', SAL)
    await arrive()

    const bruno = await page('bruno')

    expect(bruno).toMatchObject({
      next: null,
      households: 1,
      withServices: 1,
    })
    expect(bruno.items).toEqual([
      {
        household: CASA,
        householdName: 'Casa do Bruno',
        film: SAL,
        title: 'Sal e Ferrugem',
        year: expect.any(Number),
        day: '2026-11-28',
        service: { id: 8, name: 'Netflix', logo: expect.any(String) },
        whose: 'Está na sua lista e na de Iara',
      },
    ])
  })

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
      BRUNO,
    )
    expect((await page('bruno')).withServices).toBe(0)
  })
})

describe('a service under its other TMDB id (#1696)', () => {
  test('a Casa that stored its service under another TMDB id sees it (#1696)', async () => {
    const fixture = useFixture()
    const { tmdb, arrive, page } = await setUp(fixture)
    // TMDB lists Netflix under 1796 too (the recorded services): one name,
    // one service (#938).
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [1796] }),
      tmdb('2026-11-20'),
      BRUNO,
    )
    await onWatchlist(fixture, 'iara', SAL)
    await arrive()

    const items = (await page('bruno')).items

    expect(items).toMatchObject([
      {
        film: SAL,
        day: '2026-11-28',
        service: { id: 1796, name: 'Netflix' },
      },
    ])
  })
})

describe('what leaves the Chegou page', () => {
  test('a film nobody wants any more, or on a service the Casa dropped, leaves the page', async () => {
    const fixture = useFixture()
    const { tmdb, arrive, page } = await setUp(fixture)
    await fixture.ok(
      addToHouseholdList({ household: CASA, film: SAL }),
      {},
      BRUNO,
    )
    await arrive()
    expect((await page('bruno')).items).toHaveLength(1)

    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [307] }),
      tmdb('2026-11-29'),
      BRUNO,
    )
    expect((await page('bruno')).items).toEqual([])
    await fixture.ok(
      setHouseholdServices({ household: CASA, services: [307, 8] }),
      tmdb('2026-11-29'),
      BRUNO,
    )
    expect((await page('bruno')).items).toHaveLength(1)

    await fixture.ok(
      removeFromHouseholdList({ household: CASA, film: SAL }),
      {},
      BRUNO,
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
      BRUNO,
    )

    expect(outcome.exitCode).not.toBe(0)
    expect((await page('bruno', { household: CASA })).items).toHaveLength(1)
  })
})

describe('the pages of the Chegou page', () => {
  test('come by the cursor, newest day first, none repeated', async () => {
    const fixture = useFixture()
    const { arrive, page } = await setUp(fixture)
    await fixture.ok(
      addToHouseholdList({ household: CASA, film: SAL }),
      {},
      BRUNO,
    )
    await arrive()
    // A later day's arrival, as the check would have written it.
    const casa = `households/${CASA}.md`
    fixture.docs.write(
      casa,
      fixture.docs
        .read(casa)
        .replace('arrivals: {', 'arrivals: {tt9000104: 2026-12-01, '),
    )
    const checks = `household-offers/${CASA}.json`
    fixture.docs.write(
      checks,
      JSON.stringify({
        ...(JSON.parse(fixture.docs.read(checks)) as object),
        tt9000104: { checked: '2026-12-01', services: [8] },
      }),
    )
    await fixture.ok(
      addToHouseholdList({ household: CASA, film: 'tt9000104' }),
      {},
      BRUNO,
    )

    const first = await page('bruno', { limit: 1 })
    const second = await page('bruno', { limit: 1, before: first.next })

    expect(first.items.map((i) => [i.film, i.day])).toEqual([
      ['tt9000104', '2026-12-01'],
    ])
    expect(first.next).not.toBeNull()
    expect(second.items.map((i) => i.film)).toEqual([SAL])
    expect(second.next).toBeNull()
  })
})

describe('the Lista da Casa in the daily check', () => {
  test('a film on Queremos ver that arrives gives the Aviso, saying it is the Casa list', async () => {
    const fixture = useFixture()
    const { arrive } = await setUp(fixture)
    await fixture.ok(
      addToHouseholdList({ household: CASA, film: SAL }),
      {},
      BRUNO,
    )

    const due = await arrive()

    expect(Object.fromEntries(due.map((n) => [n.person, n.body]))).toEqual({
      bruno: 'Está na lista da Casa',
      iara: 'Está na lista da Casa',
      teo: 'Está na lista da Casa',
    })
  })

  test('on her list and the Casa list, the body names both', async () => {
    const fixture = useFixture()
    const { arrive } = await setUp(fixture)
    await fixture.ok(
      addToHouseholdList({ household: CASA, film: SAL }),
      {},
      BRUNO,
    )
    await onWatchlist(fixture, 'iara', SAL)
    await onWatchlist(fixture, 'teo', SAL)

    const due = await arrive()

    expect(Object.fromEntries(due.map((n) => [n.person, n.body]))).toEqual({
      bruno: 'Está na lista de Iara e Teo e na da Casa',
      iara: 'Está na sua lista, na de Teo e na da Casa',
      teo: 'Está na sua lista, na de Iara e na da Casa',
    })
  })
})
