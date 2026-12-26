import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  SUBTITLE_PRESETS,
  appearanceChoices,
  appearanceOf,
  assStyle,
  cueData,
  presetOf,
  withChoice,
} from './subtitle-appearance.ts'

const padrao = {
  subtitleSize: 'medium',
  subtitleStyle: 'white',
  subtitleEdge: 'outline',
  subtitleBackground: 0,
  subtitleFont: 'sans',
  subtitlePosition: 'bottom',
}

void test('the presets are named in Portuguese, and Padrão is white, medium, outlined and boxless', () => {
  assert.deepEqual(
    SUBTITLE_PRESETS.map((preset) => preset.label),
    ['Padrão', 'Grande e legível', 'Amarelo clássico', 'Com fundo'],
  )
  assert.equal(presetOf(padrao)?.label, 'Padrão')
})

void test('a profile matches a preset by its look, whatever else it holds; one step off is Personalizada', () => {
  const profile = { ...padrao, subtitleLanguage: 'es', autoplay: false }
  assert.equal(presetOf(profile)?.label, 'Padrão')
  assert.equal(presetOf({ ...padrao, subtitleFont: 'serif' }), undefined)
  assert.deepEqual(appearanceOf(profile), padrao)
})

void test('Personalizar offers a height set in the player beside its own three, and no fourth without one', () => {
  const heights = (subtitlePosition: string) =>
    appearanceChoices({ ...padrao, subtitlePosition })
      .find(({ field }) => field === 'subtitlePosition')
      ?.options.map(([, label]) => label)
  assert.deepEqual(heights('bottom'), ['Embaixo', 'Um pouco acima', 'No alto'])
  assert.deepEqual(heights('45%'), [
    'Embaixo',
    'Um pouco acima',
    'No alto',
    '45%',
  ])
})

void test('a choice changes its own field alone, and the background stays a number', () => {
  assert.deepEqual(withChoice(padrao, 'subtitleSize', 'large'), {
    ...padrao,
    subtitleSize: 'large',
  })
  assert.deepEqual(withChoice(padrao, 'subtitleBackground', '50'), {
    ...padrao,
    subtitleBackground: 50,
  })
})

void test('the cue carries its look as data attributes, its size and box as CSS variables', () => {
  assert.deepEqual(
    cueData({ ...padrao, subtitleSize: 'large', subtitleBackground: 75 }),
    {
      'data-color': 'white',
      'data-edge': 'outline',
      'data-font': 'sans',
      style: { '--cue-scale': 1.25, '--cue-box': '75%' },
    },
  )
})

const fileStyle = {
  Name: 'Default',
  FontName: 'Arial',
  FontSize: 40,
  PrimaryColour: 0xffffff00,
  OutlineColour: 0x00000000,
  BackColour: 0x00000080,
  BorderStyle: 1,
  Outline: 2,
  Shadow: 1,
  Alignment: 2,
  MarginV: 20,
}

void test('an ASS subtitle keeps its own style with Padrão, and takes any other look over it', () => {
  assert.equal(assStyle(padrao, fileStyle), undefined)
  const lifted = assStyle(
    { ...padrao, subtitlePosition: '25%' },
    fileStyle,
    720,
  )
  assert.equal(lifted?.MarginV, 180)
  // At the greatest height, three rows of the largest size still fit.
  const highest = assStyle(
    { ...padrao, subtitlePosition: '80%', subtitleSize: 'x-large' },
    fileStyle,
    720,
  )!
  assert.ok(highest.MarginV + 3 * highest.FontSize <= 720)
  assert.ok(highest.MarginV > 720 / 2)
  const yellow = assStyle(
    { ...padrao, subtitleStyle: 'yellow', subtitleEdge: 'shadow' },
    fileStyle,
  )
  assert.deepEqual(
    [yellow?.PrimaryColour, yellow?.Outline, (yellow?.Shadow ?? 0) > 0],
    [0xffeb3b00, 0, true],
  )
  const boxed = assStyle(
    { ...padrao, subtitleEdge: 'none', subtitleBackground: 75 },
    fileStyle,
  )
  // libass draws the box in the outline colour; 75% opaque is alpha 64.
  assert.deepEqual([boxed?.BorderStyle, boxed?.OutlineColour], [3, 0x00000040])
  const big = assStyle(
    { ...padrao, subtitleSize: 'x-large', subtitlePosition: 'top' },
    fileStyle,
  )
  assert.deepEqual([big?.FontSize, big?.Alignment], [60, 8])
})
