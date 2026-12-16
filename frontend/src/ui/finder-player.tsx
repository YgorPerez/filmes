import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import {
  BufferingIndicator,
  CastButton,
  Container,
  Controls,
  createPlayer,
  FullscreenButton,
  Gesture,
  Hotkey,
  MuteButton,
  PiPButton,
  PlayButton,
  SeekButton,
  StatusAnnouncer,
  Time,
  TimeSlider,
  useAudioTrackOptions,
  useCaptionsOptions,
  VolumeSlider,
} from '@videojs/react'
import { Video, videoFeatures } from '@videojs/react/video'
import { GoogleCast } from '@videojs/react/extensions/google-cast'
import { createI18n } from '@videojs/react/i18n'
import ptBR from '@videojs/react/i18n/locales/pt-BR'
import {
  CastEnterIcon,
  CastExitIcon,
  FullscreenEnterIcon,
  FullscreenExitIcon,
  PauseIcon,
  PipEnterIcon,
  PipExitIcon,
  PlayIcon,
  SeekIcon,
  SpeechIcon,
  SpinnerIcon,
  VolumeHighIcon,
  VolumeOffIcon,
} from '@videojs/react/icons'
import {
  styledDefault,
  type FilmPlayerProps,
  type Source,
  type StyledSubtitle,
  type usePlayer,
} from '@filmes/finder/web-player'
import './finder-player.css'
import {
  PauseScreen,
  PlayerPanel,
  type PanelGroup,
} from './finder-player-panel'

// The Finder's web player (#1939, map #1932): Video.js 10 with a skin of our own, dark as the room, in the shape of a
// streaming service's: the picture fills the frame, the controls fade in over a gradient, the pause screen says what is
// playing and one side panel holds audio, subtitles and source. hls.js plays an HLS source (the PC service's remux),
// JASSUB draws an ASS subtitle with its styles, and Google Cast and picture-in-picture come from Video.js. The page loads
// this module lazily, when the source arrives: none of it is in the page's first JavaScript.

const { Player, usePlayer: useMediaStore } = createPlayer({
  features: videoFeatures,
})

// Only Portuguese: the default provider would ship every locale pack.
const { I18nProvider } = createI18n()

const HlsJsVideo = lazy(() =>
  import('@videojs/react/media/hlsjs-video').then((m) => ({
    default: m.HlsJsVideo,
  })),
)

const HLS = /\.m3u8($|[?#])/i

const control =
  'grid size-11 place-items-center rounded-full text-fg transition-transform hover:scale-110 focus-visible:outline-2 focus-visible:outline-fg data-hidden:hidden data-disabled:opacity-40 [&_svg]:size-6'

type PlayerControls = ReturnType<typeof usePlayer>

export type FinderPlayerProps = {
  source: Source
  player: PlayerControls
  profile: FilmPlayerProps['profile']
  details?: FilmPlayerProps['details']
  episode?: FilmPlayerProps['episode']
  /** Over the picture, bottom right: the next episode's countdown. */
  overlay?: ReactNode
}

/** JASSUB, fetched with its worker and WebAssembly only when an ASS subtitle
 * shows. */
async function styledRenderer(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  subUrl: string,
) {
  const { default: JASSUB } = await import('jassub')
  return canvas.isConnected ? new JASSUB({ video, canvas, subUrl }) : undefined
}

/** Draws an ASS subtitle over the picture with JASSUB, on a canvas of its own
 * (a new one per file: a canvas hands its drawing to the worker once). */
function StyledSubtitles({
  video,
  subtitle,
}: {
  video: HTMLVideoElement
  subtitle: StyledSubtitle
}) {
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  useEffect(() => {
    if (!canvas) return
    const renderer = styledRenderer(video, canvas, subtitle.url)
    return () => void renderer.then((r) => r?.destroy())
  }, [video, canvas, subtitle.url])
  return (
    <canvas
      ref={setCanvas}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full"
    />
  )
}

const languages = new Intl.DisplayNames(['pt-BR'], { type: 'language' })

function trackLabel(track: { label?: string; language: string }) {
  if (track.label) return track.label
  try {
    const name = languages.of(track.language) ?? track.language
    return name.charAt(0).toLocaleUpperCase('pt-BR') + name.slice(1)
  } catch {
    return track.language
  }
}

function useStyledChoice(
  video: HTMLVideoElement | null,
  source: Source,
  profile: FinderPlayerProps['profile'],
) {
  const tracks = source.styledSubtitles
  const [chosen, choose] = useState<number | null>(null)
  useEffect(() => {
    if (!video || !tracks?.length) return
    const pick = () => {
      const track = styledDefault(video, tracks, profile)
      if (track) choose(tracks.indexOf(track))
    }
    video.addEventListener('loadedmetadata', pick, { once: true })
    return () => video.removeEventListener('loadedmetadata', pick)
  }, [video, tracks, profile])
  const styled = tracks ?? []
  return { styled, chosen, choose }
}

function useAudioGroup(video: HTMLVideoElement | null): PanelGroup {
  const audio = useAudioTrackOptions({ formatTrack: trackLabel })
  const options = audio?.options ?? []
  return {
    label: 'Áudio',
    value: audio?.value ?? '',
    choices:
      options.length > 1
        ? options.map(({ value, label }) => ({ value, label }))
        : [],
    empty: 'O navegador não oferece outras faixas de áudio nesta fonte.',
    choose(value) {
      audio?.setValue(value)
      // The subtitle rule follows the spoken language (web-player.ts); a list
      // that does not announce the change still gets it.
      const list = (video as { audioTracks?: EventTarget } | null)?.audioTracks
      list?.dispatchEvent(new Event('change'))
    },
  }
}

/** The browser's subtitles and, "com estilo", the ASS ones JASSUB draws. */
function useSubtitleGroup(
  styled: ReturnType<typeof useStyledChoice>,
): PanelGroup {
  const captions = useCaptionsOptions({ formatTrack: trackLabel })
  const native = captions?.options ?? []
  const off = native[0]?.value ?? 'off'
  const choices = [
    ...native.slice(1).map(({ value, label }) => ({ value, label })),
    ...styled.styled.map((track, index) => ({
      value: 'ass' + index,
      label: trackLabel(track),
      note: 'com estilo',
    })),
  ]
  return {
    label: 'Legendas',
    value:
      styled.chosen === null ? (captions?.value ?? off) : 'ass' + styled.chosen,
    choices: choices.length
      ? [{ value: off, label: 'Sem legendas' }, ...choices]
      : [],
    empty: 'Nenhuma legenda disponível nesta fonte.',
    choose(value) {
      const index = value.startsWith('ass') ? Number(value.slice(3)) : null
      styled.choose(index)
      captions?.setValue(index === null ? value : off)
    },
  }
}

function sourceGroup(source: Source, player: PlayerControls): PanelGroup {
  return {
    label: 'Fonte',
    value: String(source.next),
    choices: source.sources.map((n) => ({
      value: String(n),
      label: 'Fonte ' + n,
      note: n === source.next ? 'em reprodução' : undefined,
    })),
    empty: 'Só esta fonte.',
    choose: (value) => void player.play(Number(value) - 1),
  }
}

function Panel({
  video,
  source,
  player,
  styled,
  onClose,
}: {
  video: HTMLVideoElement | null
  source: Source
  player: PlayerControls
  styled: ReturnType<typeof useStyledChoice>
  onClose: () => void
}) {
  const store = useMediaStore()
  const groups = [
    useAudioGroup(video),
    useSubtitleGroup(styled),
    sourceGroup(source, player),
  ]
  // The controls stay while the panel is open.
  useEffect(() => store.requestControlsLock(), [store])
  return <PlayerPanel groups={groups} busy={player.pending} onClose={onClose} />
}

function Heading({
  details,
  episode,
}: Pick<FinderPlayerProps, 'details' | 'episode'>) {
  if (!details) return null
  return (
    <p className="truncate text-title-s">
      {details.title}
      {episode && (
        <span className="text-fg-2">
          {' · ' +
            [episode.code, details.episodeTitle].filter(Boolean).join(' ')}
        </span>
      )}
    </p>
  )
}

function Pause({
  details,
  episode,
}: Pick<FinderPlayerProps, 'details' | 'episode'>) {
  const paused = useMediaStore(
    (s) => s.paused && s.started && !s.ended && !s.seeking,
  )
  if (!paused || !details) return null
  return (
    <PauseScreen
      title={details.title}
      episode={
        episode &&
        [episode.code, details.episodeTitle].filter(Boolean).join(' · ')
      }
      synopsis={details.synopsis}
    />
  )
}

function Progress() {
  return (
    <div className="flex items-center gap-3">
      <TimeSlider.Root className="group relative flex h-6 flex-1 cursor-pointer items-center">
        <TimeSlider.Track className="relative h-1 w-full rounded-full bg-fg/30 transition-[height] group-hover:h-1.5">
          <TimeSlider.Buffer className="absolute inset-y-0 left-0 w-(--media-slider-buffer) rounded-full bg-fg/40" />
          <TimeSlider.Fill className="absolute inset-y-0 left-0 w-(--media-slider-fill) rounded-full bg-brand" />
        </TimeSlider.Track>
        <TimeSlider.Thumb className="absolute left-(--media-slider-fill) size-3.5 -translate-x-1/2 scale-0 rounded-full bg-brand transition-transform group-hover:scale-100 focus-visible:scale-100" />
      </TimeSlider.Root>
      <Time.Value
        type="remaining"
        className="min-w-14 text-right text-caption tabular-nums"
      />
    </div>
  )
}

function Volume() {
  return (
    <div className="group/volume flex items-center">
      <MuteButton
        className={control}
        render={(attrs, state) => (
          <button {...attrs}>
            {state.muted ? <VolumeOffIcon /> : <VolumeHighIcon />}
          </button>
        )}
      />
      <VolumeSlider.Root className="relative hidden h-6 w-24 cursor-pointer items-center sm:flex">
        <VolumeSlider.Track className="relative h-1 w-full rounded-full bg-fg/30">
          <VolumeSlider.Fill className="absolute inset-y-0 left-0 w-(--media-slider-fill) rounded-full bg-fg" />
        </VolumeSlider.Track>
        <VolumeSlider.Thumb className="absolute left-(--media-slider-fill) size-3 -translate-x-1/2 rounded-full bg-fg" />
      </VolumeSlider.Root>
    </div>
  )
}

function EndControls({
  openPanel,
  panelButton,
}: {
  openPanel: () => void
  panelButton: Ref<HTMLButtonElement>
}) {
  return (
    <div className="ml-auto flex items-center gap-1 sm:ml-0">
      <button
        ref={panelButton}
        type="button"
        aria-label="Áudio, legendas e fonte"
        aria-haspopup="dialog"
        onClick={openPanel}
        className={control}
      >
        <SpeechIcon />
      </button>
      <PiPButton
        className={control}
        render={(attrs, state) => (
          <button {...attrs}>
            {state.pip ? <PipExitIcon /> : <PipEnterIcon />}
          </button>
        )}
      />
      <CastButton
        className={control}
        render={(attrs, state) => (
          <button {...attrs}>
            {state.connection === 'connected' ? (
              <CastExitIcon />
            ) : (
              <CastEnterIcon />
            )}
          </button>
        )}
      />
      <FullscreenButton
        className={control}
        render={(attrs, state) => (
          <button {...attrs}>
            {state.fullscreen ? (
              <FullscreenExitIcon />
            ) : (
              <FullscreenEnterIcon />
            )}
          </button>
        )}
      />
    </div>
  )
}

function Bar({
  details,
  episode,
  openPanel,
  panelButton,
}: Pick<FinderPlayerProps, 'details' | 'episode'> & {
  openPanel: () => void
  panelButton: Ref<HTMLButtonElement>
}) {
  return (
    <div className="pointer-events-auto flex flex-col gap-1 px-3 pb-2 sm:px-5">
      <Progress />
      <Controls.Group
        aria-label="Controles"
        className="flex items-center gap-1"
      >
        <PlayButton
          className={control}
          render={(attrs, state) => (
            <button {...attrs}>
              {state.paused ? <PlayIcon /> : <PauseIcon />}
            </button>
          )}
        />
        <SeekButton seconds={-10} className={control}>
          <SeekIcon className="-scale-x-100" />
        </SeekButton>
        <SeekButton seconds={10} className={control}>
          <SeekIcon />
        </SeekButton>
        <Volume />
        <div className="mx-2 hidden min-w-0 flex-1 justify-center sm:flex">
          <Heading details={details} episode={episode} />
        </div>
        <EndControls openPanel={openPanel} panelButton={panelButton} />
      </Controls.Group>
    </div>
  )
}

/** The controls over the picture, shown while the pointer moves. */
function Chrome(props: Parameters<typeof Bar>[0]) {
  return (
    <Controls.Root>
      <Controls.Backdrop className="pointer-events-none absolute inset-0 bg-scrim/50 transition-opacity duration-300 not-data-visible:opacity-0" />
      <Controls.Content className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-end transition-opacity duration-300 not-data-visible:opacity-0 has-focus-visible:opacity-100">
        <div className="mb-auto flex px-4 pt-3 sm:hidden">
          <Heading details={props.details} episode={props.episode} />
        </div>
        <Bar {...props} />
      </Controls.Content>
    </Controls.Root>
  )
}

/** The keys a streaming service answers to, on the focused player. */
function Shortcuts() {
  return (
    <>
      <Hotkey keys="Space" action="togglePaused" />
      <Hotkey keys="k" action="togglePaused" />
      <Hotkey keys="m" action="toggleMuted" />
      <Hotkey keys="f" action="toggleFullscreen" />
      <Hotkey keys="c" action="toggleSubtitles" />
      <Hotkey keys="i" action="togglePictureInPicture" />
      <Hotkey keys="ArrowLeft" action="seekStep" value={-10} />
      <Hotkey keys="j" action="seekStep" value={-10} />
      <Hotkey keys="ArrowRight" action="seekStep" value={10} />
      <Hotkey keys="l" action="seekStep" value={10} />
      <Hotkey keys="ArrowUp" action="volumeStep" />
      <Hotkey keys="ArrowDown" action="volumeStep" />
      <Hotkey keys="0-9" action="seekToPercent" />
      <Gesture
        type="tap"
        action="togglePaused"
        pointer="mouse"
        region="center"
      />
      <Gesture type="tap" action="toggleControls" pointer="touch" />
      <Gesture type="doubletap" action="toggleFullscreen" pointer="mouse" />
      <Gesture
        type="doubletap"
        action="seekStep"
        value={-10}
        pointer="touch"
        region="left"
      />
      <Gesture
        type="doubletap"
        action="seekStep"
        value={10}
        pointer="touch"
        region="right"
      />
    </>
  )
}

function Media({
  source,
  player,
  profile,
  episode,
  attach,
}: Omit<FinderPlayerProps, 'details' | 'overlay'> & {
  attach: (video: HTMLVideoElement | null) => (() => void) | undefined
}) {
  const label = episode
    ? 'Reprodução de ' + episode.code
    : 'Reprodução do filme'
  const media = {
    className: 'absolute inset-0 size-full bg-canvas object-contain',
    'aria-label': label,
    'data-subtitle-style': profile.subtitleStyle,
    'data-subtitle-size': profile.subtitleSize,
    playsInline: true,
    // The engine on this computer answers only this site's origin (#1938).
    crossOrigin: source.local ? ('anonymous' as const) : undefined,
    src: source.url,
    ref: attach,
    fallback: null,
    onLoadedMetadata: (event: { currentTarget: HTMLVideoElement }) =>
      player.loaded(event.currentTarget),
    onTimeUpdate: (event: { currentTarget: HTMLVideoElement }) =>
      player.track(event.currentTarget),
    onPlay: player.started,
    onPause: (event: { currentTarget: HTMLVideoElement }) =>
      player.save(event.currentTarget),
    onSeeked: (event: { currentTarget: HTMLVideoElement }) => {
      if (event.currentTarget.paused) player.save(event.currentTarget)
    },
    onEnded: (event: { currentTarget: HTMLVideoElement }) =>
      player.end(event.currentTarget),
    onSeeking: player.seeking,
    onError: () => void player.play(source.next, true),
  }
  return HLS.test(source.url) ? (
    <Suspense fallback={null}>
      <HlsJsVideo {...media} />
    </Suspense>
  ) : (
    <Video {...media} />
  )
}

/** The media events of an element built before React put it in the page. */
function catchUp(
  video: HTMLVideoElement,
  player: PlayerControls,
  next: number,
) {
  if (video.error) void player.play(next, true)
  else if (video.readyState >= HTMLMediaElement.HAVE_METADATA)
    player.loaded(video)
}

/** The rendered element, handed to the player as it enters the page. */
function useVideo(player: PlayerControls, source: Source) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)
  const { attach } = player
  // What the element did before it was in the page (below), handled with the
  // player of the last render.
  const early = useRef((video: HTMLVideoElement) =>
    catchUp(video, player, source.next),
  )
  useEffect(() => {
    early.current = (video) => catchUp(video, player, source.next)
  })
  const ref = useCallback(
    (element: HTMLVideoElement | null) => {
      setVideo(element)
      const detach = attach(element)
      // React builds the element before it commits it, and a lazy chunk's
      // render can wait in between: a quick file may have its metadata, or
      // its error, before the element is in the page, where React hears none
      // of its events.
      if (element) early.current(element)
      return detach
    },
    [attach],
  )
  return { video, ref }
}

export default function FinderPlayer(props: FinderPlayerProps) {
  const { source, player, details, episode, overlay } = props
  const { video, ref } = useVideo(player, source)
  const [panel, setPanel] = useState(false)
  const panelButton = useRef<HTMLButtonElement>(null)
  const styled = useStyledChoice(video, source, props.profile)
  const subtitle = styled.styled[styled.chosen ?? -1]
  return (
    <I18nProvider locale="pt-BR" translations={ptBR}>
      <Player>
        <Container
          data-theme="dark"
          className="group/player relative aspect-video w-full overflow-hidden rounded-md bg-canvas font-ui text-fg scheme-dark"
        >
          <Media {...props} attach={ref} />
          {video && subtitle && (
            <StyledSubtitles
              key={subtitle.url}
              video={video}
              subtitle={subtitle}
            />
          )}
          <GoogleCast />
          {!panel && <Pause details={details} episode={episode} />}
          <BufferingIndicator className="pointer-events-none absolute inset-0 z-10 hidden place-items-center data-visible:grid">
            <SpinnerIcon className="size-12 animate-spin text-fg" />
          </BufferingIndicator>
          <Chrome
            details={details}
            episode={episode}
            openPanel={() => setPanel(true)}
            panelButton={panelButton}
          />
          {overlay && (
            <div className="absolute right-4 bottom-24 z-10 w-[22rem] max-w-[calc(100%-2rem)]">
              {overlay}
            </div>
          )}
          {panel && (
            <Panel
              video={video}
              source={source}
              player={player}
              styled={styled}
              onClose={() => {
                setPanel(false)
                panelButton.current?.focus()
              }}
            />
          )}
          <Shortcuts />
          <StatusAnnouncer />
        </Container>
      </Player>
    </I18nProvider>
  )
}
