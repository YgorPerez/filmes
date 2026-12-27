import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import {
  LOOK_CONTROLS,
  PADRAO,
  SUBTITLE_PRESETS,
  appearanceChoices,
  appearanceOf,
  assStyle,
  cueData,
  lookControls,
  presetOf,
  rangeOf,
  subtitleHeight,
  vanishesIn,
  withChoice,
  withRange,
  type KeptAppearance,
  type SubtitleAppearance,
} from './subtitle-appearance.ts'

type Look = Partial<SubtitleAppearance>
const golden = JSON.parse(
  readFileSync(new URL('./subtitle-look-golden.json', import.meta.url), 'utf8'),
) as {
  standard: SubtitleAppearance
  ranges: Record<string, { min: number; max: number; step: number }>
  presets: { label: string; look: Look }[]
  heights: { position: string; percent: number }[]
  saved: { kept: KeptAppearance; look: Look }[]
  drawn: {
    look: Look
    cue: unknown
    ass: Record<string, string | number>
  }[]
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

void test('only what the look draws can be changed: no width without an outline, no colour for no box', () => {
  const labels = (change: Look) =>
    lookControls(look(change)).map((c) => c.label)
  const outlined = labels({})
  assert.ok(outlined.includes('Espessura do contorno'))
  assert.ok(!outlined.includes('Cor do fundo'))
  assert.ok(labels({ subtitleBackground: 1 }).includes('Cor do fundo'))
  assert.ok(
    !labels({ subtitleEdge: 'shadow' }).includes('Espessura do contorno'),
  )
  assert.ok(labels({ subtitleEdge: 'shadow' }).includes('Cor da borda'))
  assert.ok(!labels({ subtitleEdge: 'none' }).includes('Cor da borda'))
})

void test('the app’s lists offer a value set by a slider beside their own, and a choice keeps the kind of its field', () => {
  const sizes = (subtitleScale: number) =>
    appearanceChoices(look({ subtitleScale }))
      .find(({ field }) => field === 'subtitleScale')
      ?.options.map(([, label]) => label)
  assert.deepEqual(sizes(100), ['75%', '87,5%', '100%', '125%', '150%'])
  assert.deepEqual(sizes(110)?.at(-1), '110%')
  assert.deepEqual(
    withChoice(PADRAO, 'subtitleBackground', '50'),
    look({ subtitleBackground: 50 }),
  )
  assert.deepEqual(
    withChoice(PADRAO, 'subtitlePosition', '22'),
    look({ subtitlePosition: '22%' }),
  )
  assert.deepEqual(
    withChoice(PADRAO, 'subtitleColor', '#4DD0E1'),
    look({ subtitleColor: '#4DD0E1' }),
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
  Alignment: 2,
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
