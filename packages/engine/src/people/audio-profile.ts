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
  readonly preferredAudioLanguage: AudioLanguage
  readonly fallbackAudioLanguage: AudioLanguage
  readonly subtitleLanguage: AudioLanguage
  readonly autoplay: boolean
  readonly subtitlesOnlyWhenAudioDiffers: boolean
  readonly subtitleSize: SubtitleSize
  readonly subtitleStyle: SubtitleStyle
}

export const DEFAULT_AUDIO_PROFILE: PlaybackProfile = {
  preferredAudioLanguage: 'pt-BR',
  fallbackAudioLanguage: 'en',
  subtitleLanguage: 'pt-BR',
  autoplay: true,
  subtitlesOnlyWhenAudioDiffers: true,
  subtitleSize: 'medium',
  subtitleStyle: 'white',
}

const isOneOf = <T extends string>(
  values: readonly T[],
  value: unknown,
): value is T =>
  typeof value === 'string' && (values as readonly string[]).includes(value)

/** Checks the complete profile sent by a screen or TV client. */
export const checkPlaybackProfile = (
  value: unknown,
  defaultAutoplay = DEFAULT_AUDIO_PROFILE.autoplay,
): PlaybackProfile | string => {
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    return 'informe um perfil de reprodução'
  const profile = value as Record<string, unknown>
  if (!isOneOf(AUDIO_LANGUAGES, profile['preferredAudioLanguage']))
    return `idioma de áudio preferido inválido (use ${AUDIO_LANGUAGES.join(', ')})`
  if (!isOneOf(AUDIO_LANGUAGES, profile['fallbackAudioLanguage']))
    return `idioma de áudio alternativo inválido (use ${AUDIO_LANGUAGES.join(', ')})`
  if (!isOneOf(AUDIO_LANGUAGES, profile['subtitleLanguage']))
    return `idioma de legenda inválido (use ${AUDIO_LANGUAGES.join(', ')})`
  const { autoplay = defaultAutoplay } = profile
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
    autoplay,
    subtitlesOnlyWhenAudioDiffers: profile['subtitlesOnlyWhenAudioDiffers'],
    subtitleSize: profile['subtitleSize'],
    subtitleStyle: profile['subtitleStyle'],
  }
}
