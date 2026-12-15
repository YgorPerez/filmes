import type { Profile } from './client'

type PlaybackProfile = Profile['playbackProfile']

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

function hideSubtitles(audio: Tracks | undefined, profile: PlaybackProfile) {
  const spoken = audio && Array.from(audio).find((t) => t.enabled)?.language
  return (
    profile.subtitlesOnlyWhenAudioDiffers &&
    spoken &&
    language(spoken) === language(profile.subtitleLanguage)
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
    const hide = hideSubtitles(audio, profile)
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

export type FilmPlayerProps = {
  shared?: {
    session: string
    viewers: readonly { person: string; name: string }[]
  }
  episode?: { season: number; episode: number; code: string }
  household: string
  person: string
  film: string
  position: number
  profile: PlaybackProfile
}
export type Source = { url: string; next: number }

export class NoSource extends Error {}

export async function post(
  { household, film, shared, episode }: FilmPlayerProps,
  action: 'resolver' | 'posicao' | 'assistida',
  data: object,
) {
  const selection = shared && {
    session: shared.session,
    attendees: shared.viewers.map((v) => v.person),
  }
  const response = await fetch((shared ? '/api/casa/' : '/api/tv/') + action, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      household,
      film,
      season: episode?.season,
      episode: episode?.episode,
      ...data,
      ...selection,
    }),
    keepalive: action === 'posicao',
  })
  if (action === 'resolver' && response.status === 404) throw new NoSource()
  if (!response.ok) throw new Error('Playback request failed')
  return response
}

export function watched(video: HTMLVideoElement) {
  return video.duration > 0 && video.currentTime > video.duration * 0.9
}

export async function reportViewing(
  props: FilmPlayerProps,
  viewers: readonly { person: string }[],
  index: number,
  day?: string,
  rating?: number,
) {
  const response = await post(props, 'assistida', {
    viewers: viewers.map(({ person }, i) => ({
      person,
      rating: i === index ? rating : undefined,
    })),
    day,
  })
  const { watched } = (await response.json()) as { watched: string }
  return watched
}
