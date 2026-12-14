import { requestInput } from '#/content/session-input'
import { command } from '../../test/domain-command'
import {
  makeEngine,
  recommendSession,
  recordFeedback,
  type Outcome,
} from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { Notes } from './notes'
import {
  sessionEditPage,
  sessionEditsFromEngine,
  type SessionEdits,
} from './session-edit'
import { sessionEditAction } from './sessions'

const ORIGIN = 'http://localhost'
const BRUNO = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

const open = async (fixture: Fixture, attendees: string[]) =>
  (
    await fixture.ok(
      recommendSession({
        attendees,
        count: 3,
        request: 'algo bom',
        maxDuration: 150,
      }),
      {},
      { owner: 'bruno' },
    )
  ).session.id

const post = (fields: [string, string][], origin = ORIGIN) => {
  const body = new URLSearchParams()
  for (const [name, value] of fields) body.append(name, value)
  return command(requestInput, {
    fields: body,
    headers: { origin },
  })
}

/** Runs `task` with the edits over the fixture's engine. */
async function withEdits<A>(
  fixture: Fixture,
  task: (edits: ReturnType<typeof sessionEditsFromEngine>) => Promise<A>,
) {
  const engine = makeEngine(fixture.vars)
  try {
    return await task(sessionEditsFromEngine(engine))
  } finally {
    await engine.dispose()
  }
}

/** A Session of Bruno and Iara, open, and one of Bruno and Quim, told. */
async function openAndTold(fixture: Fixture) {
  const id = await open(fixture, ['bruno', 'iara'])
  const told = await open(fixture, ['bruno', 'quim'])
  await fixture.ok(recordFeedback({ session: told, film: null }))
  return { id, told }
}

describe('sessionEditPage', () => {
  it('is the form filled with the current version, for a Presente', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['bruno', 'iara'])
    const page = await withEdits(fixture, (edits) =>
      sessionEditPage(id, 'bruno', edits),
    )
    expect(page).toMatchObject({
      id,
      fields: { request: 'algo bom', maxDuration: 150, moods: [] },
    })
    expect(page !== null && typeof page === 'object' && page.moods).toContain(
      'leve',
    )
    expect(page !== null && typeof page === 'object' && page.noMoods).toEqual(
      expect.not.arrayContaining(['conhecido', 'desconhecido']),
    )
    expect(page !== null && typeof page === 'object' && page.noMoods).toContain(
      'leve',
    )
  })

  it('brings the Painel at the version’s steps, the tags and the kind (#933)', async () => {
    const fixture = useFixture()
    const id = (
      await fixture.ok(
        recommendSession({
          attendees: ['bruno'],
          count: 3,
          panel: { popularity: 4 },
          tags: ['writers'],
        }),
        {},
        { owner: 'bruno' },
      )
    ).session.id
    const page = await withEdits(fixture, (edits) =>
      sessionEditPage(id, 'bruno', edits),
    )
    expect(page).toMatchObject({
      kind: 'film',
      fields: { panel: { popularity: 4 }, tags: ['writers'] },
    })
    const form = page !== null && typeof page === 'object' ? page : null
    expect(form?.sliders.map((s) => s.name)).toContain('popularity')
  })
})

describe('sessionEditPage attendees and lists', () => {
  it('names the Presentes and every Pessoa to choose from', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['bruno', 'iara'])
    const page = await withEdits(fixture, (edits) =>
      sessionEditPage(id, 'bruno', edits),
    )
    const form = page !== null && typeof page === 'object' ? page : null
    expect(form?.attendees).toEqual(['bruno', 'iara'])
    expect(form?.people[0]).toEqual({
      person: 'bruno',
      name: 'Bruno',
      owner: true,
    })
    expect(form?.people.map((p) => p.person)).toContain('teo')
  })

  it('comes with the list filters the Cartaz’s acrescentar read, and what it had before (#1221)', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['bruno', 'iara'])
    const page = await withEdits(fixture, (edits) =>
      sessionEditPage(id, 'bruno', edits, null, ['nada de animação']),
    )
    expect(page).toMatchObject({
      fields: {
        request: 'algo bom',
        filters: { exclude: { genres: ['Animation'] } },
      },
      filled: { words: ['nada de animação'], before: { filters: undefined } },
    })
  })

  it('comes filled with a new Session’s choices, to continue in this one (#548)', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['bruno', 'iara'])
    const page = await withEdits(fixture, (edits) =>
      sessionEditPage(id, 'bruno', edits, {
        attendees: ['bruno', 'iara', 'teo'],
        rule: 'default',
        moods: ['leve'],
        request: 'algo leve',
      }),
    )
    expect(page).toMatchObject({
      id,
      attendees: ['bruno', 'iara', 'teo'],
      fields: { request: 'algo leve', moods: ['leve'] },
    })
    expect(
      page !== null && typeof page === 'object' && page.fields,
    ).not.toHaveProperty('maxDuration')
  })
})

describe('sessionEditPage when editing is unavailable', () => {
  it('says why there is no form', async () => {
    const fixture = useFixture()
    const { id, told } = await openAndTold(fixture)
    const pages = await withEdits(fixture, async (edits) => [
      await sessionEditPage(id, 'vera', edits),
      await sessionEditPage(told, 'bruno', edits),
      await sessionEditPage('2026-01-01-ninguem', 'bruno', edits),
    ])
    expect(pages).toEqual(['absent', 'closed', 'unknown'])
  })
})

/** Posts `fields` to Session `id`'s edit as `person`; gives where it went. */
const sendEdit = (
  edits: ReturnType<typeof sessionEditsFromEngine>,
  id: string,
  fields: [string, string][],
  person = 'bruno',
) =>
  sessionEditAction(
    post(fields),
    id,
    { person, name: person, email: `${person}@example.org`, admin: false },
    edits,
    new Notes(),
    ORIGIN,
  )

describe('sessionEditAction', () => {
  it('redoes the Session with the form and goes to its page', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['bruno', 'iara'])
    const fields: [string, string][] = [
      ['pedido', 'algo curto'],
      ['duracao', '120'],
      ['duracao-min', '90'],
      ['sem-lento', 'sim'],
    ]
    const [response, page] = await withEdits(fixture, async (edits) => [
      await sendEdit(edits, id, fields),
      await sessionEditPage(id, 'bruno', edits),
    ])
    expect((response as import('./form-post').Result).to).toMatch(
      new RegExp(`^/sessoes/${id}\\?feito=regerada`),
    )
    expect(page).toMatchObject({
      fields: {
        request: 'algo curto',
        maxDuration: 120,
        minDuration: 90,
        noSlow: true,
      },
    })
  })

  it('redoes the Session for the group the form checks (#548)', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['bruno', 'iara'])
    const fields: [string, string][] = [
      ['presentes-campo', 'sim'],
      ['presentes', 'bruno'],
      ['presentes', 'iara'],
      ['presentes', 'teo'],
      ['pedido', 'algo bom'],
    ]
    const [response, page] = await withEdits(fixture, async (edits) => [
      await sendEdit(edits, id, fields),
      await sessionEditPage(id, 'bruno', edits),
    ])
    expect((response as import('./form-post').Result).to).toMatch(
      new RegExp(`^/sessoes/${id}\\?feito=regerada`),
    )
    expect(page).toMatchObject({ attendees: ['bruno', 'iara', 'teo'] })
  })
})

describe('sessionEditAction refusals', () => {
  it('goes back to the form saying why not', async () => {
    const fixture = useFixture()
    const { id, told } = await openAndTold(fixture)
    const where = (response: import('./form-post').Result) => response.to
    const locations = await withEdits(fixture, async (edits) => [
      where(await sendEdit(edits, id, [['duracao', 'muito']])),
      where(await sendEdit(edits, id, [['parecido', 'tt0000001']])),
      where(await sendEdit(edits, id, [['duracao', '90']], 'vera')),
      where(await sendEdit(edits, told, [['duracao', '90']])),
      where(await sendEdit(edits, id, [['presentes-campo', 'sim']])),
    ])
    expect(locations).toEqual([
      `/sessoes/${id}/pedido?erro=duracao`,
      `/sessoes/${id}/pedido?erro=parecido`,
      `/sessoes/${id}/pedido?erro=ausente`,
      `/sessoes/${told}/pedido?erro=fechada`,
      `/sessoes/${id}/pedido?erro=presentes`,
    ])
  })
})

describe('sessionEditAction, the Painel (#933)', () => {
  it('moves a slider, and every slider back at its default clears the Painel', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['bruno', 'iara'])
    const slider = (step: string): [string, string][] => [
      ['painel-popularity', step],
      ['painel-popularity-padrao', '3'],
    ]
    const [moved, reset] = await withEdits(fixture, async (edits) => {
      await sendEdit(edits, id, slider('5'))
      const after = await sessionEditPage(id, 'bruno', edits)
      await sendEdit(edits, id, slider('3'))
      return [after, await sessionEditPage(id, 'bruno', edits)]
    })
    expect(moved).toMatchObject({ fields: { panel: { popularity: 5 } } })
    expect(
      reset !== null && typeof reset === 'object' && reset.fields,
    ).not.toHaveProperty('panel')
  })
})

describe('sessionEditAction, Só o que temos (#500)', () => {
  it('refuses it with no service, as the Session has no Casa', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['bruno', 'iara'])
    const response = await withEdits(fixture, (edits) =>
      sendEdit(edits, id, [['so-o-que-temos', 'sim']]),
    )
    expect(response.to).toBe(`/sessoes/${id}/pedido?erro=servicos`)
  })
})

describe('sessionEditPage, when the engine fails', () => {
  const failed = async (): Promise<Outcome<never>> => ({
    exitCode: 1,
    output: { error: { code: 'internal', message: 'falhou' } },
  })
  const draft: SessionEdits['draft'] = async () => ({
    exitCode: 0,
    output: { moods: [], attendees: ['bruno'] },
  })
  const stub = (over: Partial<SessionEdits>): SessionEdits => ({
    draft,
    moods: async () => ({
      exitCode: 0,
      output: { moods: [], noMoods: [], moodGenres: {} },
    }),
    people: async () => ({ exitCode: 0, output: [] }),
    ours: async () => ({ household: null, offered: null }),
    panel: async () => ({
      exitCode: 0,
      output: { sliders: [], popularTags: [] },
    }),
    filters: async () => ({}),
    edit: failed,
    ...over,
  })

  it('gives null when the draft, the Climas, the Pessoas or the Painel fail', async () => {
    const pages = [
      await sessionEditPage('s', 'bruno', stub({ draft: failed })),
      await sessionEditPage('s', 'bruno', stub({ moods: failed })),
      await sessionEditPage('s', 'bruno', stub({ people: failed })),
      await sessionEditPage('s', 'bruno', stub({ panel: failed })),
    ]
    expect(pages).toEqual([null, null, null, null])
  })
})

describe('sessionEditAction, who may post', () => {
  it('takes a form only from a Dono of this site', async () => {
    const fixture = useFixture()
    const id = await open(fixture, ['bruno', 'iara'])
    const [anyone, elsewhere] = await withEdits(fixture, async (edits) => [
      await sessionEditAction(post([]), id, null, edits, new Notes(), ORIGIN),
      await sessionEditAction(
        post([], 'https://outro.example'),
        id,
        BRUNO,
        edits,
        new Notes(),
        ORIGIN,
      ),
    ])
    expect(anyone?.to).toBe('/entrar')
    expect(elsewhere?.status).toBe(403)
  })
})
