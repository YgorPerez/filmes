import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vite-plus/test'
import {
  deleteHousehold,
  editSessionAttendees,
  listSessions,
  readHousehold,
  recommendSession,
  sessionRedoRequest,
  setHouseholdDefaults,
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

const AS_BRUNO = { owner: 'bruno' }
const AS_VERA = { owner: 'vera' }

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
  readFileSync(join(fixture.data, 'sessions', `${id}.md`), 'utf8')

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
  expect(
    readFileSync(join(fixture.data, 'households', 'casa-do-bruno.md'), 'utf8'),
  ).toContain(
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
  expect(
    readFileSync(join(fixture.data, 'households', 'casa-do-bruno.md'), 'utf8'),
  ).not.toContain('defaults')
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
    unseen: true,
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
  const file = join(fixture.data, 'households', 'casa-do-bruno.md')
  const original = readFileSync(file, 'utf8')
  const withDefaults = (yaml: string) =>
    writeFileSync(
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
      defaults: { moods: ['leve'], panel: { popularity: 4, tone: 3, era: 5 } },
    }),
    undefined,
    AS_BRUNO,
  )
  // tone 3 is its default step: not a default of the Casa.
  expect(set.defaults).toEqual({
    moods: ['leve'],
    panel: { popularity: 4, era: 5 },
  })
  expect(
    readFileSync(join(fixture.data, 'households', 'casa-do-bruno.md'), 'utf8'),
  ).toContain('defaults:\n  moods: [leve]\n  panel: {popularity: 4, era: 5}\n')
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
