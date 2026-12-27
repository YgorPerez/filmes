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

/** What draws the letters apart from the picture (#2045). */
export const SUBTITLE_EDGES = ['none', 'outline', 'shadow', 'raised'] as const
export type SubtitleEdge = (typeof SUBTITLE_EDGES)[number]

/** The opacity of the box behind the text, in percent; 0 is no box. */
export const SUBTITLE_BACKGROUNDS = [0, 25, 50, 75, 100] as const
export type SubtitleBackground = (typeof SUBTITLE_BACKGROUNDS)[number]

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
  readonly maxResolution: 0 | 720 | 1080 | 2160
  readonly subtitlesOnlyWhenAudioDiffers: boolean
  readonly subtitleSize: SubtitleSize
  readonly subtitleStyle: SubtitleStyle
  /** Sincronização automática (#2048): a subtitle found only by the title
   * comes aligned to the file. */
  readonly subtitleAutosync: boolean
  readonly subtitleEdge: SubtitleEdge
  readonly subtitleBackground: SubtitleBackground
  readonly subtitleFont: SubtitleFont
  readonly subtitlePosition: SubtitlePosition
}

/** The Aparência da legenda (#2045): how a subtitle looks, the same on the
 * web, the phone and the TV. */
export type SubtitleAppearance = Pick<
  PlaybackProfile,
  | 'subtitleSize'
  | 'subtitleStyle'
  | 'subtitleEdge'
  | 'subtitleBackground'
  | 'subtitleFont'
  | 'subtitlePosition'
>

export const SUBTITLE_APPEARANCE_FIELDS = [
  'subtitleSize',
  'subtitleStyle',
  'subtitleEdge',
  'subtitleBackground',
  'subtitleFont',
  'subtitlePosition',
] as const satisfies readonly (keyof SubtitleAppearance)[]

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
  subtitleSize: 'medium',
  subtitleStyle: 'white',
  subtitleAutosync: true,
  subtitleEdge: 'outline',
  subtitleBackground: 0,
  subtitleFont: 'sans',
  subtitlePosition: 'bottom',
}

const isOneOf = <T extends string | number>(
  values: readonly T[],
  value: unknown,
): value is T => (values as readonly unknown[]).includes(value)

/** Whether two values of a field are the same: a list, by its order. */
export const sameValue = (a: unknown, b: unknown) =>
  Array.isArray(a) && Array.isArray(b) ? a.join() === b.join() : a === b

/** The appearance fields an older client leaves out keep their value. */
const checkAppearance = (
  profile: Record<string, unknown>,
  previous: PlaybackProfile,
): Omit<SubtitleAppearance, 'subtitleSize' | 'subtitleStyle'> | string => {
  const {
    subtitleEdge = previous.subtitleEdge,
    subtitleBackground = previous.subtitleBackground,
    subtitleFont = previous.subtitleFont,
    subtitlePosition = previous.subtitlePosition,
  } = profile
  if (!isOneOf(SUBTITLE_EDGES, subtitleEdge))
    return `contorno da legenda inválido (use ${SUBTITLE_EDGES.join(', ')})`
  if (!isOneOf(SUBTITLE_BACKGROUNDS, subtitleBackground))
    return `fundo da legenda inválido (use ${SUBTITLE_BACKGROUNDS.join(', ')})`
  if (!isOneOf(SUBTITLE_FONTS, subtitleFont))
    return `fonte da legenda inválida (use ${SUBTITLE_FONTS.join(', ')})`
  if (!isPosition(subtitlePosition))
    return `posição da legenda inválida (use ${SUBTITLE_POSITIONS.join(', ')})`
  return { subtitleEdge, subtitleBackground, subtitleFont, subtitlePosition }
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

/** Her audio list, from a client that sends it, or from one that only knows
 * the pair; the pair always says the same as the list. */
function checkAudio(
  profile: Record<string, unknown>,
  previous: PlaybackProfile,
): (AudioPair & Pick<PlaybackProfile, 'audioLanguages'>) | string {
  const { audioLanguages: list = previous.audioLanguages } = profile
  if (
    !Array.isArray(list) ||
    !list.length ||
    !list.every(isAudioChoice) ||
    new Set(list).size !== list.length
  )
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
      'autoplay' | 'autoSkip' | 'maxResolution' | 'subtitleAutosync'
    >
  | string => {
  const { autoplay = previous.autoplay, autoSkip = previous.autoSkip } = profile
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
  return { autoplay, autoSkip, maxResolution, subtitleAutosync }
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
  if (!isOneOf(SUBTITLE_SIZES, profile['subtitleSize']))
    return `tamanho de legenda inválido (use ${SUBTITLE_SIZES.join(', ')})`
  if (!isOneOf(SUBTITLE_STYLES, profile['subtitleStyle']))
    return `estilo de legenda inválido (use ${SUBTITLE_STYLES.join(', ')})`
  const appearance = checkAppearance(profile, previous)
  if (typeof appearance === 'string') return appearance
  return {
    ...audio,
    ...onlyThese,
    subtitleLanguage: profile['subtitleLanguage'],
    subtitleFallbacks: fallbacks,
    ...(theme && { theme }),
    ...toggles,
    subtitlesOnlyWhenAudioDiffers: profile['subtitlesOnlyWhenAudioDiffers'],
    subtitleSize: profile['subtitleSize'],
    subtitleStyle: profile['subtitleStyle'],
    ...appearance,
  }
}
