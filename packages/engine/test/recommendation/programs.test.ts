// Programa pessoal (#634): a Pessoa's own named Programas, saved in
// filmes-dados under `programs/<slug>.json`, listed after the fixed ones of
// `presets.toml`, read by the Leitura do pedido and seen only by her.
import { writeFileSync } from 'node:fs'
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
} from '../../src/index.ts'
import { useFixture, type Fixture } from '../fixture.ts'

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

const useFixtureWithPresets = (): Fixture => {
  const fixture = useFixture()
  writeFileSync(join(fixture.config, 'presets.toml'), PRESETS)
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
      fields: { moods: ['leve'], maxDuration: 120, unseen: true, noSad: true },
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
