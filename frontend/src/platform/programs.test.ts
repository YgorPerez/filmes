// A Dono's own Programas on the web (#635): saved from Nova Sessão and from
// Editar o pedido, listed on the form after the fixed ones, renamed and
// taken out on Meu gosto. The real engine over the fixture.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeEngine, recommendSession } from '@filmes/engine'
import { describe, expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { Notes } from './notes'
import { programsAction, programsFromEngine, type Programs } from './programs'
import { sessionEditsFromEngine } from './session-edit'
import {
  newSessionDraft,
  requestOptions,
  sessionEditAction,
  sessionRequestAction,
  sessionsFromEngine,
} from './sessions'

const ORIGIN = 'http://localhost'
const BRUNO = {
  person: 'bruno',
  name: 'Bruno',
  email: 'bruno@example.org',
  admin: false,
}

const useFixtureWithPresets = () => {
  const fixture = useFixture()
  writeFileSync(
    join(fixture.config, 'presets.toml'),
    '[Encontro]\nmoods = ["romântico"]\nunseen = true\n',
  )
  return fixture
}

const post = (path: string, fields: [string, string][]) => {
  const body = new FormData()
  for (const [name, value] of fields) body.append(name, value)
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    body,
    headers: { origin: ORIGIN },
  })
}

/** Runs `task` over the fixture's engine. */
async function withEngine<A>(
  fixture: Fixture,
  task: (engine: ReturnType<typeof makeEngine>) => Promise<A>,
) {
  const engine = makeEngine(fixture.vars)
  try {
    return await task(engine)
  } finally {
    await engine.dispose()
  }
}

const FRIDAY: [string, string][] = [
  ['presentes', 'bruno'],
  ['climas', 'leve'],
  ['duracao', '120'],
  ['sem-tristeza', 'sim'],
  ['pedido', 'algo para sexta'],
]

/** Nova Sessão posted with `fields` as Bruno: where it went, the draft
 * its note holds, and the form's Programas after. */
async function saveFromNewSession(
  fixture: Fixture,
  fields: [string, string][],
) {
  return withEngine(fixture, async (engine) => {
    const notes = new Notes()
    const sessions = sessionsFromEngine(engine, 'bruno')
    const response = await sessionRequestAction(
      post('/sessoes/nova/enviar', fields),
      BRUNO,
      sessions,
      notes,
      ORIGIN,
      programsFromEngine(engine),
    )
    const location = response.headers.get('Location') ?? ''
    const token = new URL(location, ORIGIN).searchParams.get('nota')
    const options = await requestOptions(sessions)
    return {
      location,
      draft: newSessionDraft(token ?? undefined, notes),
      presets: options?.presets.map((p) => [p.name, p.own]),
      own: options?.presets.filter((p) => p.own),
    }
  })
}

describe('“Salvar como Programa” in Nova Sessão', () => {
  it('saves the Climas and Restrições, lists the Programa after the fixed ones, and keeps the form', async () => {
    const saved = await saveFromNewSession(useFixtureWithPresets(), [
      ...FRIDAY,
      ['programa-nome', 'Sexta leve'],
      ['salvar-programa', 'sim'],
    ])

    expect(saved.location).toMatch(
      /^\/sessoes\/nova\?programa=salvo&nota=[\w-]+$/,
    )
    expect(saved.draft?.fields).toMatchObject({
      moods: ['leve'],
      maxDuration: 120,
      noSad: true,
      request: 'algo para sexta',
    })
    expect(saved.presets).toEqual([
      ['Encontro', false],
      ['Sexta leve', true],
    ])
    expect(saved.own?.[0]?.fields).toEqual({
      moods: ['leve'],
      maxDuration: 120,
      noSad: true,
    })
  })

  it('saves on Enter while the name field holds a name', async () => {
    const saved = await saveFromNewSession(useFixtureWithPresets(), [
      ...FRIDAY,
      ['programa-nome', 'Sexta leve'],
      ['tecla', 'enter'],
    ])
    expect(saved.location).toMatch(/programa=salvo/)
  })

  it('says why not, in pt-BR reasons, keeping the form', async () => {
    const fixture = useFixtureWithPresets()
    const where = async (fields: [string, string][]) =>
      (
        await saveFromNewSession(fixture, [
          ...fields,
          ['salvar-programa', 'sim'],
        ])
      ).location
    expect(await where([...FRIDAY, ['programa-nome', 'encontro']])).toMatch(
      /^\/sessoes\/nova\?erro=programa-usado&nota=/,
    )
    expect(await where([...FRIDAY])).toMatch(/erro=programa-nome/)
    expect(await where([...FRIDAY, ['programa-nome', 'x'.repeat(41)]])).toMatch(
      /erro=programa-nome/,
    )
    expect(
      await where([
        ['presentes', 'bruno'],
        ['programa-nome', 'Nada'],
      ]),
    ).toMatch(/erro=programa-vazio/)
    expect(
      await where([
        ['presentes', 'bruno'],
        ['duracao', 'muito'],
        ['programa-nome', 'X'],
      ]),
    ).toMatch(/erro=duracao/)
  })
})

describe('“Salvar como Programa” in Editar o pedido', () => {
  it('saves it and goes back to the edit form with what was typed', async () => {
    const fixture = useFixtureWithPresets()
    const { session } = await fixture.ok(
      recommendSession({ attendees: ['bruno'], count: 2 }),
      {},
      { owner: 'bruno' },
    )
    const notes = new Notes()
    const location = await withEngine(fixture, async (engine) => {
      const response = await sessionEditAction(
        post(`/sessoes/${session.id}/pedido/enviar`, [
          ['climas', 'tenso'],
          ['sem-lento', 'sim'],
          ['programa-nome', 'Tensão'],
          ['salvar-programa', 'sim'],
        ]),
        session.id,
        BRUNO,
        sessionEditsFromEngine(engine),
        notes,
        ORIGIN,
        programsFromEngine(engine),
      )
      return response.headers.get('Location') ?? ''
    })
    expect(location).toMatch(
      new RegExp(`^/sessoes/${session.id}/pedido\\?programa=salvo&nota=`),
    )
    const token = new URL(location, ORIGIN).searchParams.get('nota')
    expect(newSessionDraft(token ?? undefined, notes)?.fields).toMatchObject({
      moods: ['tenso'],
      noSlow: true,
    })
  })
})

/** Meu gosto's form posted with `fields` as Bruno: where it went. */
const act = (programs: Programs, fields: [string, string][]) =>
  programsAction(
    post('/meu-gosto/programas/enviar', fields),
    BRUNO,
    programs,
    ORIGIN,
  ).then((response) => response.headers.get('Location'))

describe('programsAction, on Meu gosto', () => {
  it('renames in place, keeping what it marks, and takes one out', async () => {
    const fixture = useFixtureWithPresets()
    await withEngine(fixture, async (engine) => {
      const programs = programsFromEngine(engine)
      const save = (name: string) =>
        programs.save({ name, fields: { noSlow: true } }, BRUNO)
      await save('Primeiro')
      await save('Segundo')

      expect(
        await act(programs, [
          ['acao', 'renomear'],
          ['anterior', 'Primeiro'],
          ['nome', 'Domingo'],
        ]),
      ).toBe('/meu-gosto?programa=renomeado#programas')
      expect(
        await act(programs, [
          ['acao', 'tirar'],
          ['nome', 'Segundo'],
        ]),
      ).toBe('/meu-gosto?programa=tirado#programas')

      const own = await programs.own('bruno')
      expect(own).toEqual({
        exitCode: 0,
        output: [{ name: 'Domingo', fields: { noSlow: true }, own: true }],
      })
    })
  })

  it('says why not', async () => {
    const fixture = useFixtureWithPresets()
    await withEngine(fixture, async (engine) => {
      const programs = programsFromEngine(engine)
      await programs.save({ name: 'Meu', fields: { unseen: true } }, BRUNO)
      const rename = (previous: string, name: string) =>
        act(programs, [
          ['acao', 'renomear'],
          ['anterior', previous],
          ['nome', name],
        ])
      expect(await rename('Meu', 'Encontro')).toBe(
        '/meu-gosto?programa=programa-usado#programas',
      )
      expect(await rename('Meu', ' ')).toBe(
        '/meu-gosto?programa=programa-nome#programas',
      )
      expect(await rename('Outro', 'Novo')).toBe(
        '/meu-gosto?programa=programa-sumiu#programas',
      )
      expect(
        await act(programs, [
          ['acao', 'tirar'],
          ['nome', 'Outro'],
        ]),
      ).toBe('/meu-gosto?programa=programa-sumiu#programas')
    })
  })

  it('refuses a form it does not send, and another site’s', async () => {
    const programs = {} as Programs
    expect(
      (
        await programsAction(
          post('/meu-gosto/programas/enviar', [['acao', 'outra']]),
          BRUNO,
          programs,
          ORIGIN,
        )
      ).status,
    ).toBe(400)
    expect(
      (
        await programsAction(
          post('/meu-gosto/programas/enviar', []),
          BRUNO,
          programs,
          'https://outro.example',
        )
      ).status,
    ).toBe(403)
    expect(
      (
        await programsAction(
          post('/meu-gosto/programas/enviar', []),
          null,
          programs,
          ORIGIN,
        )
      ).headers.get('Location'),
    ).toBe('/entrar')
  })
})
