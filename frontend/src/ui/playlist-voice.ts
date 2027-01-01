// The voice a playlist starts in (#6130). hls.js starts in the playlist's own
// default, which may be a dub, and the `<video>` lists none of its voices.
import { PlaylistVoices } from '@filmes/finder/playlist-voices'
import {
  listedVoices,
  setUnheard,
  type ListedVoice,
} from '@filmes/finder/unheard-voices'
import type { HlsJsAdapter } from '@videojs/react/media/hlsjs-video'
import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react'

type Engine = NonNullable<HlsJsAdapter['engine']>
type PlaylistTrack = Engine['audioTracks'][number]
type Attach = (video: HTMLVideoElement | null) => (() => void) | undefined

type Choose = (tracks: readonly ListedVoice[]) => {
  voice?: ListedVoice
  leaves?: boolean
  fails?: boolean
}

/** Marks the voice at `first` as the playlist's only default, which hls.js starts
 * in. By its place, for two voices may say the same of themselves. A playlist
 * lists its voices again for each group of sound, and hls.js looks for a default
 * in the one it plays: there it is the voice that says the same. */
function startsWith(voices: PlaylistTrack[], first: number) {
  const chosen = voices[first]
  if (!chosen) return
  const { groupId, lang, name, default: main } = chosen
  const same = (voice: PlaylistTrack) =>
    voice.groupId !== groupId &&
    voice.lang === lang &&
    voice.name === name &&
    voice.default === main
  const defaults = voices.map((voice) => voice === chosen || same(voice))
  for (const [at, voice] of voices.entries()) voice.default = defaults[at]!
}

/** Starts the playlist of `media` in the voice `choose` gives, from its first
 * segment. `leaves`: no segment is asked for, another file comes. `fails`: the
 * element says so too, as of a file that broke. */
export function startInVoice(
  video: HTMLVideoElement,
  media: HlsJsAdapter,
  voices: PlaylistVoices,
  choose: Choose,
) {
  const parsed = 'hlsManifestParsed' as Extract<
    Parameters<Engine['on']>[0],
    'hlsManifestParsed'
  >
  let cancel: (() => void) | undefined
  const loading = () => {
    cancel?.()
    voices.follow(media.audioTracks)
    const { engine } = media
    if (!engine) return
    const read: Parameters<typeof engine.on<typeof parsed>>[1] = (
      _,
      { audioTracks, sessionData },
    ) => {
      const listed = listedVoices(audioTracks, sessionData)
      setUnheard(
        video,
        listed.flatMap(({ unheard }, at) => (unheard ? [String(at)] : [])),
      )
      const { voice, leaves, fails } = choose(listed)
      if (leaves) {
        engine.detachMedia()
        // hls.js starts to load once every listener heard the playlist.
        queueMicrotask(() => engine.stopLoad())
        if (fails) video.dispatchEvent(new Event('error'))
      } else if (voice) startsWith(audioTracks, listed.indexOf(voice))
    }
    engine.on(parsed, read)
    cancel = () => engine.off(parsed, read)
  }
  // The adapter can have its engine before React hands us its ref.
  loading()
  media.addEventListener('loadstart', loading)
  return () => {
    media.removeEventListener('loadstart', loading)
    cancel?.()
    voices.follow()
  }
}

/** What the voices of an element's playlist need: the adapter that reads it, and
 * the choice of the last render. */
type Playing = { reader: RefObject<HlsJsAdapter | null>; choose: Choose }

type PlayingRef = { readonly current: Playing | undefined }

/** Attaches the player to an element whose playlist has `voices`: the element
 * lists them before the player listens. */
function attachVoiced(
  video: HTMLVideoElement,
  attachPlayer: Attach,
  voices: PlaylistVoices,
  playing: PlayingRef,
) {
  const unlist = voices.on(video)
  const detach = attachPlayer(video)
  let stop: (() => void) | undefined
  let over = false
  const start = () => {
    const media = playing.current?.reader.current
    if (media && !over)
      stop = startInVoice(
        video,
        media,
        voices,
        (tracks) => playing.current?.choose(tracks) ?? {},
      )
  }
  start()
  // React may hand us the element before the adapter, in the same commit.
  if (!stop) queueMicrotask(start)
  return () => {
    over = true
    stop?.()
    detach?.()
    unlist()
  }
}

/** What attaches the player to an element, and what `useStartInVoice` tells
 * which voice of its playlist starts. */
export function usePlaylistVoices(attachPlayer: Attach, hls: boolean) {
  const [voices] = useState(() => new PlaylistVoices())
  const playing = useRef<Playing>(undefined)
  const attach = useCallback<Attach>(
    (video) =>
      video && hls
        ? attachVoiced(video, attachPlayer, voices, playing)
        : attachPlayer(video),
    [attachPlayer, hls, voices],
  )
  const tellVoice = useCallback((next: Playing) => {
    playing.current = next
  }, [])
  return { attach, tellVoice }
}

/** Chooses the voice in which the playlist that `reader` has starts. */
export function useStartInVoice(
  tellVoice: (next: Playing) => void,
  reader: Playing['reader'],
  choose: Choose,
) {
  useLayoutEffect(() => tellVoice({ reader, choose }))
}
