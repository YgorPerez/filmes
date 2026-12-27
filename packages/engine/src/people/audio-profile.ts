export type ThemePreference = 'light' | 'dark' | 'system'

/** The languages offered by Finder TV's playback preferences. */
export const AUDIO_LANGUAGES = [
  'pt-BR',
  'en',
  'es',
  'fr',
  'de',
  'it',
  'ja',
  'ko',
  'zh',
  'ru',
  'hi',
  'ar',
] as const
export type AudioLanguage = (typeof AUDIO_LANGUAGES)[number]
/** An item of her audio list: a language, or the title's own. */
export type AudioChoice = AudioLanguage | 'original'

/** The size and the colour an app from before #3944 knows by name. */
export const SUBTITLE_SIZES = [
  'x-small',
  'small',
  'medium',
  'large',
  'x-large',
] as const
export type SubtitleSize = (typeof SUBTITLE_SIZES)[number]

export const SUBTITLE_STYLES = ['white', 'yellow', 'cyan', 'green'] as const
export type SubtitleStyle = (typeof SUBTITLE_STYLES)[number]

const SIZE_SCALES: Readonly<Record<SubtitleSize, number>> = {
  'x-small': 75,
  small: 87.5,
  medium: 100,
  large: 125,
  'x-large': 150,
}

/** A colour as the profile keeps it, `#RRGGBB` in capitals. */
export type SubtitleColor = `#${string}`

const STYLE_COLORS: Readonly<Record<SubtitleStyle, SubtitleColor>> = {
  white: '#FFFFFF',
  yellow: '#FFEB3B',
  cyan: '#4DD0E1',
  green: '#8BC34A',
}

/** The least and the greatest of each slider, in percent (#3944). */
export const SUBTITLE_RANGES = {
  subtitleScale: [50, 200],
  subtitleEdgeWidth: [25, 300],
  subtitleBackground: [0, 100],
} as const

const nearest = <T extends string>(
  names: readonly T[],
  away: (name: T) => number,
) => names.reduce((best, name) => (away(name) < away(best) ? name : best))

const channels = (color: SubtitleColor) =>
  [1, 3, 5].map((at) => Number.parseInt(color.slice(at, at + 2), 16))

const nearestSize = (scale: number) =>
  nearest(SUBTITLE_SIZES, (size) => Math.abs(SIZE_SCALES[size] - scale))

const nearestStyle = (color: SubtitleColor) => {
  const hers = channels(color)
  return nearest(SUBTITLE_STYLES, (style) =>
    channels(STYLE_COLORS[style]).reduce(
      (sum, value, i) => sum + (value - hers[i]!) ** 2,
      0,
    ),
  )
}

/** The fields of a look saved before #3944, as today's. White was the default
 * then: it has the default of today. */
export const savedLook = (size: unknown, style: unknown) => ({
  ...(isOneOf(SUBTITLE_SIZES, size) && { subtitleScale: SIZE_SCALES[size] }),
  ...(isOneOf(SUBTITLE_STYLES, style) &&
    style !== 'white' && { subtitleColor: STYLE_COLORS[style] }),
})

/** What draws the letters apart from the picture (#2045). */
export const SUBTITLE_EDGES = ['none', 'outline', 'shadow', 'raised'] as const
export type SubtitleEdge = (typeof SUBTITLE_EDGES)[number]

export const SUBTITLE_FONTS = ['sans', 'serif', 'mono'] as const
export type SubtitleFont = (typeof SUBTITLE_FONTS)[number]

export const SUBTITLE_POSITIONS = ['bottom', 'higher', 'top'] as const
export type SubtitlePosition =
  | (typeof SUBTITLE_POSITIONS)[number]
  | `${number}%`

function isPosition(value: unknown): value is SubtitlePosition {
  return (
    isOneOf(SUBTITLE_POSITIONS, value) ||
    (typeof value === 'string' && /^(?:[5-9]|[1-7]\d|80)%$/.test(value))
  )
}

/** A Pessoa's playback preferences across devices. */
export interface PlaybackProfile {
  readonly theme?: ThemePreference
  readonly skipFiller?: readonly string[]
  readonly animeVoices?: Readonly<Record<string, string>>
  readonly animeAudio?: 'dubbed' | 'subtitled' | 'default'
  /** The audio she accepts, in order (#3937). */
  readonly audioLanguages: readonly AudioChoice[]
  /** "Só estes" of the audio: no other language starts by itself. */
  readonly onlyAudioLanguages: boolean
  /** What an app from before #3937 knows of `audioLanguages`: its first item
   * and the first language after it (`audioPair`). */
  readonly preferredAudioLanguage: AudioChoice
  readonly fallbackAudioLanguage: AudioLanguage
  /** Her subtitle languages, in order: this one, then `subtitleFallbacks`. */
  readonly subtitleLanguage: AudioLanguage
  readonly subtitleFallbacks: readonly AudioLanguage[]
  /** "Só estes" of the subtitles. */
  readonly onlySubtitleLanguages: boolean
  readonly autoplay: boolean
  readonly autoSkip: boolean
  readonly hideSpoilers?: boolean
  readonly maxResolution: 0 | 720 | 1080 | 2160
  readonly subtitlesOnlyWhenAudioDiffers: boolean
  /** The nearest to `subtitleScale` and `subtitleColor`, for an app from
   * before #3944; never in her file. */
  readonly subtitleSize: SubtitleSize
  readonly subtitleStyle: SubtitleStyle
  /** The letters, in percent of the standard size. */
  readonly subtitleScale: number
  readonly subtitleColor: SubtitleColor
  /** Sincronização automática (#2048): a subtitle found only by the title
   * comes aligned to the file. */
  readonly subtitleAutosync: boolean
  readonly subtitleEdge: SubtitleEdge
  /** The outline's width, in percent of the standard one. */
  readonly subtitleEdgeWidth: number
  readonly subtitleEdgeColor: SubtitleColor
  /** The opacity of the box behind the text, in percent; 0 is no box. */
  readonly subtitleBackground: number
  readonly subtitleBackgroundColor: SubtitleColor
  readonly subtitleFont: SubtitleFont
  /** Altura da legenda, from 5% to 80%, or the name an app from before gives
   * it. */
  readonly subtitlePosition: SubtitlePosition
}

/** The Aparência da legenda (#2045): how a subtitle looks, the same on the
 * web, the phone and the TV. */
export type SubtitleAppearance = Pick<
  PlaybackProfile,
  (typeof SUBTITLE_APPEARANCE_FIELDS)[number]
>

/** What only a client of #3944 sends. */
const LOOK_FIELDS = [
  'subtitleScale',
  'subtitleColor',
  'subtitleEdgeWidth',
  'subtitleEdgeColor',
  'subtitleBackgroundColor',
] as const satisfies readonly (keyof PlaybackProfile)[]

export const SUBTITLE_APPEARANCE_FIELDS = [
  'subtitleSize',
  'subtitleStyle',
  'subtitleEdge',
  'subtitleBackground',
  'subtitleFont',
  'subtitlePosition',
  ...LOOK_FIELDS,
] as const satisfies readonly (keyof PlaybackProfile)[]

export const DEFAULT_AUDIO_PROFILE: PlaybackProfile = {
  audioLanguages: ['original', 'en'],
  onlyAudioLanguages: false,
  preferredAudioLanguage: 'original',
  fallbackAudioLanguage: 'en',
  subtitleLanguage: 'pt-BR',
  subtitleFallbacks: [],
  onlySubtitleLanguages: false,
  autoplay: true,
  autoSkip: false,
  maxResolution: 0,
  subtitlesOnlyWhenAudioDiffers: true,
  // The nearest to the orange yellow below.
  subtitleSize: 'medium',
  subtitleStyle: 'yellow',
  subtitleScale: 100,
  subtitleColor: '#FFB52E',
  subtitleAutosync: true,
  subtitleEdge: 'outline',
  subtitleEdgeWidth: 100,
  subtitleEdgeColor: '#000000',
  subtitleBackground: 0,
  subtitleBackgroundColor: '#000000',
  subtitleFont: 'sans',
  subtitlePosition: 'bottom',
}

const isOneOf = <T extends string | number>(
  values: readonly T[],
  value: unknown,
): value is T => (values as readonly unknown[]).includes(value)

const inRange = (
  field: keyof typeof SUBTITLE_RANGES,
  value: unknown,
): value is number => {
  const [least, greatest] = SUBTITLE_RANGES[field]
  return typeof value === 'number' && value >= least && value <= greatest
}

const isWhole = (
  field: keyof typeof SUBTITLE_RANGES,
  value: unknown,
): value is number => inRange(field, value) && Number.isInteger(value)

const readColor = (value: unknown) =>
  typeof value === 'string' && /^#[\dA-F]{6}$/iu.test(value)
    ? (value.toUpperCase() as SubtitleColor)
    : undefined

/** The size and the text's colour. An app from before sends back the names it
 * read, or the ones she chose there: a name takes the place of what she has
 * only when it is another, and never over a value of today that changed. */
const checkLetters = (
  profile: Record<string, unknown>,
  previous: PlaybackProfile,
) => {
  const {
    subtitleSize = previous.subtitleSize,
    subtitleStyle = previous.subtitleStyle,
    subtitleScale = previous.subtitleScale,
  } = profile
  if (!isOneOf(SUBTITLE_SIZES, subtitleSize))
    return `tamanho de legenda inválido (use ${SUBTITLE_SIZES.join(', ')})`
  if (!isOneOf(SUBTITLE_STYLES, subtitleStyle))
    return `estilo de legenda inválido (use ${SUBTITLE_STYLES.join(', ')})`
  if (!inRange('subtitleScale', subtitleScale))
    return 'tamanho da legenda inválido (use de 50 a 200)'
  const color = readColor(profile['subtitleColor'] ?? previous.subtitleColor)
  if (!color) return INVALID_COLOR
  return withNames(profile, previous, {
    subtitleSize,
    subtitleStyle,
    subtitleScale,
    subtitleColor: color,
  })
}

type Letters = Pick<
  PlaybackProfile,
  'subtitleSize' | 'subtitleStyle' | 'subtitleScale' | 'subtitleColor'
>

/** What `said` leaves: the names of an app from before, where they are news,
 * and else the values of today. */
function withNames(
  profile: Record<string, unknown>,
  previous: PlaybackProfile,
  said: Letters,
): Letters {
  const resized =
    said.subtitleScale === previous.subtitleScale &&
    said.subtitleSize !== previous.subtitleSize
  const recoloured =
    said.subtitleColor === previous.subtitleColor &&
    said.subtitleStyle !== previous.subtitleStyle &&
    !readBeforeDefault(profile, previous)
  const scale = resized ? SIZE_SCALES[said.subtitleSize] : said.subtitleScale
  const color = recoloured
    ? STYLE_COLORS[said.subtitleStyle]
    : said.subtitleColor
  return {
    subtitleScale: scale,
    subtitleSize: nearestSize(scale),
    subtitleColor: color,
    subtitleStyle: nearestStyle(color),
  }
}

const INVALID_COLOR = 'cor da legenda inválida (use #RRGGBB)'

/** A whole profile with no field of #3944 was read before it: its white is
 * the default of then, not a choice. */
const readBeforeDefault = (
  profile: Record<string, unknown>,
  previous: PlaybackProfile,
) =>
  profile['subtitleStyle'] === 'white' &&
  previous.subtitleColor === DEFAULT_AUDIO_PROFILE.subtitleColor &&
  LOOK_FIELDS.every((field) => profile[field] === undefined)

/** The edge and the box: their colours, width and opacity. */
const checkEdges = (
  profile: Record<string, unknown>,
  previous: PlaybackProfile,
) => {
  const {
    subtitleEdge = previous.subtitleEdge,
    subtitleEdgeWidth = previous.subtitleEdgeWidth,
    subtitleBackground = previous.subtitleBackground,
  } = profile
  if (!isOneOf(SUBTITLE_EDGES, subtitleEdge))
    return `contorno da legenda inválido (use ${SUBTITLE_EDGES.join(', ')})`
  if (!isWhole('subtitleEdgeWidth', subtitleEdgeWidth))
    return 'espessura do contorno inválida (use de 25 a 300)'
  if (!isWhole('subtitleBackground', subtitleBackground))
    return 'fundo da legenda inválido (use de 0 a 100)'
  const subtitleEdgeColor = readColor(
    profile['subtitleEdgeColor'] ?? previous.subtitleEdgeColor,
  )
  const subtitleBackgroundColor = readColor(
    profile['subtitleBackgroundColor'] ?? previous.subtitleBackgroundColor,
  )
  if (!subtitleEdgeColor || !subtitleBackgroundColor) return INVALID_COLOR
  return {
    subtitleEdge,
    subtitleEdgeWidth,
    subtitleEdgeColor,
    subtitleBackground,
    subtitleBackgroundColor,
  }
}

/** Whether two values of a field are the same: a list, by its order. */
export const sameValue = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b) ? a.join() === b.join() : a === b

/** The appearance fields an older client leaves out keep their value. */
const checkAppearance = (
  profile: Record<string, unknown>,
  previous: PlaybackProfile,
): SubtitleAppearance | string => {
  const letters = checkLetters(profile, previous)
  if (typeof letters === 'string') return letters
  const edges = checkEdges(profile, previous)
  if (typeof edges === 'string') return edges
  const {
    subtitleFont = previous.subtitleFont,
    subtitlePosition = previous.subtitlePosition,
  } = profile
  if (!isOneOf(SUBTITLE_FONTS, subtitleFont))
    return `fonte da legenda inválida (use ${SUBTITLE_FONTS.join(', ')})`
  if (!isPosition(subtitlePosition))
    return 'altura da legenda inválida (use de 5% a 80%)'
  return { ...letters, ...edges, subtitleFont, subtitlePosition }
}

type AudioPair = Pick<
  PlaybackProfile,
  'preferredAudioLanguage' | 'fallbackAudioLanguage'
>

const isAudioChoice = (value: unknown): value is AudioChoice =>
  value === 'original' || isOneOf(AUDIO_LANGUAGES, value)

/** The first language after the first item, which an app from before #3937
 * calls the alternative. */
const isAlternative = (
  choice: AudioChoice,
  index: number,
): choice is AudioLanguage => index > 0 && choice !== 'original'

/** The nearest an app from before #3937 has to the list. */
function audioPair(list: readonly AudioChoice[]): AudioPair {
  const [first = 'original'] = list
  return {
    preferredAudioLanguage: first,
    fallbackAudioLanguage:
      list.find(isAlternative) ??
      (first === 'original'
        ? DEFAULT_AUDIO_PROFILE.fallbackAudioLanguage
        : first),
  }
}

/** The list with what an app from before #3937 changed in the pair: each of the
 * two takes the place of the one it knew, and the rest stays. */
function withAudioPair(
  list: readonly AudioChoice[],
  { preferredAudioLanguage: first, fallbackAudioLanguage: next }: AudioPair,
): readonly AudioChoice[] {
  const before = audioPair(list)
  let changed = [...list]
  if (first !== before.preferredAudioLanguage)
    changed = [first, ...changed.slice(1).filter((choice) => choice !== first)]
  if (next !== before.fallbackAudioLanguage) {
    const at = changed.findIndex(isAlternative)
    // The same as the first is how it says that there is no alternative.
    const place = next === first ? [] : [next]
    if (at < 0) changed.splice(1, 0, ...place)
    else changed.splice(at, 1, ...place)
  }
  return [...new Set(changed)]
}

const isAudioList = (list: unknown): list is readonly AudioChoice[] =>
  Array.isArray(list) &&
  list.length > 0 &&
  list.every(isAudioChoice) &&
  new Set(list).size === list.length

/** Her audio list, from a client that sends it, or from one that only knows
 * the pair; the pair always says the same as the list. */
function checkAudio(
  profile: Record<string, unknown>,
  previous: PlaybackProfile,
): (AudioPair & Pick<PlaybackProfile, 'audioLanguages'>) | string {
  const { audioLanguages: list = previous.audioLanguages } = profile
  if (!isAudioList(list))
    return `escolha idiomas de áudio diferentes (use original, ${AUDIO_LANGUAGES.join(', ')})`
  // Only a client that sends the list may leave the pair out.
  const known: Partial<AudioPair> =
    profile['audioLanguages'] === undefined ? {} : audioPair(list)
  const {
    preferredAudioLanguage = known.preferredAudioLanguage,
    fallbackAudioLanguage = known.fallbackAudioLanguage,
  } = profile
  if (!isAudioChoice(preferredAudioLanguage))
    return `idioma de áudio preferido inválido (use original, ${AUDIO_LANGUAGES.join(', ')})`
  if (!isOneOf(AUDIO_LANGUAGES, fallbackAudioLanguage))
    return `idioma de áudio alternativo inválido (use ${AUDIO_LANGUAGES.join(', ')})`
  const pair = { preferredAudioLanguage, fallbackAudioLanguage }
  // A client that changed the list may send the pair as it read it.
  const kept = audioPair(previous.audioLanguages)
  const stale =
    !sameValue(list, previous.audioLanguages) &&
    pair.preferredAudioLanguage === kept.preferredAudioLanguage &&
    pair.fallbackAudioLanguage === kept.fallbackAudioLanguage
  const audioLanguages = stale ? list : withAudioPair(list, pair)
  return { audioLanguages, ...audioPair(audioLanguages) }
}

/** "Só estes" of each list, which an app from before #3937 leaves out. */
function checkOnlyThese(
  profile: Record<string, unknown>,
  previous: PlaybackProfile,
):
  | Pick<PlaybackProfile, 'onlyAudioLanguages' | 'onlySubtitleLanguages'>
  | string {
  const {
    onlyAudioLanguages = previous.onlyAudioLanguages,
    onlySubtitleLanguages = previous.onlySubtitleLanguages,
  } = profile
  if (
    typeof onlyAudioLanguages !== 'boolean' ||
    typeof onlySubtitleLanguages !== 'boolean'
  )
    return '"Só estes" deve ser sim ou não'
  return { onlyAudioLanguages, onlySubtitleLanguages }
}

function subtitleFallbacks(
  value: unknown,
  primary: AudioLanguage,
  previous: PlaybackProfile,
) {
  const list: unknown =
    value === undefined
      ? previous.subtitleFallbacks.filter((language) => language !== primary)
      : value
  if (
    !Array.isArray(list) ||
    list.length >= AUDIO_LANGUAGES.length ||
    !list.every((item: unknown): item is AudioLanguage =>
      isOneOf(AUDIO_LANGUAGES, item),
    ) ||
    new Set([primary, ...list]).size !== list.length + 1
  )
    return 'escolha idiomas diferentes para as legendas'
  // Canonicalize unchanged and empty lists like the scalar preferences.
  if (!list.length) return DEFAULT_AUDIO_PROFILE.subtitleFallbacks
  return list.join() === previous.subtitleFallbacks.join()
    ? previous.subtitleFallbacks
    : list
}

/** The switches and the quality an older client leaves out keep their
 * value. */
const checkToggles = (
  profile: Record<string, unknown>,
  previous: PlaybackProfile,
):
  | Pick<
      PlaybackProfile,
      | 'autoplay'
      | 'autoSkip'
      | 'hideSpoilers'
      | 'maxResolution'
      | 'subtitleAutosync'
    >
  | string => {
  const { autoplay = previous.autoplay, autoSkip = previous.autoSkip } = profile
  const { hideSpoilers = previous.hideSpoilers ?? false } = profile
  if (typeof hideSpoilers !== 'boolean')
    return 'ocultar spoilers deve ser sim ou não'
  const { maxResolution = previous.maxResolution } = profile
  const { subtitleAutosync = previous.subtitleAutosync } = profile
  if (
    maxResolution !== 0 &&
    maxResolution !== 720 &&
    maxResolution !== 1080 &&
    maxResolution !== 2160
  )
    return 'qualidade inválida (use Auto, 4K, 1080p ou 720p)'
  if (typeof subtitleAutosync !== 'boolean')
    return 'a sincronização automática deve ser sim ou não'
  if (typeof autoSkip !== 'boolean')
    return 'pular aberturas e resumos deve ser sim ou não'
  if (typeof autoplay !== 'boolean')
    return 'a reprodução automática deve ser sim ou não'
  return {
    autoplay,
    autoSkip,
    maxResolution,
    subtitleAutosync,
    ...(hideSpoilers && { hideSpoilers }),
  }
}

function validFillerShows(value: unknown): value is readonly string[] {
  return (
    Array.isArray(value) &&
    value.every(
      (id: unknown) => typeof id === 'string' && /^tt\d{5,12}$/.test(id),
    )
  )
}

function validVoices(
  value: unknown,
): value is Readonly<Record<string, string>> {
  return (
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.entries(value).every(
      ([id, language]) =>
        /^tt\d{5,12}$/.test(id) &&
        typeof language === 'string' &&
        /^(?:original|[a-z]{2,3}(?:-[a-z]{2})?)$/i.test(language),
    )
  )
}

/** Whether the pair alone gives the list back, as it did before #3937. */
export const pairSaysAll = (profile: PlaybackProfile) =>
  sameValue(
    withAudioPair(DEFAULT_AUDIO_PROFILE.audioLanguages, profile),
    profile.audioLanguages,
  )

/** Checks the complete profile sent by a screen or TV client. */
export const checkPlaybackProfile = (
  value: unknown,
  previous = DEFAULT_AUDIO_PROFILE,
): PlaybackProfile | string => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return 'informe um perfil de reprodução'
  const profile = value as Record<string, unknown>
  const audio = checkAudio(profile, previous)
  if (typeof audio === 'string') return audio
  const onlyThese = checkOnlyThese(profile, previous)
  if (typeof onlyThese === 'string') return onlyThese
  if (!isOneOf(AUDIO_LANGUAGES, profile['subtitleLanguage']))
    return `idioma de legenda inválido (use ${AUDIO_LANGUAGES.join(', ')})`
  const fallbacks = subtitleFallbacks(
    profile['subtitleFallbacks'],
    profile['subtitleLanguage'],
    previous,
  )
  if (typeof fallbacks === 'string') return fallbacks
  const {
    animeAudio = previous.animeAudio,
    animeVoices = previous.animeVoices,
    skipFiller = previous.skipFiller,
  } = profile
  if (skipFiller !== undefined && !validFillerShows(skipFiller))
    return 'série para pular fillers inválida'
  if (animeVoices !== undefined && !validVoices(animeVoices))
    return 'voz do anime inválida'
  if (
    animeAudio !== undefined &&
    !isOneOf(['dubbed', 'subtitled', 'default'] as const, animeAudio)
  )
    return 'áudio de animes inválido'
  const { theme = previous.theme } = profile
  if (
    theme !== undefined &&
    theme !== 'light' &&
    theme !== 'dark' &&
    theme !== 'system'
  )
    return 'tema inválido (use system, light ou dark)'
  const toggles = checkToggles(profile, previous)
  if (typeof toggles === 'string') return toggles
  if (typeof profile['subtitlesOnlyWhenAudioDiffers'] !== 'boolean')
    return 'a regra das legendas deve ser sim ou não'
  const appearance = checkAppearance(profile, previous)
  if (typeof appearance === 'string') return appearance
  return {
    ...audio,
    ...onlyThese,
    subtitleLanguage: profile['subtitleLanguage'],
    subtitleFallbacks: fallbacks,
    ...(theme && { theme }),
    ...(animeAudio && { animeAudio }),
    ...(animeVoices && { animeVoices }),
    ...(skipFiller && { skipFiller }),
    ...toggles,
    subtitlesOnlyWhenAudioDiffers: profile['subtitlesOnlyWhenAudioDiffers'],
    ...appearance,
  }
}
