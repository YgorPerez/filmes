/** The Aparência da legenda (#2045, map #2041; sliders and colours since
 * #3944): how a subtitle looks, saved in the Perfil de reprodução and the same
 * on the web, the phone and the TV. The fields are the engine's
 * `SubtitleAppearance`, and subtitle-look-golden.json holds the examples every
 * player follows. */
export type SubtitleAppearance = {
  /** The letters, in percent of the standard size. */
  subtitleScale: number
  subtitleColor: string
  subtitleEdge: string
  /** The outline's width, in percent of the standard one. */
  subtitleEdgeWidth: number
  subtitleEdgeColor: string
  subtitleBackground: number
  subtitleBackgroundColor: string
  subtitleFont: string
  /** Altura da legenda: a percentage of the picture, or the name a look of
   * before gave it. */
  subtitlePosition: string
}

/** A profile may come from before the sliders, with the two fields of then. */
export type KeptAppearance = Partial<SubtitleAppearance> & {
  subtitleSize?: string
  subtitleStyle?: string
}

type Field = keyof SubtitleAppearance
type Options = readonly (readonly [string, string])[]

const TEXT_COLOURS: Options = [
  ['#FFB52E', 'Laranja'],
  ['#FFFFFF', 'Branca'],
  ['#FFEB3B', 'Amarela'],
  ['#4DD0E1', 'Ciano'],
  ['#8BC34A', 'Verde'],
]

/** Of the outline and of the background. */
const DARK_COLOURS: Options = [
  ['#000000', 'Preta'],
  ['#424242', 'Cinza'],
  ['#0D2B52', 'Azul-escura'],
  ['#FFFFFF', 'Branca'],
]

const EDGE_OPTIONS: Options = [
  ['outline', 'Contorno'],
  ['shadow', 'Sombra'],
  ['raised', 'Relevo'],
  ['none', 'Nenhuma'],
]

const FONT_OPTIONS: Options = [
  ['sans', 'Sem serifa'],
  ['serif', 'Com serifa'],
  ['mono', 'Monoespaçada'],
]

/** Altura da legenda in percent of the picture. */
export function subtitleHeight(position: string) {
  if (position === 'top') return 80
  if (position === 'higher') return 22
  return /^(?:[5-9]|[1-7]\d|80)%$/.test(position)
    ? Number.parseInt(position, 10)
    : 6
}

type Range = {
  kind: 'range'
  field:
    | 'subtitleScale'
    | 'subtitlePosition'
    | 'subtitleBackground'
    | 'subtitleEdgeWidth'
  label: string
  min: number
  max: number
  step: number
}
type Listed = {
  kind: 'colour' | 'list'
  field: Exclude<Field, Range['field']>
  label: string
  options: Options
}
export type LookControl = Range | Listed

const MIN_SCALE = 50
const MAX_SCALE = 200
const SCALE_STEP = 2.5

export const steppedScale = (scale: number, by: -1 | 1) =>
  Math.max(MIN_SCALE, Math.min(MAX_SCALE, scale + by * SCALE_STEP))

/** What Personalizar changes, in order. */
export const LOOK_CONTROLS: readonly LookControl[] = [
  {
    kind: 'range',
    field: 'subtitleScale',
    label: 'Tamanho',
    min: MIN_SCALE,
    max: MAX_SCALE,
    step: SCALE_STEP,
  },
  {
    kind: 'range',
    field: 'subtitlePosition',
    label: 'Altura da legenda',
    min: 5,
    max: 80,
    step: 1,
  },
  {
    kind: 'list',
    field: 'subtitleFont',
    label: 'Fonte',
    options: FONT_OPTIONS,
  },
  {
    kind: 'colour',
    field: 'subtitleColor',
    label: 'Cor do texto',
    options: TEXT_COLOURS,
  },
  {
    kind: 'list',
    field: 'subtitleEdge',
    label: 'Borda',
    options: EDGE_OPTIONS,
  },
  {
    kind: 'range',
    field: 'subtitleEdgeWidth',
    label: 'Espessura do contorno',
    min: 25,
    max: 300,
    step: 5,
  },
  {
    kind: 'colour',
    field: 'subtitleEdgeColor',
    label: 'Cor da borda',
    options: DARK_COLOURS,
  },
  {
    kind: 'range',
    field: 'subtitleBackground',
    label: 'Opacidade do fundo',
    min: 0,
    max: 100,
    step: 1,
  },
  {
    kind: 'colour',
    field: 'subtitleBackgroundColor',
    label: 'Cor do fundo',
    options: DARK_COLOURS,
  },
]

/** The controls that change this look: what it does not draw has none. */
export const lookControls = (look: SubtitleAppearance) =>
  LOOK_CONTROLS.filter(
    ({ field }) =>
      (field !== 'subtitleEdgeWidth' || look.subtitleEdge === 'outline') &&
      (field !== 'subtitleEdgeColor' || look.subtitleEdge !== 'none') &&
      (field !== 'subtitleBackgroundColor' || look.subtitleBackground > 0),
  )

const percent = (value: number) => String(value).replace('.', ',') + '%'

/** Where a slider stands, and what it says. */
export function rangeOf(
  look: SubtitleAppearance,
  { field }: Pick<Range, 'field'>,
) {
  const value =
    field === 'subtitlePosition'
      ? subtitleHeight(look.subtitlePosition)
      : look[field]
  return { value, text: percent(value) }
}

/** The look after a slider moves. */
export const withRange = (
  look: SubtitleAppearance,
  field: Range['field'],
  value: number,
): SubtitleAppearance => ({
  ...look,
  [field]:
    field === 'subtitlePosition'
      ? value === subtitleHeight(PADRAO.subtitlePosition)
        ? PADRAO.subtitlePosition
        : `${value}%`
      : value,
})

/** What Personalizar's sheet, dialog and page say (#3369). */
export const CUSTOMIZE = {
  open: 'Personalizar',
  title: 'Personalizar legenda',
  undo: 'Voltar ao Padrão',
  colour: 'Outra cor',
} as const

/** Orange yellow with a black outline (#3944). */
export const PADRAO: SubtitleAppearance = {
  subtitleScale: 100,
  subtitleColor: '#FFB52E',
  subtitleEdge: 'outline',
  subtitleEdgeWidth: 100,
  subtitleEdgeColor: '#000000',
  subtitleBackground: 0,
  subtitleBackgroundColor: '#000000',
  subtitleFont: 'sans',
  subtitlePosition: 'bottom',
}

export const APPEARANCE_FIELDS = Object.keys(PADRAO) as readonly Field[]

/** The ready-made looks. */
export const SUBTITLE_PRESETS: readonly {
  id: string
  label: string
  values: SubtitleAppearance
}[] = [
  { id: 'padrao', label: 'Padrão', values: PADRAO },
  {
    id: 'branca',
    label: 'Branca',
    values: { ...PADRAO, subtitleColor: '#FFFFFF' },
  },
  {
    id: 'grande',
    label: 'Grande e legível',
    values: { ...PADRAO, subtitleScale: 150, subtitleBackground: 50 },
  },
  {
    id: 'amarelo',
    label: 'Amarelo clássico',
    values: { ...PADRAO, subtitleColor: '#FFEB3B', subtitleEdge: 'shadow' },
  },
  {
    id: 'fundo',
    label: 'Com fundo',
    values: { ...PADRAO, subtitleEdge: 'none', subtitleBackground: 75 },
  },
]

const OLD_SCALES: Record<string, number> = {
  'x-small': 75,
  small: 87.5,
  medium: 100,
  large: 125,
  'x-large': 150,
}

/** White was the default, so a look of before that is white has today's. */
const OLD_COLOURS: Record<string, string> = {
  yellow: '#FFEB3B',
  cyan: '#4DD0E1',
  green: '#8BC34A',
}

/** Only the appearance of a whole profile, one of before the sliders too. */
export function appearanceOf(profile: KeptAppearance): SubtitleAppearance {
  const old: Partial<SubtitleAppearance> = {
    subtitleScale: OLD_SCALES[profile.subtitleSize ?? ''],
    subtitleColor: OLD_COLOURS[profile.subtitleStyle ?? ''],
  }
  // No `Object.fromEntries`: a TV's Chromium 68 reads this too.
  return Object.assign(
    { ...PADRAO },
    ...APPEARANCE_FIELDS.map((field) => ({
      [field]: profile[field] ?? old[field] ?? PADRAO[field],
    })),
  )
}

/** The preset that looks like this; none for a Personalizada one. */
export function presetOf(look: SubtitleAppearance) {
  return SUBTITLE_PRESETS.find(({ values }) =>
    APPEARANCE_FIELDS.every((field) => values[field] === look[field]),
  )
}

/** The cue's look, for the rules of `subtitle-cue.css`. */
export const cueData = (look: SubtitleAppearance) => ({
  'data-edge': look.subtitleEdge,
  'data-font': look.subtitleFont,
  style: {
    '--cue-scale': look.subtitleScale / 100,
    '--cue-color': look.subtitleColor,
    '--cue-line': look.subtitleEdgeWidth / 100,
    '--cue-edge': look.subtitleEdgeColor,
    '--cue-box': `${look.subtitleBackground}%`,
    '--cue-back': look.subtitleBackgroundColor,
  },
})

const channels = (colour: string) =>
  [1, 3, 5].map((at) => Number.parseInt(colour.slice(at, at + 2), 16) / 255)

/** WCAG's relative luminance. */
const luminance = (rgb: readonly number[]) =>
  rgb
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i]!, 0)

const contrast = (one: readonly number[], other: readonly number[]) => {
  const lights = [luminance(one), luminance(other)]
  return (Math.max(...lights) + 0.05) / (Math.min(...lights) + 0.05)
}

/** The scenes this look is lost on: neither what is behind the letters nor
 * their edge sets them apart, at WCAG's 3:1 of a large text. */
export function vanishesIn(look: SubtitleAppearance) {
  const text = channels(look.subtitleColor)
  if (
    look.subtitleEdge !== 'none' &&
    contrast(text, channels(look.subtitleEdgeColor)) >= 3
  )
    return []
  const box = look.subtitleBackground / 100
  const behind = (scene: number) =>
    channels(look.subtitleBackgroundColor).map(
      (c) => c * box + scene * (1 - box),
    )
  return (
    [
      ['claras', 1],
      ['escuras', 0],
    ] as const
  ).flatMap(([name, scene]) =>
    contrast(text, behind(scene)) < 3 ? [name] : [],
  )
}

/** Says so beside the colours of a look `vanishesIn` finds. */
export function lostWords(look: SubtitleAppearance) {
  const scenes = vanishesIn(look)
  return scenes.length
    ? `Esta legenda pode sumir em cenas ${scenes.join(' e ')}.`
    : undefined
}

/** A colour as the sliders of "Outra cor" move it (#3945): the hue in degrees,
 * the other two in percent. */
export type Tint = { hue: number; saturation: number; light: number }

type TintControl = {
  part: keyof Tint
  label: string
  unit: string
  min: number
  max: number
  step: number
}

/** The sliders of "Outra cor", in order. The TV leaves the saturation out. */
export const TINT_CONTROLS: readonly TintControl[] = [
  { part: 'hue', label: 'Matiz', unit: '°', min: 0, max: 355, step: 5 },
  {
    part: 'saturation',
    label: 'Saturação',
    unit: '%',
    min: 0,
    max: 100,
    step: 1,
  },
  { part: 'light', label: 'Brilho', unit: '%', min: 0, max: 100, step: 1 },
]

export function tintOf(colour: string): Tint {
  const [r, g, b] = channels(colour) as [number, number, number]
  const most = Math.max(r, g, b)
  const span = most - Math.min(r, g, b)
  const light = most - span / 2
  if (span === 0) return { hue: 0, saturation: 0, light: light * 100 }
  const sixth =
    most === r
      ? ((g - b) / span + 6) % 6
      : most === g
        ? (b - r) / span + 2
        : (r - g) / span + 4
  return {
    hue: sixth * 60,
    saturation: (span / (1 - Math.abs(2 * light - 1))) * 100,
    light: light * 100,
  }
}

export function colourOf({ hue, saturation, light }: Tint) {
  const middle = light / 100
  const reach = (saturation / 100) * Math.min(middle, 1 - middle)
  return (
    '#' +
    [0, 8, 4]
      .map((from) => {
        const at = (from + hue / 30) % 12
        const part = middle - reach * Math.max(-1, Math.min(at - 3, 9 - at, 1))
        return Math.round(part * 255)
          .toString(16)
          .padStart(2, '0')
      })
      .join('')
      .toUpperCase()
  )
}

/** The colour after one slider moves. A grey has no hue to turn, nor has black
 * or white: they take a full one. */
export function withTint(tint: Tint, part: keyof Tint, value: number): Tint {
  const moved = { ...tint, [part]: value }
  if (part !== 'hue') return moved
  return {
    hue: value,
    saturation: tint.saturation || 100,
    light: tint.light > 0 && tint.light < 100 ? tint.light : 50,
  }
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

/** A libass colour, 0xRRGGBBAA with AA the transparency. */
const assColour = (colour: string, transparency = 0) =>
  Number.parseInt(colour.slice(1), 16) * 256 + transparency

/** The style an ASS subtitle is drawn with under this appearance, over
 * the file's own, in the units of its script. */
export function assStyle<T extends AssLook>(
  appearance: SubtitleAppearance,
  file: T,
  scriptHeight = 288,
): T {
  const size = (file.FontSize * appearance.subtitleScale) / 100
  const box = appearance.subtitleBackground
  const edge = appearance.subtitleEdge
  const width = (size / 16) * (appearance.subtitleEdgeWidth / 100)
  return {
    ...file,
    FontName: ASS_FONTS[appearance.subtitleFont] ?? 'Arial',
    FontSize: size,
    PrimaryColour: assColour(appearance.subtitleColor),
    // With a box (BorderStyle 3) libass paints it in the outline colour.
    BorderStyle: box > 0 ? 3 : 1,
    OutlineColour:
      box > 0
        ? assColour(
            appearance.subtitleBackgroundColor,
            Math.round(255 * (1 - box / 100)),
          )
        : assColour(appearance.subtitleEdgeColor),
    BackColour: assColour(appearance.subtitleEdgeColor, 0x80),
    Outline: box > 0 ? size / 8 : edge === 'outline' ? width : 0,
    Shadow: edge === 'shadow' || edge === 'raised' ? size / 20 : 0,
    MarginV:
      appearance.subtitlePosition === 'bottom'
        ? file.MarginV
        : assMargin(appearance.subtitlePosition, size, scriptHeight),
  }
}

/** The line the preview of the look shows. */
export const SAMPLE_CUE = 'Assim fica a legenda.'
