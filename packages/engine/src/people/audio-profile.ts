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

export const SUBTITLE_SIZES = ['small', 'medium', 'large'] as const
export type SubtitleSize = (typeof SUBTITLE_SIZES)[number]

export const SUBTITLE_STYLES = ['white', 'yellow', 'cyan', 'green'] as const
export type SubtitleStyle = (typeof SUBTITLE_STYLES)[number]

/** A Pessoa's playback preferences across devices. */
export interface PlaybackProfile {
  readonly preferredAudioLanguage: AudioLanguage | 'original'
  readonly fallbackAudioLanguage: AudioLanguage
  readonly subtitleLanguage: AudioLanguage
  readonly subtitleFallbacks: readonly AudioLanguage[]
  readonly autoplay: boolean
  readonly autoSkip: boolean
  readonly maxResolution: 0 | 720 | 1080 | 2160
  readonly subtitlesOnlyWhenAudioDiffers: boolean
  readonly subtitleSize: SubtitleSize
  readonly subtitleStyle: SubtitleStyle
  /** Sincronização automática (#2048): a subtitle found only by the title
   * comes aligned to the file. */
  readonly subtitleAutosync: boolean
}

export const DEFAULT_AUDIO_PROFILE: PlaybackProfile = {
  preferredAudioLanguage: 'original',
  fallbackAudioLanguage: 'en',
  subtitleLanguage: 'pt-BR',
  subtitleFallbacks: [],
  autoplay: true,
  autoSkip: false,
  maxResolution: 0,
  subtitlesOnlyWhenAudioDiffers: true,
  subtitleSize: 'medium',
  subtitleStyle: 'white',
  subtitleAutosync: true,
}

const isOneOf = <T extends string>(
  values: readonly T[],
  value: unknown,
): value is T =>
  typeof value === 'string' && (values as readonly string[]).includes(value)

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

/** Checks the complete profile sent by a screen or TV client. */
export const checkPlaybackProfile = (
  value: unknown,
  previous = DEFAULT_AUDIO_PROFILE,
): PlaybackProfile | string => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return 'informe um perfil de reprodução'
  const profile = value as Record<string, unknown>
  if (
    profile['preferredAudioLanguage'] !== 'original' &&
    !isOneOf(AUDIO_LANGUAGES, profile['preferredAudioLanguage'])
  )
    return `idioma de áudio preferido inválido (use original, ${AUDIO_LANGUAGES.join(', ')})`
  if (!isOneOf(AUDIO_LANGUAGES, profile['fallbackAudioLanguage']))
    return `idioma de áudio alternativo inválido (use ${AUDIO_LANGUAGES.join(', ')})`
  if (!isOneOf(AUDIO_LANGUAGES, profile['subtitleLanguage']))
    return `idioma de legenda inválido (use ${AUDIO_LANGUAGES.join(', ')})`
  const fallbacks = subtitleFallbacks(
    profile['subtitleFallbacks'],
    profile['subtitleLanguage'],
    previous,
  )
  if (typeof fallbacks === 'string') return fallbacks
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
  if (typeof profile['subtitlesOnlyWhenAudioDiffers'] !== 'boolean')
    return 'a regra das legendas deve ser sim ou não'
  if (!isOneOf(SUBTITLE_SIZES, profile['subtitleSize']))
    return `tamanho de legenda inválido (use ${SUBTITLE_SIZES.join(', ')})`
  if (!isOneOf(SUBTITLE_STYLES, profile['subtitleStyle']))
    return `estilo de legenda inválido (use ${SUBTITLE_STYLES.join(', ')})`
  return {
    preferredAudioLanguage: profile['preferredAudioLanguage'],
    fallbackAudioLanguage: profile['fallbackAudioLanguage'],
    subtitleLanguage: profile['subtitleLanguage'],
    subtitleFallbacks: fallbacks,
    autoplay,
    autoSkip,
    maxResolution,
    subtitlesOnlyWhenAudioDiffers: profile['subtitlesOnlyWhenAudioDiffers'],
    subtitleSize: profile['subtitleSize'],
    subtitleStyle: profile['subtitleStyle'],
    subtitleAutosync,
  }
}
