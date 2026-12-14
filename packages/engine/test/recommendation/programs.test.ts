import { writeFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vite-plus/test'
import {
  presets,
  programChanges,
  programRemove,
  programRestore,
  programSave,
  readRequest,
  withProgram,
  type ProgramSaveInput,
  type RecommendSessionRequest,
  ADDITION_FIELDS,
  readPresets,
  panelSliders,
  recommend,
  type RecommendRequest,
} from '../../src/index.ts'
import { useFixture, type Fixture, ROOT } from '../fixture.ts'
import { engineRecommendation, film, titles } from './support.ts'

// Programs

// Programa pessoal (#634): a Pessoa's own named Programas, saved in
// filmes-dados under `programs/<slug>.json`, listed after the fixed ones of
// `presets.toml`, read by the Leitura do pedido and seen only by her.

const PRESETS = `
["Noite com as crianças"]
moods = ["leve"]
child = 0

[Encontro]
moods = ["romântico"]
unseen = true
`

const FRIDAY: ProgramSaveInput = {
  name: 'Sexta com a Iara',
  fields: { noSad: true, maxDuration: 120, unseen: true, moods: ['Leve'] },
}

const useFixtureWithPresets = (toml = PRESETS): Fixture => {
  const fixture = useFixture()
  writeFileSync(join(fixture.config, 'presets.toml'), toml)
  return fixture
}

/** A request with only the Dono, as `recommend` gets one. */
const ONLY_OWNER: RecommendSessionRequest = { attendees: ['dono'] }

const asBruno = { owner: 'bruno' }
const asVera = { owner: 'vera' }

const save = (fixture: Fixture, program = FRIDAY, owner = asBruno) =>
  fixture.ok(programSave(program), {}, owner)

describe('a personal Programa', () => {
  test('saved, it lists after the fixed ones, marked as hers', async () => {
    const fixture = useFixtureWithPresets()

    const saved = await save(fixture)
    const listed = await fixture.ok(presets(), {}, asBruno)

    expect(saved).toEqual({
      name: 'Sexta com a Iara',
      fields: {
        moods: ['leve'],
        maxDuration: 120,
        unseen: true,
        noSad: true,
      },
      own: true,
    })
    expect(listed.map((p) => [p.name, p.own])).toEqual([
      ['Noite com as crianças', false],
      ['Encontro', false],
      ['Sexta com a Iara', true],
    ])
    expect(JSON.parse(fixture.docs.read('programs/bruno.json'))).toEqual([
      {
        name: 'Sexta com a Iara',
        moods: ['leve'],
        max_duration: 120,
        unseen: true,
        no_sad: true,
      },
    ])
  })

  test('another Pessoa does not see it', async () => {
    const fixture = useFixtureWithPresets()
    await save(fixture)

    const hers = await fixture.ok(presets({ viewer: 'vera' }))
    const asOwner = await fixture.ok(presets(), {}, asVera)
    const nobody = await fixture.ok(presets({ viewer: null }), {}, asBruno)

    for (const list of [hers, asOwner, nobody])
      expect(list.map((p) => p.name)).toEqual([
        'Noite com as crianças',
        'Encontro',
      ])
  })

  test('applied to a request, it goes under what the request says', async () => {
    const fixture = useFixtureWithPresets()
    await save(fixture)

    const request = await fixture.ok(
      withProgram('sexta com a iara', {
        attendees: ['dono'],
        moods: ['tenso'],
        maxDuration: 90,
      }),
      {},
      asBruno,
    )
    const fixed = await fixture.ok(
      withProgram('Encontro', ONLY_OWNER),
      {},
      asBruno,
    )

    expect(request).toEqual({
      attendees: ['dono'],
      moods: ['leve', 'tenso'],
      maxDuration: 90,
      unseen: true,
      noSad: true,
    })
    expect(fixed).toEqual({
      attendees: ['dono'],
      moods: ['romântico'],
      unseen: true,
    })
  })

  test('another Pessoa cannot apply it', async () => {
    const fixture = useFixtureWithPresets()
    await save(fixture)

    const outcome = await fixture.run(
      withProgram('Sexta com a Iara', ONLY_OWNER),
      {},
      asVera,
    )

    expect(outcome).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'unknown_program' } },
    })
  })

  test('the Leitura do pedido reads her name, the longest first', async () => {
    const fixture = useFixtureWithPresets()
    await save(fixture)
    await save(fixture, { name: 'Sexta', fields: { noSlow: true } })

    const reading = await fixture.ok(
      readRequest({ text: 'sexta com a iara, algo tenso' }),
      {},
      asBruno,
    )
    const vera = await fixture.ok(
      readRequest({ text: 'sexta com a iara' }),
      {},
      asVera,
    )

    expect(reading.understood.map((i) => [i.field, i.words, i.label])).toEqual([
      ['preset', 'sexta com a iara', 'Programa: Sexta com a Iara'],
      ['moods', 'tenso', 'Clima: tenso'],
    ])
    expect(reading.request).toMatchObject({
      moods: ['leve', 'tenso'],
      noSad: true,
    })
    expect(vera.understood.map((i) => i.field)).not.toContain('preset')
  })

  test('a name equal to another of hers is refused', async () => {
    const fixture = useFixtureWithPresets()
    await save(fixture)

    const outcome = await fixture.run(
      programSave({ name: 'sexta  com a IARA!', fields: { noSlow: true } }),
      {},
      asBruno,
    )

    expect(outcome).toMatchObject({
      exitCode: 2,
      output: {
        error: { code: 'invalid_usage', reason: 'program_name_taken' },
      },
    })
  })

  test('saved over its old name, it is renamed in place', async () => {
    const fixture = useFixtureWithPresets()
    await save(fixture)
    await save(fixture, { name: 'Domingo', fields: { noSlow: true } })

    await fixture.ok(
      programSave({
        name: 'Sexta só nós',
        fields: { noSad: true },
        previous: 'sexta com a iara',
      }),
      {},
      asBruno,
    )
    const renamed = await fixture.run(
      programSave({
        name: 'Domingo',
        fields: { noSad: true },
        previous: 'Sexta só nós',
      }),
      {},
      asBruno,
    )
    const listed = await fixture.ok(presets(), {}, asBruno)

    expect(renamed).toMatchObject({
      output: { error: { reason: 'program_name_taken' } },
    })
    expect(listed.filter((p) => p.own)).toEqual([
      { name: 'Sexta só nós', fields: { noSad: true }, own: true },
      { name: 'Domingo', fields: { noSlow: true }, own: true },
    ])
  })

  test.each([
    ['no name', { name: '  ', fields: { noSad: true } }, 'name_required'],
    ['no Clima nor Restrição', { name: 'Vazio', fields: {} }, 'empty_program'],
    [
      'a name too long',
      { name: 'x'.repeat(41), fields: { noSad: true } },
      'name_too_long',
    ],
  ])('%s is refused', async (_, program, reason) => {
    const fixture = useFixtureWithPresets()

    const outcome = await fixture.run(programSave(program), {}, asBruno)

    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage', reason } },
    })
  })

  test('a Clima outside moods.toml is refused as a request would be', async () => {
    const fixture = useFixtureWithPresets()

    const outcome = await fixture.run(
      programSave({ name: 'Alegre', fields: { moods: ['alegre'] } }),
      {},
      asBruno,
    )

    expect(outcome).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage' } },
    })
    expect(JSON.stringify(outcome.output)).toContain("o Clima 'alegre'")
  })

  test('removed, it is gone; one she does not have is unknown_program', async () => {
    const fixture = useFixtureWithPresets()
    await save(fixture)

    const removed = await fixture.ok(
      programRemove({ name: 'SEXTA com a iara' }),
      {},
      asBruno,
    )
    const listed = await fixture.ok(presets(), {}, asBruno)
    const again = await fixture.run(
      programRemove({ name: 'Sexta com a Iara' }),
      {},
      asBruno,
    )

    expect(removed).toEqual({ removed: 'Sexta com a Iara' })
    expect(listed.some((p) => p.own)).toBe(false)
    expect(again).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'unknown_program' } },
    })
  })

  test.each([
    ['not JSON', '{'],
    ['not a list', '{"name": "x"}'],
    ['without a name', '[{"no_sad": true}]'],
    ['with a key it does not know', '[{"name": "x", "climas": []}]'],
  ])('a saved file %s is invalid_data', async (_, text) => {
    const fixture = useFixtureWithPresets()
    fixture.docs.write('programs/bruno.json', text)

    const outcome = await fixture.run(presets(), {}, asBruno)

    expect(outcome).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'invalid_data' } },
    })
  })

  test('a saved file with the names she hid reads as her list', async () => {
    const fixture = useFixtureWithPresets()
    fixture.docs.write(
      'programs/bruno.json',
      '{"programs": [{"name": "x", "no_sad": true}], "hidden_presets": ["Encontro"]}',
    )

    const listed = await fixture.ok(presets(), {}, asBruno)

    expect(listed.map((p) => p.name)).toEqual(['Noite com as crianças', 'x'])
  })
})

// Programas fixos, hers to change (#1154): her version under the fixed
// name takes its place for her, a fixed one she removes is hidden for her,
// and "Restaurar padrões" undoes both.
describe('a fixed Programa', () => {
  const DATE: ProgramSaveInput = {
    name: 'encontro',
    fields: { moods: ['tenso'], maxDuration: 100 },
  }

  const names = async (fixture: Fixture, owner = asBruno) =>
    (await fixture.ok(presets(), {}, owner)).map((p) => p.name)

  test('saved under its name, hers takes its place in the list', async () => {
    const fixture = useFixtureWithPresets()
    await save(fixture)

    const saved = await save(fixture, DATE)
    const listed = await fixture.ok(presets(), {}, asBruno)

    expect(saved).toEqual({
      name: 'encontro',
      fields: { moods: ['tenso'], maxDuration: 100 },
      own: true,
      overrides: true,
    })
    expect(listed).toEqual([
      {
        name: 'Noite com as crianças',
        fields: { moods: ['leve'], child: 0 },
        own: false,
      },
      saved,
      { ...FRIDAY, fields: expect.anything(), own: true },
    ])
    expect(await fixture.ok(programChanges(), {}, asBruno)).toEqual({
      overridden: ['Encontro'],
      hidden: [],
    })
  })

  test('hers wins in recommend and in the Leitura do pedido', async () => {
    const fixture = useFixtureWithPresets()
    await save(fixture, DATE)

    const request = await fixture.ok(
      withProgram('Encontro', ONLY_OWNER),
      {},
      asBruno,
    )
    const reading = await fixture.ok(
      readRequest({ text: 'encontro' }),
      {},
      asBruno,
    )

    expect(request).toEqual({
      attendees: ['dono'],
      moods: ['tenso'],
      maxDuration: 100,
    })
    expect(reading.request).toEqual({ moods: ['tenso'], maxDuration: 100 })
  })

  test('another Pessoa still has the fixed one', async () => {
    const fixture = useFixtureWithPresets()
    await save(fixture, DATE)
    await fixture.ok(
      programRemove({ name: 'Noite com as crianças' }),
      {},
      asBruno,
    )

    const listed = await fixture.ok(presets(), {}, asVera)
    const request = await fixture.ok(
      withProgram('Encontro', ONLY_OWNER),
      {},
      asVera,
    )

    expect(listed).toEqual([
      {
        name: 'Noite com as crianças',
        fields: { moods: ['leve'], child: 0 },
        own: false,
      },
      {
        name: 'Encontro',
        fields: { moods: ['romântico'], unseen: true },
        own: false,
      },
    ])
    expect(request).toMatchObject({ moods: ['romântico'], unseen: true })
  })

  test('removed, it is hidden for her everywhere', async () => {
    const fixture = useFixtureWithPresets()

    const removed = await fixture.ok(
      programRemove({ name: 'ENCONTRO' }),
      {},
      asBruno,
    )
    const applied = await fixture.run(
      withProgram('Encontro', ONLY_OWNER),
      {},
      asBruno,
    )
    const reading = await fixture.ok(
      readRequest({ text: 'encontro' }),
      {},
      asBruno,
    )
    const again = await fixture.run(
      programRemove({ name: 'Encontro' }),
      {},
      asBruno,
    )

    expect(removed).toEqual({ removed: 'Encontro' })
    expect(await names(fixture)).toEqual(['Noite com as crianças'])
    expect(applied).toMatchObject({
      output: { error: { code: 'unknown_program' } },
    })
    expect(reading.understood.map((i) => i.field)).not.toContain('preset')
    expect(again).toMatchObject({
      output: { error: { code: 'unknown_program' } },
    })
    expect(JSON.parse(fixture.docs.read('programs/bruno.json'))).toEqual({
      programs: [],
      hidden_presets: ['Encontro'],
    })
    expect(await fixture.ok(programChanges(), {}, asBruno)).toEqual({
      overridden: [],
      hidden: ['Encontro'],
    })
  })

  test('her version removed, the fixed one does not come back', async () => {
    const fixture = useFixtureWithPresets()
    await save(fixture, DATE)

    await fixture.ok(programRemove({ name: 'Encontro' }), {}, asBruno)

    expect(await names(fixture)).toEqual(['Noite com as crianças'])
  })

  test('saved again under its name, a hidden one shows as hers', async () => {
    const fixture = useFixtureWithPresets()
    await fixture.ok(programRemove({ name: 'Encontro' }), {}, asBruno)

    await save(fixture, DATE)

    expect(await names(fixture)).toEqual(['Noite com as crianças', 'encontro'])
    expect(JSON.parse(fixture.docs.read('programs/bruno.json'))).toEqual([
      { name: 'encontro', moods: ['tenso'], max_duration: 100 },
    ])
  })

  test('edited by its name the first time, and renamed, it is hers alone', async () => {
    const fixture = useFixtureWithPresets()

    await save(fixture, { ...DATE, name: 'Encontro', previous: 'Encontro' })
    await save(fixture, {
      name: 'Jantar a dois',
      fields: DATE.fields,
      previous: 'Encontro',
    })

    expect(await fixture.ok(presets(), {}, asBruno)).toEqual([
      {
        name: 'Noite com as crianças',
        fields: { moods: ['leve'], child: 0 },
        own: false,
      },
      { name: 'Jantar a dois', fields: DATE.fields, own: true },
    ])
    expect(await names(fixture, asVera)).toContain('Encontro')
  })

  test('restored, her versions go and the hidden ones show', async () => {
    const fixture = useFixtureWithPresets()
    await save(fixture)
    await save(fixture, DATE)
    await fixture.ok(
      programRemove({ name: 'Noite com as crianças' }),
      {},
      asBruno,
    )

    const restored = await fixture.ok(programRestore(), {}, asBruno)
    const listed = await fixture.ok(presets(), {}, asBruno)
    const again = await fixture.ok(programRestore(), {}, asBruno)

    expect(restored).toEqual({
      restored: ['Noite com as crianças', 'Encontro'],
    })
    expect(listed.map((p) => [p.name, p.own])).toEqual([
      ['Noite com as crianças', false],
      ['Encontro', false],
      ['Sexta com a Iara', true],
    ])
    expect(again).toEqual({ restored: [] })
    expect(await fixture.ok(programChanges(), {}, asBruno)).toEqual({
      overridden: [],
      hidden: [],
    })
  })

  test('restored with nothing else of hers, her file is gone', async () => {
    const fixture = useFixtureWithPresets()
    await fixture.ok(programRemove({ name: 'Encontro' }), {}, asBruno)

    await fixture.ok(programRestore(), {}, asBruno)

    expect(fixture.docs.exists('programs/bruno.json')).toBe(false)
  })

  test('a fixed one that comes later shows for her too', async () => {
    const fixture = useFixtureWithPresets()
    await fixture.ok(programRemove({ name: 'Encontro' }), {}, asBruno)

    writeFileSync(
      join(fixture.config, 'presets.toml'),
      `${PRESETS}\n[Maratona]\nno_slow = true\n`,
    )

    expect(await names(fixture)).toEqual(['Noite com as crianças', 'Maratona'])
  })
})

// Presets

// Programas (#402): `presets.toml` read and checked, and the Leitura do
// pedido reading a Programa's name into its Climas and Restrições. The
// cases write their own `presets.toml`, so the shipped one can change.

const READING_PRESETS = `
["Noite com as crianças"]
moods = ["Leve", "pra rir"]
no_moods = ["assustador"]
child = 0
no_sad = true
max_duration = 110

[Encontro]
moods = ["romântico"]
unseen = true
since = 1990
language = "fr"
no_slow = true
no_violence = true
`

describe('presets.toml', () => {
  test('the shipped file reads', async () => {
    const presets = await useFixture().ok(readPresets)

    expect(presets.length).toBeGreaterThan(0)
  })

  test('the shipped child Programa leaves violent films out (#1103)', async () => {
    const presets = await useFixture().ok(readPresets)
    const child = presets.find((p) => p.fields.child !== undefined)

    expect(child?.fields.noViolence).toBe(true)
  })

  test('each Programa in the file order, its Climas as moods.toml spells them', async () => {
    const presets = await useFixtureWithPresets(READING_PRESETS).ok(readPresets)

    expect(presets).toEqual([
      {
        name: 'Noite com as crianças',
        fields: {
          moods: ['leve', 'pra rir'],
          noMoods: ['assustador'],
          child: 0,
          maxDuration: 110,
          noSad: true,
        },
      },
      {
        name: 'Encontro',
        fields: {
          moods: ['romântico'],
          since: 1990,
          language: 'fr',
          unseen: true,
          noSlow: true,
          noViolence: true,
        },
      },
    ])
  })

  test.each([
    ['a Clima outside moods.toml', 'moods = ["alegre"]', "o Clima 'alegre'"],
    [
      'a Nada de um Clima outside moods.toml',
      'no_moods = ["alegre"]',
      "o Clima 'alegre'",
    ],
    ['a key it does not know', 'climas = ["leve"]', 'climas'],
    ['a Restrição that makes no sense', 'child = 30', '--crianca'],
    ['a value of the wrong kind', 'unseen = "sim"', 'unseen'],
  ])('%s is invalid_config', async (_, line, message) => {
    const fixture = useFixtureWithPresets(`[Encontro]\n${line}\n`)

    const outcome = await fixture.run(readPresets)

    expect(outcome).toMatchObject({
      exitCode: 1,
      output: { error: { code: 'invalid_config' } },
    })
    expect(JSON.stringify(outcome.output)).toContain(
      "presets.toml ['Encontro']",
    )
    expect(JSON.stringify(outcome.output)).toContain(message)
  })
})

describe('the Leitura do pedido reads a Programa', () => {
  test('its name is its Climas and Restrições', async () => {
    const reading = await useFixtureWithPresets(READING_PRESETS).ok(
      readRequest({ text: 'encontro com a Iara' }),
    )

    expect(reading.request).toEqual({
      moods: ['romântico'],
      since: 1990,
      language: 'fr',
      unseen: true,
      noSlow: true,
      noViolence: true,
      attendees: ['iara'],
    })
    expect(reading.understood.map((i) => [i.field, i.words, i.label])).toEqual([
      ['preset', 'encontro', 'Programa: Encontro'],
      ['attendees', 'Iara', 'Presente: Iara'],
    ])
    expect(reading.notUnderstood).toEqual([])
  })

  test('a longer name wins over the words in it', async () => {
    const reading = await useFixtureWithPresets(READING_PRESETS).ok(
      readRequest({ text: 'Noite com as criancas, pra rir' }),
    )

    expect(reading.understood.map((i) => i.field)).toEqual(['preset', 'moods'])
    expect(reading.request).toEqual({
      moods: ['leve', 'pra rir'],
      noMoods: ['assustador'],
      child: 0,
      maxDuration: 110,
      noSad: true,
    })
  })

  test('a Clima of its own joins the Programa’s', async () => {
    const reading = await useFixtureWithPresets(READING_PRESETS).ok(
      readRequest({ text: 'encontro, algo tenso' }),
    )

    expect(reading.request.moods).toEqual(['romântico', 'tenso'])
  })

  test('the Cartaz’s Acrescentar reads it too', async () => {
    const reading = await useFixtureWithPresets(READING_PRESETS).ok(
      readRequest({ text: 'encontro', fields: ADDITION_FIELDS }),
    )

    expect(reading.understood.map((i) => i.field)).toEqual(['preset'])
  })
})

// Panel

// The Painel [panel] (#481): sliders of 5 steps that nudge the Regra's
// score, from `config/panel.toml`. In the fixture, Pequenos Milagres has
// 80,000 votes, Maré Baixa 32,000, Dia de Feira 13,000 and Mar Aberto
// 1,000.

describe('panelSliders', () => {
  test('gives each slider with its 5 steps, the number of each and the default', async () => {
    const sliders = await useFixture().ok(panelSliders)

    expect(sliders.find((s) => s.name === 'popularity')).toEqual({
      name: 'popularity',
      label: 'Conhecido ↔ Desconhecido',
      defaultStep: 3,
      steps: [
        { step: 1, label: 'bem conhecido', value: 2 },
        { step: 2, label: 'conhecido', value: 1 },
        { step: 3, label: 'tanto faz', value: 0 },
        { step: 4, label: 'desconhecido', value: -1 },
        { step: 5, label: 'bem desconhecido', value: -2 },
      ],
    })
  })
})

describe('a broken panel.toml', () => {
  const PANEL = readFileSync(join(ROOT, 'config/panel.toml'), 'utf8')
  const POPULARITY = PANEL.slice(
    PANEL.indexOf('[popularity]'),
    PANEL.indexOf(
      ']\n',
      PANEL.indexOf('steps', PANEL.indexOf('[popularity]')),
    ) + 2,
  )

  const refusal = async (fixture: Fixture, text: string) => {
    writeFileSync(join(fixture.config, 'panel.toml'), text)
    const out = await fixture.run(panelSliders)
    expect(out.exitCode).not.toBe(0)
    return JSON.stringify(out)
  }

  test('refuses a slider the engine does not have', async () => {
    expect(
      await refusal(
        useFixture(),
        `${PANEL}\n[loudness]\nlabel = "x"\ndefault = 3\nsteps = []\n`,
      ),
    ).toContain("a régua 'loudness' não existe no motor")
  })

  test('refuses a missing slider', async () => {
    expect(
      await refusal(useFixture(), PANEL.replace(POPULARITY, '')),
    ).toContain("falta a régua 'popularity'")
  })

  test('refuses a slider without 5 steps', async () => {
    expect(
      await refusal(
        useFixture(),
        PANEL.replace(
          POPULARITY,
          POPULARITY.replace(/ {2}\{ label = "bem desconhecido".*\n/, ''),
        ),
      ),
    ).toContain("a régua 'popularity' precisa de 5 passos")
  })

  test('refuses a default step outside 1 to 5', async () => {
    expect(
      await refusal(
        useFixture(),
        PANEL.replace(
          POPULARITY,
          POPULARITY.replace('default = 3', 'default = 6'),
        ),
      ),
    ).toContain("o passo padrão de 'popularity' vai de 1 a 5")
  })
})

const ask = (fixture: Fixture, request: Partial<RecommendRequest>) =>
  engineRecommendation(fixture, {
    attendees: ['dono'],
    count: 100,
    ...request,
  })

describe('the slider Conhecido ↔ Desconhecido', () => {
  test('step 1 pulls the films with many votes, step 5 those with few', async () => {
    const fixture = useFixture()
    const known = await ask(fixture, { panel: { popularity: 1 } })
    const unknown = await ask(fixture, { panel: { popularity: 5 } })

    // Pequenos Milagres has 80,000 votes, Mar Aberto 1,000.
    expect(film(known, 'Pequenos Milagres').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'Clima conhecido: 80.000 votos no IMDb',
        // (log10(80,000) − 3) / 3 = 0.6344; 2 × 0.6344 − 1 = 0.2687; × 0.1 × 2.
        contribution: 0.0537,
      }),
    )
    expect(film(unknown, 'Mar Aberto').filmLines).toContainEqual(
      expect.objectContaining({
        text: 'Clima desconhecido: 1.000 votos no IMDb',
        contribution: 0.2,
      }),
    )
    expect(titles(known).sort()).toEqual(titles(unknown).sort())
    expect(titles(known).indexOf('Mar Aberto')).toBeGreaterThan(
      titles(unknown).indexOf('Mar Aberto'),
    )
  })

  test('the default step ranks as no panel at all', async () => {
    const fixture = useFixture()

    expect(await ask(fixture, { panel: { popularity: 3 } })).toEqual(
      await ask(fixture, {}),
    )
  })

  test('the Clima conhecido ranks as step 2, and desconhecido as step 4', async () => {
    const fixture = useFixture()

    expect(titles(await ask(fixture, { moods: ['conhecido'] }))).toEqual(
      titles(await ask(fixture, { panel: { popularity: 2 } })),
    )
    expect(titles(await ask(fixture, { moods: ['desconhecido'] }))).toEqual(
      titles(await ask(fixture, { panel: { popularity: 4 } })),
    )
  })

  test('with the Clima of the same end, the larger bonus counts, not the sum', async () => {
    const fixture = useFixture()
    const both = await ask(fixture, {
      moods: ['conhecido'],
      panel: { popularity: 1 },
    })

    expect(
      film(both, 'Pequenos Milagres').filmLines.filter((l) =>
        l.text.startsWith('Clima conhecido'),
      ),
    ).toMatchObject([{ contribution: 0.0537 }])
  })
})

describe('a panel the engine does not have', () => {
  test.each([
    [{ popularity: 0 }, "a régua 'popularity' vai de 1 a 5, não 0"],
    [{ popularity: 2.5 }, "a régua 'popularity' vai de 1 a 5, não 2.5"],
    [{ loudness: 2 }, "o Painel não tem a régua 'loudness'"],
  ])('%o is invalid usage', async (panel, message) => {
    const out = await useFixture().run(
      recommend({
        attendees: ['dono'],
        panel: panel as RecommendRequest['panel'],
      }),
    )

    expect(out).toMatchObject({
      exitCode: 2,
      output: { error: { code: 'invalid_usage' } },
    })
    expect(JSON.stringify(out.output)).toContain(message)
  })
})
