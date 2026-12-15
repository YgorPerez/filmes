import type { PlaybackProfile } from '@filmes/engine'
import { input } from './form-fields'

export const AUDIO_PROFILE_PATH = '/meu-gosto/audio'
export const AUDIO_PROFILE_ACTION = `${AUDIO_PROFILE_PATH}/enviar`

export const audioProfilePathOf = (person?: string) =>
  person === undefined
    ? AUDIO_PROFILE_PATH
    : `${AUDIO_PROFILE_PATH}?pessoa=${encodeURIComponent(person)}`

export const audioProfileInput = input({
  person: 'pessoa',
  preferredAudioLanguage: 'audio-preferido',
  fallbackAudioLanguage: 'audio-alternativo',
  subtitleLanguage: 'legenda-idioma',
  subtitlesOnlyWhenAudioDiffers: 'legenda-audio-diferente',
  subtitleSize: 'legenda-tamanho',
  subtitleStyle: 'legenda-estilo',
})
export type AudioProfileInput = ReturnType<typeof audioProfileInput.read>

/** Convert the screen's complete form into the engine's playback shape. */
export const parseAudioProfileForm = (
  form: AudioProfileInput,
): PlaybackProfile => ({
  preferredAudioLanguage:
    form.preferredAudioLanguage as PlaybackProfile['preferredAudioLanguage'],
  fallbackAudioLanguage:
    form.fallbackAudioLanguage as PlaybackProfile['fallbackAudioLanguage'],
  subtitleLanguage:
    form.subtitleLanguage as PlaybackProfile['subtitleLanguage'],
  subtitlesOnlyWhenAudioDiffers: form.subtitlesOnlyWhenAudioDiffers === 'sim',
  subtitleSize: form.subtitleSize as PlaybackProfile['subtitleSize'],
  subtitleStyle: form.subtitleStyle as PlaybackProfile['subtitleStyle'],
})
