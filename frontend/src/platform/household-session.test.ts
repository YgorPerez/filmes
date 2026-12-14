import { requestInput } from '#/content/session-input'
import { command } from '../../test/domain-command'
// Nova Sessão from a Casa (#489): the Casa's chip fills the form with its
// members and Padrões, "Ler" reads "lá em casa", and the Session opened
// from the form records the Casa; the Sessions list names it.
import { execFileSync } from 'node:child_process'
import {
  deleteHousehold,
  makeEngine,
  setHouseholdDefaults,
  type Engine,
} from '@filmes/engine'
import { describe, expect, it, onTestFinished, vi } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { parseSessionRequest } from '#/content/session-request'
import { Notes } from './notes'
import {
  householdDraft,
  newSessionDraft,
  requestOptions,
  sessionList,
  sessionRequestAction,
  sessionsFromEngine,
  type Sessions,
} from './sessions'

const BRUNO = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

const ORIGIN = 'http://localhost'

const AS_BRUNO = { owner: 'bruno' }

/** An engine over `fixture` (a copy) whose Casa has Padrões, its
 * filmes-dados a git repository (a Session is a commit). */
async function engineWithDefaults(fixture: Fixture): Promise<Engine> {
  execFileSync(
    'sh',
    [
      '-c',
      'git init -q -b master && git add -A && ' +
        'git -c user.name=fixture -c user.email=fixture@example.org commit -qm initial',
    ],
    { cwd: fixture.data },
  )
  const engine = makeEngine(fixture.vars)
  onTestFinished(() => engine.dispose())
  const set = await engine.run(
    setHouseholdDefaults({
      household: 'casa-do-bruno',
      defaults: { moods: ['leve'], noSad: true, maxDuration: 120 },
    }),
    AS_BRUNO,
  )
  expect(set.exitCode).toBe(0)
  return engine
}

/** The form posted with `fields`, and the draft it came back with. */
async function postForm(sessions: Sessions, fields: [string, string][]) {
  const body = new URLSearchParams()
  for (const [name, value] of fields) body.append(name, value)
  const notes = new Notes()
  const open = vi.fn<Sessions['open']>()
  const response = await sessionRequestAction(
    command(requestInput, {
      fields: body,
      headers: { origin: ORIGIN },
    }),
    BRUNO,
    { ...sessions, open },
    notes,
    ORIGIN,
  )
  expect(open).not.toHaveBeenCalled()
  const location = response.to ?? ''
  const token = new URL(location, ORIGIN).searchParams.get('nota')
  return { location, draft: newSessionDraft(token ?? undefined, notes) }
}

// a Casa’s chip on Nova Sessão:
it('fills the Presentes with the members and marks the Padrões on top, keeping the Casa', async () => {
  const sessions = sessionsFromEngine(
    await engineWithDefaults(useFixture()),
    'bruno',
  )
  const { draft } = await postForm(sessions, [
    ['presentes', 'bruno'],
    ['climas', 'tenso'],
    ['usar-casa', 'casa-do-bruno'],
  ])
  expect(draft?.fields).toEqual({
    attendees: ['bruno', 'iara', 'teo'],
    rule: 'default',
    moods: ['tenso', 'leve'],
    maxDuration: 120,
    noSad: true,
    household: 'casa-do-bruno',
  })
})

it('comes back on the step it was tapped on, saying the Casa filled it (#1504)', async () => {
  const sessions = sessionsFromEngine(
    await engineWithDefaults(useFixture()),
    'bruno',
  )
  const { location, draft } = await postForm(sessions, [
    ['presentes', 'bruno'],
    ['passo', 'quem'],
    ['usar-casa', 'casa-do-bruno'],
  ])
  expect(new URL(location, ORIGIN).searchParams.get('passo')).toBe('quem')
  expect(draft?.filled).toEqual({ by: 'household', name: 'Casa do Bruno' })
})

it('starts the Painel at the Casa’s steps (#505)', async () => {
  const engine = await engineWithDefaults(useFixture())
  const set = await engine.run(
    setHouseholdDefaults({
      household: 'casa-do-bruno',
      defaults: { moods: ['leve'], panel: { popularity: 4, era: 5 } },
    }),
    AS_BRUNO,
  )
  expect(set.exitCode).toBe(0)
  const { draft } = await postForm(sessionsFromEngine(engine, 'bruno'), [
    ['presentes', 'bruno'],
    ['painel-popularity', '3'],
    ['painel-popularity-padrao', '3'],
    ['painel-tone', '2'],
    ['painel-tone-padrao', '3'],
    ['usar-casa', 'casa-do-bruno'],
  ])
  expect(draft?.fields.panel).toEqual({ tone: 2, popularity: 4, era: 5 })
})

it('"Sem Casa" takes the Casa away, and a Casa she is not in leaves the form', async () => {
  const sessions = sessionsFromEngine(
    await engineWithDefaults(useFixture()),
    'bruno',
  )
  const cleared = await postForm(sessions, [
    ['presentes', 'bruno'],
    ['casa', 'casa-do-bruno'],
    ['usar-casa', ''],
  ])
  expect(cleared.draft?.fields).toEqual({
    attendees: ['bruno'],
    rule: 'default',
    moods: [],
  })
  const unknown = await postForm(sessions, [
    ['presentes', 'bruno'],
    ['usar-casa', 'outra-casa'],
  ])
  expect(unknown.draft?.fields).toEqual({
    attendees: ['bruno'],
    rule: 'default',
    moods: [],
  })
})

it('opens Nova Sessão filled from a Casa of hers by its address, as the chip does (#973)', async () => {
  const sessions = sessionsFromEngine(
    await engineWithDefaults(useFixture()),
    'bruno',
  )
  const draft = await householdDraft(sessions, 'bruno', 'casa-do-bruno')
  expect(draft?.fields).toMatchObject({
    attendees: ['bruno', 'iara', 'teo'],
    moods: ['leve'],
    maxDuration: 120,
    noSad: true,
    household: 'casa-do-bruno',
  })
  // A Casa she is not in opens the form empty.
  expect(await householdDraft(sessions, 'bruno', 'outra-casa')).toBeNull()
})

describe('a Casa’s chip on Nova Sessão, more', () => {
  it('"Ler" reads "lá em casa" as the Casa: its members join, the sentence wins', async () => {
    const sessions = sessionsFromEngine(
      await engineWithDefaults(useFixture()),
      'bruno',
    )
    const { draft } = await postForm(sessions, [
      ['presentes', 'bruno'],
      ['presentes', 'quim'],
      ['pedido', 'lá em casa, até 1h30'],
      ['ler', 'sim'],
    ])
    expect(draft?.fields).toMatchObject({
      attendees: ['bruno', 'quim', 'iara', 'teo'],
      moods: ['leve'],
      noSad: true,
      maxDuration: 90,
      household: 'casa-do-bruno',
    })
    expect(draft?.reading?.understood).toContain('Casa: Casa do Bruno')
  })

  it('says why when the Casas cannot be read', async () => {
    const sessions = sessionsFromEngine(
      await engineWithDefaults(useFixture()),
      'bruno',
    )
    const broken: Sessions = {
      ...sessions,
      households: async () => ({
        exitCode: 1,
        output: { error: { code: 'invalid_data', message: 'quebrado' } },
      }),
    }
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { location } = await postForm(broken, [
      ['presentes', 'bruno'],
      ['usar-casa', 'casa-do-bruno'],
    ])
    expect(location).toBe('/sessoes/nova?erro=indisponivel')
    // By its address, the form opens empty.
    expect(await householdDraft(broken, 'bruno', 'casa-do-bruno')).toBeNull()
    log.mockRestore()
  })
})

describe('a Session opened from a Casa', () => {
  it('offers the Dono’s Casas, records the one the form was filled from and names it in the list', async () => {
    const engine = await engineWithDefaults(useFixture())
    const sessions = sessionsFromEngine(engine, 'bruno')
    expect((await requestOptions(sessions))?.households).toEqual([
      {
        household: 'casa-do-bruno',
        name: 'Casa do Bruno',
        members: ['bruno', 'iara', 'teo'],
        memberNames: ['Bruno', 'Iara', 'Teo'],
        defaults: { moods: ['leve'], noSad: true, maxDuration: 120 },
        services: [],
      },
    ])
    expect(
      (await requestOptions(sessionsFromEngine(engine)))?.households,
    ).toEqual([])

    // The Dono took "nada triste" off: the Casa does not put it back.
    const parsed = parseSessionRequest(
      (() => {
        const body = new URLSearchParams()
        for (const p of ['bruno', 'iara', 'teo']) body.append('presentes', p)
        body.append('climas', 'leve')
        body.append('quantos', '3')
        body.append('casa', 'casa-do-bruno')
        return body
      })(),
    )
    if (!('ok' in parsed)) throw new Error(parsed.refused)
    expect(parsed.ok.household).toBe('casa-do-bruno')
    const opened = await sessions.open(parsed.ok, 'bruno')
    if (opened.exitCode !== 0) throw new Error(JSON.stringify(opened))

    const listed = await sessionList(sessions)
    expect(listed?.[0]).toMatchObject({
      household: { name: 'Casa do Bruno', deleted: false },
      moods: ['leve'],
      constraints: [],
    })
    // Another Dono, not in it, sees no Casa on it.
    expect(
      (await sessionList(sessionsFromEngine(engine, 'vera')))?.[0]?.household,
    ).toBeNull()

    await engine.run(deleteHousehold({ household: 'casa-do-bruno' }), AS_BRUNO)
    expect((await sessionList(sessions))?.[0]?.household).toEqual({
      name: null,
      deleted: true,
    })
  }, 60_000) // a real git commit: slow on a loaded machine
})
