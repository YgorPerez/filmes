import type { PlaybackProfile } from '@filmes/engine'

// HTMLMediaElement.audioTracks is optional in browsers. Leave native
// selection alone when the file or browser exposes no matching language.
type Audio = { language: string; enabled: boolean }
type Tracks = ArrayLike<Audio> & EventTarget

const language = (code: string) => code.toLowerCase().split('-')[0]

function preferred<T extends { language: string }>(tracks: T[], code: string) {
  return (
    tracks.find((t) => t.language.toLowerCase() === code.toLowerCase()) ??
    tracks.find((t) => language(t.language) === language(code))
  )
}

export function playbackTracks(
  video: HTMLVideoElement,
  profile: PlaybackProfile,
) {
  const audio = (video as HTMLVideoElement & { audioTracks?: Tracks })
    .audioTracks
  const text = video.textTracks
  function subtitles() {
    const spoken = audio && Array.from(audio).find((t) => t.enabled)?.language
    const hide =
      profile.subtitlesOnlyWhenAudioDiffers &&
      spoken &&
      language(spoken) === language(profile.subtitleLanguage)
    const tracks = Array.from(text).filter(
      (t) => t.kind === 'subtitles' || t.kind === 'captions',
    )
    const match = preferred(tracks, profile.subtitleLanguage)
    if (hide || match)
      for (const track of tracks)
        track.mode = !hide && track === match ? 'showing' : 'disabled'
  }
  function select() {
    if (audio) {
      const tracks = Array.from(audio)
      const choice =
        preferred(tracks, profile.preferredAudioLanguage) ??
        preferred(tracks, profile.fallbackAudioLanguage)
      if (choice) for (const track of tracks) track.enabled = track === choice
    }
    subtitles()
  }
  select()
  video.addEventListener('loadedmetadata', select)
  audio?.addEventListener('addtrack', select)
  audio?.addEventListener('change', subtitles)
  text.addEventListener('addtrack', subtitles)
  return () => {
    video.removeEventListener('loadedmetadata', select)
    audio?.removeEventListener('addtrack', select)
    audio?.removeEventListener('change', subtitles)
    text.removeEventListener('addtrack', subtitles)
  }
}
