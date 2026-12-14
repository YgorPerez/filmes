import { requestInput } from '#/content/session-input'
import { programsInput } from '#/content/taste-inputs'
import { command } from '../../test/domain-command'
// A Dono's own Programas on the web (#635): saved from Nova Sessão and from
// Editar o pedido, listed on the form after the fixed ones, edited and
// taken out on Meu gosto, the fixed ones too (#1154). The real engine over
// the fixture.
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { makeEngine, recommendSession } from '@filmes/engine'
import { expect, it } from 'vite-plus/test'
import {
  useFixture,
  type Fixture,
} from '../../../packages/engine/test/fixture.ts'
import { Notes } from './notes'
import {
  householdDefaultsFromEngine,
  defaultsChoices,
} from './household-defaults'
import {
  myPrograms,
  programsAction,
  programsFromEngine,
  type Programs,
} from './programs'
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

const sessionPost = (fields: [string, string][]) =>
  command(requestInput, {
    fields: new URLSearchParams(fields),
    headers: { origin: ORIGIN },
  })

const post = (path: string, fields: [string, string][]) => {
  const body = new URLSearchParams()
  for (const [name, value] of fields) body.append(name, value)
  return command(programsInput, {
    search: new URL(path, ORIGIN).searchParams,
    fields: body,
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
      sessionPost(fields),
      BRUNO,
      sessions,
      notes,
      ORIGIN,
      programsFromEngine(engine),
    )
    const location = response.to ?? ''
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

// “Salvar como Programa” in Nova Sessão:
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
    (await saveFromNewSession(fixture, [...fields, ['salvar-programa', 'sim']]))
      .location
  // A fixed Programa's name saves her version of it (#1154); one of hers
  // again is refused.
  expect(await where([...FRIDAY, ['programa-nome', 'encontro']])).toMatch(
    /^\/sessoes\/nova\?programa=salvo&nota=/,
  )
  expect(await where([...FRIDAY, ['programa-nome', 'ENCONTRO']])).toMatch(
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

// “Salvar como Programa” in Editar o pedido:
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
      sessionPost([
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
    return response.to ?? ''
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

/** Meu gosto's form posted with `fields` as Bruno: where it went. */
const act = (programs: Programs, fields: [string, string][]) =>
  programsAction(
    post('/meu-gosto/programas/enviar', fields),
    BRUNO,
    programs,
    ORIGIN,
  ).then((response) => response.to)

// programsAction, on Meu gosto:
it('edits in place what one marks and its name, and takes one out', async () => {
  const fixture = useFixtureWithPresets()
  await withEngine(fixture, async (engine) => {
    const programs = programsFromEngine(engine)
    const save = (name: string) =>
      programs.save(
        { name, fields: { noSlow: true, noViolence: true, unseen: false } },
        BRUNO,
      )
    await save('Primeiro')
    await save('Segundo')

    expect(
      await act(programs, [
        ['acao', 'editar'],
        ['anterior', 'Primeiro'],
        ['nome', 'Domingo'],
        ['climas', 'leve'],
        ['duracao', '100'],
      ]),
    ).toBe('/meu-gosto?programa=salvo#programas')
    expect(
      await act(programs, [
        ['acao', 'tirar'],
        ['nome', 'Segundo'],
      ]),
    ).toBe('/meu-gosto?programa=tirado#programas')

    // What the form has no field for stays: nada violento, pode já ter visto.
    expect(await programs.listed('bruno')).toEqual({
      exitCode: 0,
      output: [
        expect.objectContaining({ name: 'Encontro', own: false }),
        {
          name: 'Domingo',
          fields: {
            moods: ['leve'],
            maxDuration: 100,
            unseen: false,
            noViolence: true,
          },
          own: true,
        },
      ],
    })
  })
})

// The fixed ones on Meu gosto (#1154):
it('edits a fixed one into her version, hides one, and restores them', async () => {
  const fixture = useFixtureWithPresets()
  await withEngine(fixture, async (engine) => {
    const programs = programsFromEngine(engine)
    const mine = async () => {
      const read = await myPrograms(
        'bruno',
        programs,
        defaultsChoices(householdDefaultsFromEngine(engine)),
      )
      return {
        programs: read?.programs.map((p) => [p.name, p.fields, p.overrides]),
        changed: read?.changed,
      }
    }
    expect((await mine()).changed).toBe(false)

    expect(
      await act(programs, [
        ['acao', 'editar'],
        ['anterior', 'Encontro'],
        ['nome', 'Encontro'],
        ['climas', 'tenso'],
      ]),
    ).toBe('/meu-gosto?programa=salvo#programas')
    expect(await mine()).toEqual({
      programs: [['Encontro', { moods: ['tenso'] }, true]],
      changed: true,
    })
    const vera = await programs.listed('vera')
    expect(vera.output).toEqual([
      {
        name: 'Encontro',
        fields: { moods: ['romântico'], unseen: true },
        own: false,
      },
    ])

    expect(
      await act(programs, [
        ['acao', 'tirar'],
        ['nome', 'Encontro'],
      ]),
    ).toBe('/meu-gosto?programa=tirado#programas')
    expect(await mine()).toEqual({ programs: [], changed: true })

    expect(await act(programs, [['acao', 'restaurar']])).toBe(
      '/meu-gosto?programa=restaurado#programas',
    )
    expect(await mine()).toEqual({
      programs: [
        ['Encontro', { moods: ['romântico'], unseen: true }, undefined],
      ],
      changed: false,
    })
  })
})

it('says why not', async () => {
  const fixture = useFixtureWithPresets()
  await withEngine(fixture, async (engine) => {
    const programs = programsFromEngine(engine)
    await programs.save({ name: 'Meu', fields: { unseen: true } }, BRUNO)
    await programs.save({ name: 'Outro meu', fields: { noSad: true } }, BRUNO)
    const rename = (
      previous: string,
      name: string,
      fields: [string, string][] = [['sem-lento', 'sim']],
    ) =>
      act(programs, [
        ['acao', 'editar'],
        ['anterior', previous],
        ['nome', name],
        ...fields,
      ])
    expect(await rename('Meu', 'outro MEU')).toBe(
      '/meu-gosto?programa=programa-usado#programas',
    )
    expect(await rename('Meu', 'Meu', [])).toBe(
      '/meu-gosto?programa=programa-vazio#programas',
    )
    expect(await rename('Meu', 'Meu', [['duracao', 'muito']])).toBe(
      '/meu-gosto?programa=programa-campos#programas',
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

it('says her saved file is broken instead of what she changed', async () => {
  const fixture = useFixtureWithPresets()
  fixture.docs.write('programs/bruno.json', '{')
  await withEngine(fixture, async (engine) => {
    const changed = await programsFromEngine(engine).changed('bruno')
    expect(changed).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'invalid_data' } },
    })
  })
})

// The engine failing under Meu gosto (#1154):
it('has no Programas section and says the post failed when the engine cannot run', async () => {
  const failed = {
    exitCode: 1 as const,
    output: { error: { code: 'invalid_data' as const, message: 'broken' } },
  }
  const choices = { moods: [], noMoods: [], sliders: [] }
  const working: Programs = {
    listed: async () => ({ exitCode: 0, output: [] }),
    changed: async () => ({ exitCode: 0, output: false }),
    save: async () => failed,
    remove: async () => failed,
    restore: async () => failed,
  }
  const read = (programs: Programs, offered: typeof choices | null = choices) =>
    myPrograms('bruno', programs, Promise.resolve(offered))

  expect(await read(working)).toEqual({ programs: [], changed: false, choices })
  expect(await read(working, null)).toBeNull()
  expect(await read({ ...working, listed: async () => failed })).toBeNull()
  expect(await read({ ...working, changed: async () => failed })).toBeNull()

  const broken = { ...working, listed: async () => failed }
  const gone = /^\/meu-gosto\?programa=(falha|indisponivel)#programas$/
  expect(
    await act(broken, [
      ['acao', 'editar'],
      ['anterior', 'Meu'],
      ['nome', 'Meu'],
      ['sem-lento', 'sim'],
    ]),
  ).toMatch(gone)
  expect(await act(broken, [['acao', 'restaurar']])).toMatch(gone)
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
    ).to,
  ).toBe('/entrar')
})
