/** The Aparência da legenda (#2045, map #2041): how a subtitle looks, saved
 * in the Perfil de reprodução and the same on the web, the phone and the TV.
 * The fields are the engine's `SubtitleAppearance`. */
export type SubtitleAppearance = {
  subtitleSize: string
  subtitleStyle: string
  subtitleEdge: string
  subtitleBackground: number
  subtitleFont: string
  subtitlePosition: string
}

export const APPEARANCE_FIELDS = [
  'subtitleSize',
  'subtitleStyle',
  'subtitleEdge',
  'subtitleBackground',
  'subtitleFont',
  'subtitlePosition',
] as const satisfies readonly (keyof SubtitleAppearance)[]

type Options = readonly (readonly [string, string])[]

/** The five sizes, smallest first, with the engine's values. */
export const SIZE_OPTIONS: Options = [
  ['x-small', 'Muito pequena'],
  ['small', 'Pequena'],
  ['medium', 'Média'],
  ['large', 'Grande'],
  ['x-large', 'Muito grande'],
]

export const COLOR_OPTIONS: Options = [
  ['white', 'Branca'],
  ['yellow', 'Amarela'],
  ['cyan', 'Ciano'],
  ['green', 'Verde'],
]

export const EDGE_OPTIONS: Options = [
  ['outline', 'Contorno'],
  ['shadow', 'Sombra'],
  ['raised', 'Relevo'],
  ['none', 'Nenhuma'],
]

/** The box behind the text: its opacity, from none to solid. */
export const BACKGROUND_OPTIONS: Options = [
  ['0', 'Sem fundo'],
  ['25', '25%'],
  ['50', '50%'],
  ['75', '75%'],
  ['100', 'Sólido'],
]

export const FONT_OPTIONS: Options = [
  ['sans', 'Sem serifa'],
  ['serif', 'Com serifa'],
  ['mono', 'Monoespaçada'],
]

export function subtitleHeight(position: string) {
  if (position === 'top') return 80
  if (position === 'higher') return 22
  return /^(?:[5-9]|[1-7]\d|80)%$/.test(position)
    ? Number.parseInt(position, 10)
    : 6
}

export const POSITION_OPTIONS: Options = [
  ['bottom', 'Embaixo'],
  ['higher', 'Um pouco acima'],
  ['top', 'No alto'],
]

/** Each choice of Personalizar: the field, its name and its options. */
export const APPEARANCE_CHOICES = [
  ['subtitleSize', 'Tamanho', SIZE_OPTIONS],
  ['subtitleStyle', 'Cor do texto', COLOR_OPTIONS],
  ['subtitleEdge', 'Borda', EDGE_OPTIONS],
  ['subtitleBackground', 'Fundo', BACKGROUND_OPTIONS],
  ['subtitleFont', 'Fonte', FONT_OPTIONS],
  ['subtitlePosition', 'Posição', POSITION_OPTIONS],
] as const

/** The choices of Personalizar for this look: a height set in the player
 * stands beside the three ready ones. */
export function appearanceChoices(look: SubtitleAppearance) {
  return APPEARANCE_CHOICES.map(([field, title, options]) => {
    const value = String(look[field])
    const own = field === 'subtitlePosition' && value.endsWith('%')
    return {
      field,
      title,
      value,
      options: own ? [...options, [value, value] as const] : options,
    }
  })
}

/** The look after one choice of Personalizar. */
export function withChoice(
  look: SubtitleAppearance,
  field: keyof SubtitleAppearance,
  value: string,
): SubtitleAppearance {
  return {
    ...look,
    [field]: field === 'subtitleBackground' ? Number(value) : value,
  }
}

/** What Personalizar's sheet, dialog and page say (#3369). */
export const CUSTOMIZE = {
  open: 'Personalizar',
  title: 'Personalizar legenda',
  undo: 'Voltar ao Padrão',
} as const

export const PADRAO: SubtitleAppearance = {
  subtitleSize: 'medium',
  subtitleStyle: 'white',
  subtitleEdge: 'outline',
  subtitleBackground: 0,
  subtitleFont: 'sans',
  subtitlePosition: 'bottom',
}

/** The ready-made looks; Padrão is a streaming service's: white, medium, a
 * dark outline and a soft shadow, no box. */
export const SUBTITLE_PRESETS: readonly {
  id: string
  label: string
  values: SubtitleAppearance
}[] = [
  { id: 'padrao', label: 'Padrão', values: PADRAO },
  {
    id: 'grande',
    label: 'Grande e legível',
    values: { ...PADRAO, subtitleSize: 'x-large', subtitleBackground: 50 },
  },
  {
    id: 'amarelo',
    label: 'Amarelo clássico',
    values: { ...PADRAO, subtitleStyle: 'yellow', subtitleEdge: 'shadow' },
  },
  {
    id: 'fundo',
    label: 'Com fundo',
    values: { ...PADRAO, subtitleEdge: 'none', subtitleBackground: 75 },
  },
]

/** Only the appearance of a whole profile. */
export function appearanceOf(profile: SubtitleAppearance): SubtitleAppearance {
  return Object.fromEntries(
    APPEARANCE_FIELDS.map((field) => [field, profile[field]]),
  ) as SubtitleAppearance
}

/** The preset that looks like this; none for a Personalizada one. */
export function presetOf(profile: SubtitleAppearance) {
  return SUBTITLE_PRESETS.find(({ values }) =>
    APPEARANCE_FIELDS.every((field) => values[field] === profile[field]),
  )
}

/** The cue's look, for the rules of `base.css` (the web's colours are
 * the DESIGN.md tokens there). */
const SCALES: Record<string, number> = {
  'x-small': 0.75,
  small: 0.875,
  medium: 1,
  large: 1.25,
  'x-large': 1.5,
}

export function cueData(appearance: SubtitleAppearance) {
  return {
    'data-color': appearance.subtitleStyle,
    'data-edge': appearance.subtitleEdge,
    'data-font': appearance.subtitleFont,
    style: {
      '--cue-scale': SCALES[appearance.subtitleSize] ?? 1,
      '--cue-box': `${appearance.subtitleBackground}%`,
    },
  }
}

/** libass colours, 0xRRGGBBAA with AA the transparency; the same as the
 * web's `--color-subtitle-*` tokens. */
const ASS_COLOURS: Record<string, number> = {
  white: 0xffffff00,
  yellow: 0xffeb3b00,
  cyan: 0x4dd0e100,
  green: 0x8bc34a00,
}

const ASS_FONTS: Record<string, string> = {
  sans: 'Arial',
  serif: 'Georgia',
  mono: 'Courier New',
}

/** The part of an ASS style (JASSUB's `ASSStyle`) the appearance sets. */
type AssLook = {
  FontName: string
  FontSize: number
  PrimaryColour: number
  OutlineColour: number
  BackColour: number
  BorderStyle: number
  Outline: number
  Shadow: number
  Alignment: number
  MarginV: number
}

/** The Altura da legenda in the script's own units, no higher than three rows
 * fit in the picture (#3551): libass lets the first ones out over the top. */
const assMargin = (position: string, size: number, scriptHeight: number) =>
  Math.round(
    Math.min(
      (scriptHeight * subtitleHeight(position)) / 100,
      Math.max(0, scriptHeight * 0.97 - 3.25 * size),
    ),
  )

const opaque = (percent: number) => Math.round(255 * (1 - percent / 100))

/** The style an ASS subtitle is drawn with under this appearance, over
 * the file's first style; none with Padrão, which keeps the file's own
 * typesetting. */
export function assStyle<T extends AssLook>(
  appearance: SubtitleAppearance,
  file: T,
  scriptHeight = 288,
): T | undefined {
  if (presetOf(appearance)?.id === 'padrao') return undefined
  const size = file.FontSize * (SCALES[appearance.subtitleSize] ?? 1)
  const box = appearance.subtitleBackground
  const edge = appearance.subtitleEdge
  return {
    ...file,
    FontName: ASS_FONTS[appearance.subtitleFont] ?? 'Arial',
    FontSize: size,
    PrimaryColour: ASS_COLOURS[appearance.subtitleStyle] ?? ASS_COLOURS.white,
    // With a box (BorderStyle 3) libass paints it in the outline colour.
    BorderStyle: box > 0 ? 3 : 1,
    OutlineColour: box > 0 ? opaque(box) : 0,
    BackColour: 0x00000080,
    Outline: box > 0 ? size / 8 : edge === 'outline' ? size / 16 : 0,
    Shadow: edge === 'shadow' || edge === 'raised' ? size / 20 : 0,
    Alignment: appearance.subtitlePosition === 'top' ? 8 : 2,
    MarginV: appearance.subtitlePosition.endsWith('%')
      ? assMargin(appearance.subtitlePosition, size, scriptHeight)
      : appearance.subtitlePosition === 'higher'
        ? file.MarginV + size * 3
        : file.MarginV,
  }
}

/** The line the preview of the look shows. */
export const SAMPLE_CUE = 'Assim fica a legenda.'
