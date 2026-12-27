import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  LOOK_CONTROLS,
  PADRAO,
  SUBTITLE_PRESETS,
  TINT_CONTROLS,
  appearanceOf,
  assStyle,
  colourOf,
  cueData,
  lookControls,
  lostWords,
  presetOf,
  rangeOf,
  subtitleHeight,
  tintOf,
  vanishesIn,
  withRange,
  withTint,
  type KeptAppearance,
  type SubtitleAppearance,
  type Tint,
} from './subtitle-appearance.ts'

type Look = Partial<SubtitleAppearance>
const golden = JSON.parse(
  readFileSync(new URL('./subtitle-look-golden.json', import.meta.url), 'utf8'),
) as {
  standard: SubtitleAppearance
  ranges: Record<string, { min: number; max: number; step: number }>
  controls: {
    field: string
    label: string
    colours?: boolean
    options?: [string, string][]
  }[]
  hides: { look: Look; fields: string[] }[]
  presets: { label: string; look: Look }[]
  heights: { position: string; percent: number }[]
  saved: { kept: KeptAppearance; look: Look }[]
  drawn: {
    look: Look
    cue: unknown
    ass: Record<string, string | number>
  }[]
  tint: {
    ranges: Record<keyof Tint, { min: number; max: number; step: number }>
    colours: { colour: string; tint: Tint }[]
    moves: { from: string; moves: Partial<Tint>[]; colour: string }[]
  }
  vanishes: { look: Look; scenes: string[] }[]
}
const look = (change: Look = {}) => ({ ...golden.standard, ...change })

void test('Padrão is orange yellow with a black outline, and the ready styles are the ones of the table', () => {
  assert.deepEqual(PADRAO, golden.standard)
  assert.deepEqual(
    SUBTITLE_PRESETS.map(({ label, values }) => ({ label, look: values })),
    golden.presets.map((preset) => ({
      label: preset.label,
      look: look(preset.look),
    })),
  )
})

void test('a look saved before the sliders reads as the same look, and white as the new default', () => {
  for (const { kept, look: read } of golden.saved)
    assert.deepEqual(appearanceOf(kept), look(read))
  // The fields of today win over the ones an app from before reads.
  assert.deepEqual(
    appearanceOf({ ...PADRAO, subtitleSize: 'large', subtitleStyle: 'green' }),
    PADRAO,
  )
})

void test('a profile matches a preset by its look, whatever else it holds; one step off is Personalizada', () => {
  const profile = { ...PADRAO, subtitleLanguage: 'es', autoplay: false }
  assert.equal(presetOf(profile)?.label, 'Padrão')
  assert.equal(presetOf(look({ subtitleFont: 'serif' })), undefined)
  assert.deepEqual(appearanceOf(profile), PADRAO)
})

void test('the four sliders take any step of their range and say the value', () => {
  const sliders = LOOK_CONTROLS.filter((control) => control.kind === 'range')
  assert.deepEqual(
    Object.fromEntries(
      sliders.map(({ field, min, max, step }) => [field, { min, max, step }]),
    ),
    golden.ranges,
  )
  const [size, height] = sliders
  assert.deepEqual(rangeOf(look({ subtitleScale: 87.5 }), size!), {
    value: 87.5,
    text: '87,5%',
  })
  assert.equal(withRange(PADRAO, size!.field, 110).subtitleScale, 110)
  assert.equal(withRange(PADRAO, height!.field, 41).subtitlePosition, '41%')
  // Back at Padrão's own height, the look is Padrão again.
  assert.deepEqual(
    withRange(look({ subtitlePosition: '41%' }), height!.field, 6),
    PADRAO,
  )
})

void test('Altura is the one name of the height, whatever a look of before called it', () => {
  for (const { position, percent } of golden.heights)
    assert.equal(subtitleHeight(position), percent)
  assert.ok(!LOOK_CONTROLS.some(({ label }) => label === 'Posição'))
})

void test('Personalizar has the controls and the ready colours of the table, and only those the look draws', () => {
  assert.deepEqual(
    LOOK_CONTROLS.map((control) => ({
      field: control.field,
      label: control.label,
      ...(control.kind !== 'range' && {
        colours: control.kind === 'colour',
        options: control.options,
      }),
    })),
    golden.controls,
  )
  const fields = golden.controls.map(({ field }) => field)
  for (const { look: chosen, fields: hidden } of golden.hides)
    assert.deepEqual(
      lookControls(look(chosen)).map(({ field }) => field),
      fields.filter((field) => !hidden.includes(field)),
      JSON.stringify(chosen),
    )
})

const fileStyle = {
  Name: 'Default',
  FontName: 'Papyrus',
  FontSize: 40,
  PrimaryColour: 0x00ff0000,
  OutlineColour: 0x00000000,
  BackColour: 0x00000080,
  BorderStyle: 1,
  Outline: 2,
  Shadow: 1,
  MarginV: 20,
}

void test('a plain cue and an ASS one are drawn in the look, Padrão too', () => {
  for (const { look: drawn, cue, ass } of golden.drawn) {
    assert.deepEqual(cueData(look(drawn)), cue)
    const { Name, ...style } = assStyle(look(drawn), fileStyle, 720)
    assert.equal(Name, 'Default')
    const hex = (colour: number) =>
      colour.toString(16).toUpperCase().padStart(8, '0')
    assert.deepEqual(
      {
        ...style,
        PrimaryColour: hex(style.PrimaryColour),
        OutlineColour: hex(style.OutlineColour),
        BackColour: hex(style.BackColour),
      },
      ass,
    )
  }
})

void test('an ASS line at the greatest height leaves room for three rows of the largest size', () => {
  const highest = assStyle(
    look({ subtitlePosition: '80%', subtitleScale: 200 }),
    fileStyle,
    720,
  )
  assert.ok(highest.MarginV + 3 * highest.FontSize <= 720)
  assert.ok(highest.MarginV > 720 / 2)
})

void test('every ready style and ready colour is read on a light and on a dark scene; a look that is not, says so', () => {
  for (const { look: chosen, scenes } of golden.vanishes)
    assert.deepEqual(vanishesIn(look(chosen)), scenes)
  const text = LOOK_CONTROLS.find(({ field }) => field === 'subtitleColor')
  assert.equal(text?.kind, 'colour')
  for (const { label, values } of SUBTITLE_PRESETS)
    for (const [subtitleColor, name] of text.options)
      assert.deepEqual(
        vanishesIn({ ...values, subtitleColor }),
        [],
        `${label} · ${name}`,
      )
})

void test('a look that is lost says on which scenes', () => {
  assert.equal(lostWords(PADRAO), undefined)
  assert.equal(
    lostWords(look({ subtitleColor: '#000000' })),
    'Esta legenda pode sumir em cenas escuras.',
  )
})

void test('"Outra cor" reads a colour as hue, saturation and brightness, and gives the same one back', () => {
  assert.deepEqual(
    Object.fromEntries(
      TINT_CONTROLS.map(({ part, min, max, step }) => [
        part,
        { min, max, step },
      ]),
    ),
    golden.tint.ranges,
  )
  for (const { colour, tint } of golden.tint.colours) {
    const { hue, saturation, light } = tintOf(colour)
    const read = {
      hue: Math.round(hue),
      saturation: Math.round(saturation),
      light: Math.round(light),
    }
    assert.deepEqual(read, tint, colour)
    assert.equal(colourOf(tintOf(colour)), colour)
  }
})

void test('each slider of "Outra cor" changes what is seen, from a grey, black or white too', () => {
  for (const { from, moves, colour } of golden.tint.moves) {
    const parts = moves.flatMap(
      (move) => Object.entries(move) as [keyof Tint, number][],
    )
    const end = parts.reduce(
      (tint, [part, value]) => withTint(tint, part, value),
      tintOf(from),
    )
    assert.equal(colourOf(end), colour, `${from} ${JSON.stringify(moves)}`)
  }
})
