import { NativeSelect, NativeSelectOption } from './shadcn/native-select'
import { VlcGuidance } from './vlc-guidance'
import { FinderLink, PreferredInApp } from './continue-in-app'
import { useQuery } from '@tanstack/react-query'
import { fadeControls } from './player-fade'
import { loadingStep } from './player-loading'
import { openStorage } from './billboard-marks'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef,
  Fragment,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import {
  BufferingIndicator,
  CastButton,
  Container,
  Controls,
  createPlayer,
  Gesture,
  Hotkey,
  MuteButton,
  PiPButton,
  PlayButton,
  SeekButton,
  Slider,
  StatusAnnouncer,
  Time,
  TimeSlider,
  useAudioTrackOptions,
  useHotkey,
  useDoubleTapGesture,
  useContainer,
  useCaptionsOptions,
  usePlaybackRateOptions,
  VolumeSlider,
} from '@videojs/react'
import { Video, videoFeatures } from '@videojs/react/video'
import { GoogleCast } from '@videojs/react/extensions/google-cast'
import { createI18n } from '@videojs/react/i18n'
import ptBR from '@videojs/react/i18n/locales/pt-BR'
import {
  CastEnterIcon,
  FullscreenEnterIcon,
  FullscreenExitIcon,
  GearIcon,
  PauseIcon,
  PipEnterIcon,
  PlayIcon,
  SeekIcon,
  SpeechIcon,
  CaptionsOnIcon,
  SpeedIcon,
  SpinnerIcon,
  VolumeHighIcon,
  VolumeOffIcon,
} from '@videojs/react/icons'
import {
  styledDefault,
  audioHint,
  type FilmPlayerProps,
  type Source,
  type StyledSubtitle,
  type usePlayer,
  useSeekThumbnails,
  delayLabel,
  NUDGE_STEP,
  subtitleCredit,
  subtitleSections,
  type ListedTrack,
} from '@filmes/finder/web-player'
import {
  CONTROLS_IDLE_MS,
  PLAYER_BAR_ACTIONS,
  PLAYER_OPTION_ROWS,
  optionRowLabel,
  type PlayerOptionKey,
} from '@filmes/finder/player-options'
import { browserStorage, PLAYBACK_QUALITIES } from '@filmes/finder/settings'
import {
  awaitExtension,
  declineExtension,
  extensionPage,
} from '@filmes/finder/extension'
import './finder-player.css'
import {
  DelayStepper,
  FilmFacts,
  SyncControls,
  LoadingScreen,
  PauseScreen,
  PlayerPanel,
  PlayingFacts,
  type PanelGroup,
  type PlayingFact,
} from './finder-player-panel'
import { EpisodeMenu, PlayerMenu, type MenuRow } from './finder-player-menu'
import { SourceList } from './finder-player-sources'
import {
  audioSources,
  sourceLabel,
  sourceNumber,
  type SourceDetail,
  spokenLabel,
  languageBase,
  playingDetails,
  playingSource,
  playingSourceLabel,
} from '@filmes/finder/source-details'
import { audioTrackLabel, switchNotice } from '@filmes/finder/play-labels'
import {
  languageBackLabels,
  languageElsewhereLabels,
  languageOfferLabels,
  OTHER_LANGUAGE,
} from '@filmes/finder/playback-recovery'
import { embeddedLabel } from '@filmes/finder/embedded-audio'
import { readLink } from '@filmes/finder/link-test'
import { starsLabel } from '@filmes/finder/stars'
import { useEmbeddedAudio, type EmbeddedAudio } from './embedded-audio'
import { DrawnCanvas } from './drawn-picture/drawn-canvas'
import { followDrawn } from './drawn-picture/drawn-cues'
import { useDrawing, type Drawing } from './drawn-picture/drawing'
import { keepsStart, leaveStart, startFile, type FileStart } from './file-start'
import { Icon, InlineIcon } from './ds/icons'
import { AppLink } from './outside-shell'
import { ReportProblem } from './report-button'
import { AUDIO_PROFILE_PATH } from '#/content/paths'
import { OverPicture } from './finder-skip'
import { appearanceRow } from './finder-player-appearance'
import { SubtitleCues, type CueRoom } from './subtitle-cue'
import {
  appearanceOf,
  assStyle,
  type SubtitleAppearance,
} from '@filmes/finder/subtitle-appearance'

// The Finder's web player (#1939, map #1932): Video.js 10 with a skin of our own, dark as the room, in the shape of a
// streaming service's: the picture fills the frame, the controls fade in over a dim, the pause screen says what is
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

const tap =
  'grid place-items-center rounded-full text-fg transition-colors hover:bg-fg/15 focus-visible:outline-2 focus-visible:outline-fg data-hidden:hidden data-disabled:opacity-40'
const control = tap + ' size-11 [&_svg]:size-6'

type PlayerControls = ReturnType<typeof usePlayer>

export type FinderPlayerProps = {
  film: string
  /** None yet: the server is still looking for one. */
  source?: Source
  player: PlayerControls
  profile: FilmPlayerProps['profile']
  details?: FilmPlayerProps['details']
  episode?: FilmPlayerProps['episode']
  /** Over the picture, bottom right: the next episode's countdown, shown
   * from the credits (the episode's Marcadores, #1946) or at the end. */
  overlay?: ReactNode
  /** The episode ended. */
  ended?: boolean
  /** Plays an episode in the same Casa, from the bar or the season list. */
  advance?: FilmPlayerProps['advance']
  /** The skip buttons' markers: the source's (IntroDB's), or those the
   * episode's audio fingerprint found (#1947). */
  markers?: Source['markers']
  /** The Aparência da legenda changed in Opções: save it for her. */
  onAppearance?: (appearance: SubtitleAppearance) => void
}
type Props = FinderPlayerProps & { source: Source }
type PanelKind =
  | 'episodes'
  | 'voice'
  | 'subtitles'
  | 'details'
  | 'options'
  | 'speed'

/** JASSUB, fetched with its worker and WebAssembly only when an ASS subtitle
 * shows. */
async function loadScript(url: string, signal: AbortSignal) {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('Subtitle unavailable')
  return response.text()
}

type Renderer = import('jassub').default
function styledRenderer(
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  subContent: string,
  drawn: boolean,
) {
  return import('jassub').then(({ default: JASSUB }) => {
    if (!canvas.isConnected) return undefined
    // An element with no picture tells JASSUB neither its size nor its frames.
    const renderer = new JASSUB(
      drawn ? { canvas, subContent } : { video, canvas, subContent },
    )
    const height = Number(/^PlayResY:\s*(\d+)/imu.exec(subContent)?.[1])
    scriptHeights.set(renderer, height || 288)
    return renderer
  })
}

const scriptHeights = new WeakMap<object, number>()

/** The Aparência da legenda over the file's first style; Padrão gives the
 * file its own styles back. */
async function restyle(
  renderer: NonNullable<Renderer>,
  appearance: SubtitleAppearance,
) {
  try {
    const [style] = await renderer.renderer.getStyles()
    const look =
      style && assStyle(appearance, style, scriptHeights.get(renderer))
    if (look) await renderer.renderer.styleOverride(look)
    else await renderer.renderer.disableStyleOverride()
  } catch {
    // A renderer gone or failing keeps the file's look: the film plays on.
  }
}

/** Out of the controls' way, as the plain cues (`CueArea`). */
const lift = (appearance: SubtitleAppearance, room: CueRoom) =>
  `-${(room.right ?? 0) / 2}px ` +
  (appearance.subtitlePosition === 'top'
    ? `${room.top}px`
    : `-${room.bottom}px`)

/** Draws an ASS subtitle over the picture with JASSUB, on a canvas of its own
 * (a new one per file: a canvas hands its drawing to the worker once). */
/** Keeps the renderer in the latest look, and the look for the next one. */
function useRestyle(
  renderer: { current: Renderer | undefined },
  appearance: SubtitleAppearance,
) {
  const look = useRef(appearance)
  useEffect(() => {
    look.current = appearance
    if (renderer.current) void restyle(renderer.current, appearance)
  }, [renderer, appearance])
  return look
}

function useSubtitleScript(url: string) {
  return useQuery({
    queryKey: ['subtitle-script', url],
    queryFn: ({ signal }) => loadScript(url, signal),
    gcTime: 0,
    staleTime: Infinity,
    retry: false,
  }).data
}

function StyledSubtitles({
  video,
  subtitle,
  delay,
  appearance,
  room,
  drawn,
}: {
  video: HTMLVideoElement
  subtitle: StyledSubtitle
  /** The subtitle delay, in ms (#1943). */
  delay: number
  appearance: SubtitleAppearance
  room: CueRoom
  /** The page draws the picture: the element has none (#3159). */
  drawn: boolean
}) {
  const script = useSubtitleScript(subtitle.url)
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const renderer = useRef<Renderer>(undefined)
  const look = useRestyle(renderer, appearance)
  // JASSUB draws the cue of `time + timeOffset`: a later subtitle reads back.
  const offset = -delay / 1000
  const latest = useRef(offset)
  useEffect(() => {
    latest.current = offset
    if (renderer.current) renderer.current.timeOffset = offset
  }, [offset])
  useEffect(() => {
    if (!canvas || !script) return
    // A JASSUB that fails to load draws nothing: the player plays on.
    const made = styledRenderer(video, canvas, script, drawn).catch(
      () => undefined,
    )
    const stop = new AbortController()
    const attach = async () => {
      const r = await made
      if (stop.signal.aborted) return
      renderer.current = r
      if (!r) return
      r.timeOffset = latest.current
      if (drawn) followDrawn(r, video, canvas, stop.signal)
      await restyle(r, look.current)
    }
    void attach()
    return () => {
      stop.abort()
      renderer.current = undefined
      void made.then((r) => r?.destroy())
    }
  }, [video, canvas, script, look, drawn])
  return (
    <canvas
      ref={setCanvas}
      aria-hidden="true"
      style={{
        translate: lift(appearance, room),
        visibility: room.covered ? 'hidden' : undefined,
      }}
      className="pointer-events-none absolute inset-0 size-full object-contain transition-[translate] duration-200"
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

type StyledChoice = {
  manual?: StyledSubtitle | null
  select: (track: StyledSubtitle | null) => void
}

function useStyledChoice(
  { manual, select }: StyledChoice,
  video: HTMLVideoElement | null,
  source: Source,
  profile: FinderPlayerProps['profile'],
) {
  const tracks = source.styledSubtitles
  const hint = audioHint(source)
  const [chosen, setChosen] = useState<number | null>(null)
  function choose(index: number | null) {
    select(index === null ? null : (tracks?.[index] ?? null))
  }
  useEffect(() => {
    if (manual !== undefined || !video || !tracks?.length) return
    const audio = (video as { audioTracks?: EventTarget }).audioTracks
    const pick = () => {
      const track = styledDefault(video, tracks, profile, hint)
      setChosen(track ? tracks.indexOf(track) : null)
    }
    video.addEventListener('loadedmetadata', pick)
    audio?.addEventListener('change', pick)
    audio?.addEventListener('addtrack', pick)
    video.textTracks.addEventListener('change', pick)
    if (video.readyState) pick()
    return () => {
      video.removeEventListener('loadedmetadata', pick)
      audio?.removeEventListener('change', pick)
      audio?.removeEventListener('addtrack', pick)
      video.textTracks.removeEventListener('change', pick)
    }
  }, [video, tracks, profile, hint, manual])
  const styled = tracks ?? []
  const languages = [profile.subtitleLanguage, ...profile.subtitleFallbacks]
  const match =
    manual &&
    (styled.find((track) => track === manual) ??
      styled.find(
        (track) =>
          languageBase(track.language) === languageBase(manual.language),
      ))
  return {
    styled,
    chosen:
      manual === undefined ? chosen : match ? styled.indexOf(match) : null,
    choose,
    languages,
  }
}

const audioStatus = {
  pending: 'Testando…',
  restricted: 'Bloqueada pelo provedor',
  incompatible: 'Incompatível com o navegador',
  unconfirmed: 'Áudio não confirmado',
  missing: 'Indisponível',
  playable: 'Reprodução confirmada',
}

function AudioFiles({
  files,
  language,
  player,
}: {
  files: SourceDetail[]
  language: string
  player: PlayerControls
}) {
  const [open, setOpen] = useState(false)
  const [manual, setManual] = useState<number>()
  const name = spokenLabel([language])?.toLocaleLowerCase('pt-BR')
  const row =
    'flex min-h-11 w-full items-center justify-between gap-2 rounded-sm px-2 text-left text-body-m hover:bg-lifted focus-visible:outline-2 focus-visible:outline-fg'
  return (
    <div className="ml-6 border-l border-line pl-1">
      <button
        type="button"
        className={row}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {files.length === 1
          ? '1 fonte indica '
          : files.length + ' fontes indicam '}
        {name}
        <InlineIcon
          name="chevron"
          className={'size-5 shrink-0 ' + (open ? 'rotate-180' : '')}
        />
      </button>
      {open &&
        files.map((file) => {
          const result = player.audioResults[file.next]
          return (
            <div key={file.fileId ?? file.next}>
              <button
                type="button"
                disabled={result === 'restricted' || result === 'pending'}
                onClick={() => {
                  setManual(file.next)
                  void player.chooseSource(file.next, language, 'only')
                }}
                className={row + ' flex-col items-start py-2 wrap-anywhere'}
              >
                <span>{sourceLabel(file)}</span>
                {file.release && (
                  <span className="line-clamp-2 text-caption text-fg-2">
                    {file.release}
                  </span>
                )}
                <span className="text-caption">
                  {result ? audioStatus[result] : 'Não testada'}
                </span>
              </button>
              {player.failure &&
                player.selectedLanguage === language &&
                manual === file.next &&
                player.selectedSource === manual && (
                  <button
                    type="button"
                    className={tap + ' min-h-11 px-4 underline'}
                    onClick={() => {
                      setManual(undefined)
                      void player.chooseSource(file.next, language, 'others')
                    }}
                  >
                    Tentar outras
                  </button>
                )}
            </div>
          )
        })}
    </div>
  )
}

function audioAlternatives(
  source: Source,
  player: PlayerControls,
  others: ReturnType<typeof audioSources>['others'],
) {
  const details = [...(source.sourceDetails ?? [])].sort(
    (a, b) => a.next - b.next,
  )
  const playing =
    source.fileId ?? details.find((d) => d.next === source.next)?.fileId
  return others.flatMap((other) => {
    const seen = new Set([playing ?? source.next])
    const files = details.filter((file) => {
      const id = file.fileId ?? file.next
      if (
        file.next === source.next ||
        seen.has(id) ||
        !file.audio?.some((code) => languageBase(code) === other.language)
      )
        return false
      seen.add(id)
      return true
    })
    if (!files.length) return []
    const first = files.find(
      (file) => player.audioResults[file.next] !== 'restricted',
    )
    const opening =
      player.pending &&
      player.selectedLanguage === other.language &&
      files.find((file) => file.next === player.selectedSource)
    return [
      {
        language: other.language,
        first,
        value: 'source:' + other.language,
        label: first ? other.label : '',
        details: (
          <AudioFiles files={files} language={other.language} player={player} />
        ),
        note: opening
          ? 'Abrindo ' + sourceLabel(opening)
          : first && sourceLabel(first),
      },
    ]
  })
}

const EMBEDDED = 'embedded:'

/** The file's tracks are worth listing: several, or one the browser plays
 * only once the device converts it (#2572). */
const listsEmbedded = ({ tracks }: EmbeddedAudio) =>
  tracks.length > 1 || !!tracks[0]?.converts

/** The file's own tracks read from the file, when the browser lists none
 * (#2570): Brave and Chrome play an MKV's first and hide the rest. */
function embeddedChoices(embedded: EmbeddedAudio, section?: string) {
  return embedded.tracks.map((track) => ({
    value: EMBEDDED + track.id,
    section,
    label: embeddedLabel(track),
    note: embedded.switching === track.id ? 'Trocando o áudio' : undefined,
  }))
}

/** The browser's own list of the file's tracks. */
function nativeChoices(
  options: readonly { value: string }[],
  listed: readonly { id: string; language?: string; label?: string }[],
  section?: string,
) {
  return options.map(({ value }, index) => {
    const track = listed.find((t) => t.id === value)
    return {
      value,
      section,
      label: audioTrackLabel({
        position: index + 1,
        language: track?.language,
        label: track?.label,
      }),
    }
  })
}

type AudioOptions = ReturnType<typeof useAudioTrackOptions>
type ListedAudio = readonly { id: string; language?: string; label?: string }[]

/** The file's own tracks: the browser's list, those read from the file
 * (#2570), or the source's audio as one; and the one that plays. */
function fileAudio(
  audio: AudioOptions,
  listed: ListedAudio,
  embedded: EmbeddedAudio,
  section: string | undefined,
  current: string | undefined,
) {
  const options = audio?.options ?? []
  if (options.length > 1)
    return {
      choices: nativeChoices(options, listed, section),
      value: audio?.value ?? '',
    }
  if (listsEmbedded(embedded)) return embeddedAudio(embedded, section)
  return sourceAudio(current ?? options[0]?.label, section)
}

function embeddedAudio(embedded: EmbeddedAudio, section: string | undefined) {
  return {
    choices: embeddedChoices(embedded, section),
    value: EMBEDDED + (embedded.switching ?? embedded.playing),
  }
}

/** The source's audio as one track. */
function sourceAudio(label: string | undefined, section: string | undefined) {
  return {
    choices: [
      { section, value: 'current', label: label ?? 'Áudio desta fonte' },
    ],
    value: 'current',
  }
}

/** The languages of the file's tracks, when the player knows them. */
function fileLanguages(
  audio: AudioOptions,
  listed: ListedAudio,
  embedded: EmbeddedAudio,
) {
  if ((audio?.options.length ?? 0) > 1)
    return listed.map((t) => t.language ?? '')
  if (listsEmbedded(embedded))
    return embedded.tracks.map((t) => t.language ?? '')
  return undefined
}

/** A track of the file: the browser switches its own; one read from the
 * file plays through `embedded`. */
function chooseFileTrack(
  value: string,
  audio: AudioOptions,
  video: HTMLVideoElement | null,
  embedded: EmbeddedAudio,
  heard: PlayerControls['audioChosen'],
) {
  if (value.startsWith(EMBEDDED))
    return embedded.choose(Number(value.slice(EMBEDDED.length)), heard)
  if ((audio?.options.length ?? 0) <= 1) return
  audio?.setValue(value)
  const list = (video as { audioTracks?: EventTarget } | null)?.audioTracks
  list?.dispatchEvent(new Event('change'))
}

/** Áudio (#2049): the file's tracks and the alternatives for each missing language. */
function useAudioGroup(
  video: HTMLVideoElement | null,
  source: Source,
  player: PlayerControls,
  embedded: EmbeddedAudio,
): PanelGroup {
  const audio = useAudioTrackOptions({ formatTrack: trackLabel })
  // The options carry only the track's id; its language comes from here.
  const listed = useMediaStore((s) => s.audioTrackList)
  const native = (audio?.options.length ?? 0) > 1
  const { request } = embedded
  useEffect(() => {
    if (!native) request()
  }, [native, request])
  const { current, others } = audioSources(
    source,
    fileLanguages(audio, listed, embedded),
  )
  const section =
    player.audioResults[source.next] === 'playable'
      ? sourceNumber(source.next) + ' · ' + audioStatus.playable
      : undefined
  const file = fileAudio(audio, listed, embedded, section, current)
  const alternatives = audioAlternatives(source, player, others)
  return {
    label: voiceLabel,
    error:
      player.selectedSource && player.failure
        ? 'Fonte ' + player.selectedSource + ' · ' + player.failure.message
        : embedded.failure,
    value:
      player.pending && player.selectedLanguage
        ? 'source:' + player.selectedLanguage
        : file.value,
    choices: [...file.choices, ...alternatives],
    empty: '',
    choose(value) {
      const other = alternatives.find((item) => item.value === value)
      if (other?.first)
        return void player.chooseSource(other.first.next, other.language)
      player.vlc?.dismiss()
      if (player.pending) player.stopRecovery(false)
      chooseFileTrack(value, audio, video, embedded, player.audioChosen)
    },
  }
}

/** What the list says of a track: what the server found (its label, from
 * `externalLabel`, and whether it shows aligned, #2048) or, for the file's
 * own, "embutida" and its name. */
function trackDescription(
  track: { id: string; label?: string },
  sync: PlayerControls['subtitleSync'],
) {
  if (!track.id.startsWith('finder-'))
    return ['embutida', track.label].filter(Boolean).join(' · ')
  const state = sync.state(track.id)
  return [
    track.label,
    state === 'synced' && 'sincronizada automaticamente',
    state === 'speech' && 'sincronizada pelo áudio',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** The browser's subtitles and, "com estilo", the ASS ones JASSUB draws,
 * grouped by language, hers first (#2047). */
function useSubtitleGroup(
  styled: ReturnType<typeof useStyledChoice>,
  sync: PlayerControls['subtitleSync'],
): PanelGroup {
  const captions = useCaptionsOptions({ formatTrack: trackLabel })
  // The options carry only the track's id; its language comes from here.
  const tracks = useMediaStore((s) => s.textTrackList)
  const native = captions?.options ?? []
  const off = native[0]?.value ?? 'off'
  const listed: ListedTrack[] = [
    ...native.slice(1).flatMap(({ value }) => {
      const track = tracks.find((t) => t.id === value)
      if (!track) return []
      const description = trackDescription(track, sync)
      const provider = sync.provider(track.id)
      return [{ value, language: track.language, description, provider }]
    }),
    ...styled.styled.map((track, index) => ({
      value: 'ass' + index,
      language: track.language,
      description: ['com estilo', track.label].filter(Boolean).join(' · '),
    })),
  ]
  const selected =
    styled.chosen === null ? (captions?.value ?? off) : 'ass' + styled.chosen
  const tracksByPreference = subtitleSections(listed, styled.languages).flatMap(
    (section) =>
      section.entries.map((entry) => ({
        ...entry,
        section: section.name,
        folded: styled.languages.length > 0 && section.folded,
      })),
  )
  const preferred = new Set(
    tracksByPreference
      .filter((entry) => !entry.folded && entry.value !== selected)
      .slice(0, 3),
  )
  const choices = tracksByPreference.map((entry) => ({
    ...entry,
    folded: entry.value !== selected && !preferred.has(entry),
  }))
  return {
    label: subtitlesLabel,
    value: selected,
    choices: choices.length
      ? [{ value: off, label: 'Sem legendas' }, ...choices]
      : [],
    empty: 'Nenhuma legenda disponível nesta fonte.',
    credit: subtitleCredit(listed),
    choose(value) {
      const index = value.startsWith('ass') ? Number(value.slice(3)) : null
      styled.choose(index)
      captions?.setValue(index === null ? value : off)
    },
  }
}

function qualityGroup(player: PlayerControls): PanelGroup {
  return {
    label: 'Qualidade',
    value: String(player.maxResolution),
    choices: PLAYBACK_QUALITIES,
    empty: '',
    choose: (value) => void player.play(0, false, Number(value)),
  }
}

function useSpeedGroup(): PanelGroup {
  const speed = usePlaybackRateOptions()
  return {
    label: 'Velocidade',
    value: speed?.value ?? '',
    choices: (speed?.options ?? []).map(({ value }) => ({
      value,
      label:
        Number(value) === 1
          ? 'Normal'
          : Number(value).toLocaleString('pt-BR') + '×',
    })),
    empty: 'Esta fonte toca só na velocidade normal.',
    choose: (value) => speed?.setValue(value),
  }
}

const [nextLabel, episodesLabel, voiceLabel, subtitlesLabel, optionsLabel] =
  PLAYER_BAR_ACTIONS
const PANEL_TITLES = {
  voice: voiceLabel,
  subtitles: subtitlesLabel,
  details: 'Detalhes',
  speed: optionRowLabel('speed'),
} as const

/** The current choice's label, for the row of Opções that opens the list. */
const chosen = (group: PanelGroup) =>
  group.choices.find((choice) => choice.value === group.value)?.label

/** Opções › Fonte (#2046): the sources by resolution, with what each is. */
function sourceRow(source: Source, player: PlayerControls): MenuRow {
  return {
    label: optionRowLabel('source'),
    value: playingSource(source),
    icon: <Icon name="list" size={20} />,
    page: (
      <SourceList
        source={source}
        disabled={player.pending}
        choose={(next) => void player.chooseSource(next)}
      />
    ),
  }
}

/** Opções (#2043): a row per submenu, each with its current value, then
 * the rows that act at once or leave the player, in the order and with the
 * labels Android uses too (`PLAYER_OPTION_ROWS`, #2098). */
function optionRows(
  source: MenuRow,
  speed: PanelGroup,
  quality: PanelGroup,
  picture: PanelGroup,
  appearance: MenuRow,
  report: MenuRow,
  floats: boolean,
): MenuRow[] {
  const rows: Record<
    Exclude<PlayerOptionKey, 'connect' | 'remote' | 'download'>,
    MenuRow
  > = {
    source,
    speed: {
      label: optionRowLabel('speed'),
      value: chosen(speed),
      icon: <SpeedIcon />,
      list: speed,
    },
    quality: {
      label: optionRowLabel('quality'),
      value: chosen(quality),
      icon: <Icon name="film" size={20} />,
      list: quality,
    },
    picture: {
      label: picture.label,
      value: chosen(picture),
      icon: <Icon name="picture" size={20} />,
      list: picture,
    },
    appearance,
    ...ACTION_ROWS,
    report,
  }
  // Conectar celular and Controles conectados are a TV's, and Baixar the
  // phone app's: the web has none of them.
  return PLAYER_OPTION_ROWS.flatMap(({ key }) =>
    key === 'connect' ||
    key === 'remote' ||
    key === 'download' ||
    (key === 'float' && !floats)
      ? []
      : [rows[key]],
  )
}

/** The rows of Opções that act at once, or leave the player. */
const ACTION_ROWS = {
  float: {
    label: optionRowLabel('float'),
    render: ({ className, children }) => (
      <PiPButton
        className={className}
        render={(attrs) => (
          <button {...attrs} aria-label={optionRowLabel('float')}>
            {children}
          </button>
        )}
      />
    ),
    icon: <PipEnterIcon />,
  },
  cast: {
    label: optionRowLabel('cast'),
    render: ({ className, children }) => (
      <CastButton
        // Shown only with a device to cast to, as a streaming app does.
        className={className + ' data-disabled:hidden'}
        render={(attrs) => (
          <button {...attrs} aria-label={optionRowLabel('cast')}>
            {children}
          </button>
        )}
      />
    ),
    icon: <CastEnterIcon />,
  },
  settings: {
    // Her playback preferences, out of the player (#2041).
    label: optionRowLabel('settings'),
    render: ({ className, children }) => (
      <AppLink href={AUDIO_PROFILE_PATH} className={className}>
        {children}
      </AppLink>
    ),
    icon: <InlineIcon name="sliders" />,
  },
} satisfies Record<'float' | 'cast' | 'settings', MenuRow>

/** "Relatar problema" (#2928): a report is about what is on the screen,
 * so the film stops there while she writes. */
const reportRow = (
  video: HTMLVideoElement | null,
  show: (sheet: ReactNode) => void,
): MenuRow => ({
  label: optionRowLabel('report'),
  render: ({ className, children }) => (
    <ReportProblem
      className={className}
      onPress={() => video?.pause()}
      show={show}
    >
      {children}
    </ReportProblem>
  ),
  icon: <Icon name="flag" size={20} />,
})

type PanelProps = Pick<
  Props,
  'source' | 'player' | 'details' | 'episode' | 'advance'
> & {
  picture: PanelGroup
  kind: PanelKind
  video: HTMLVideoElement | null
  embedded: EmbeddedAudio
  styled: ReturnType<typeof useStyledChoice>
  look: ReturnType<typeof useLook>
  /** Says a switch in a short notice over the picture. */
  tell: (notice: string) => void
  /** Draws the sheet of "Relatar problema" outside the panel, which a turned
   * phone draws again from nothing, her words with it. */
  report: (sheet: ReactNode) => void
  onClose: () => void
}

function Panel(props: PanelProps) {
  const { kind, video, player, styled, look, tell, onClose } = props
  const store = useMediaStore()
  const tracks = told(
    [
      useAudioGroup(video, props.source, player, props.embedded),
      useSubtitleGroup(styled, player.subtitleSync),
    ],
    tell,
  )
  const speed = useSpeedGroup()
  const drawn = Boolean(useDrawing(video))
  // The controls stay while the panel is open.
  useEffect(() => store.requestControlsLock(), [store])
  if (kind === 'episodes')
    return (
      <EpisodeMenu
        source={props.source}
        advance={props.advance}
        onClose={onClose}
      />
    )
  if (kind === 'options') {
    const rows = optionRows(
      sourceRow(props.source, player),
      speed,
      qualityGroup(player),
      props.picture,
      appearanceRow(look.appearance, look.change, look.preview),
      reportRow(video, props.report),
      !drawn,
    )
    return (
      <PlayerMenu
        title={optionsLabel}
        rows={rows}
        busy={player.pending}
        onClose={onClose}
      />
    )
  }
  return (
    <PlayerPanel
      title={PANEL_TITLES[kind]}
      groups={
        {
          voice: tracks.slice(0, 1),
          subtitles: tracks.slice(1),
          speed: [speed],
          details: [],
        }[kind]
      }
      busy={player.pending && !player.selectedSource}
      onClose={onClose}
      footer={panelFooter(props, tracks)}
    >
      {kind === 'voice' && player.vlc && (
        <VlcOptions
          options={player.vlc}
          app={player.preferredInApp}
          video={props.video}
          styled={styled.styled[styled.chosen ?? -1]}
        />
      )}
    </PlayerPanel>
  )
}

function VlcOptions({
  options,
  app,
  video,
  styled,
}: {
  styled?: StyledSubtitle
  options: NonNullable<PlayerControls['vlc']>
  /** Files in her language did not play in this browser: the app comes
   * first, and VLC after it (#2567). */
  app?: PlayerControls['preferredInApp']
  video: HTMLVideoElement | null
}) {
  const [selected, select] = useState(0)
  const [status, setStatus] = useState('')
  const request = useRef<AbortController | null>(null)
  const picker = useRef<HTMLSelectElement>(null)
  useEffect(() => {
    picker.current?.focus()
    return () => request.current?.abort()
  }, [])
  const file = options.files[selected]
  const [checking, setChecking] = useState(false)
  const [resume, setResume] = useState(options.resume)
  const read = options.resume
  useEffect(() => {
    if (!video) return
    const update = () => setResume(read())
    update()
    video.addEventListener('timeupdate', update)
    video.addEventListener('seeking', update)
    video.textTracks.addEventListener('change', update)
    return () => {
      video.removeEventListener('timeupdate', update)
      video.removeEventListener('seeking', update)
      video.textTracks.removeEventListener('change', update)
    }
  }, [video, read])
  const confirmed = styled
    ? { position: resume.position, subtitles: styled.language }
    : resume
  async function open() {
    if (!file || !video) return
    setChecking(true)
    setStatus('Conferindo acesso…')
    const controller = new AbortController()
    request.current = controller
    const { href, message } = await options.verify(
      file,
      controller.signal,
      confirmed,
    )
    if (controller.signal.aborted) return
    setChecking(false)
    if (message) return setStatus(message)
    if (!href) {
      select(0)
      return setStatus(
        'Acesso indisponível. Escolha outra fonte ou continue aqui.',
      )
    }
    video.pause()
    setStatus('Se o VLC não abriu, você pode continuar aqui.')
    location.assign(href)
  }
  return (
    <div className="grid gap-2 rounded-sm border border-line p-3 text-body-m">
      <PreferredInApp offer={app} primary />
      {file ? (
        <>
          <p>
            Áudio em {spokenLabel([options.language])} não confirmado. Talvez
            você precise escolher a faixa no VLC.
          </p>
          <NativeSelect
            ref={picker}
            aria-label="Fonte para o VLC"
            disabled={checking}
            value={selected}
            onChange={(e) => {
              select(Number(e.target.value))
              setStatus('')
            }}
          >
            {options.files.map((d, i) => (
              <NativeSelectOption key={d.fileId} value={i}>
                {sourceLabel(d)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          <VlcGuidance resume={confirmed} />
          <span role="status">{status}</span>
          <button
            type="button"
            disabled={checking}
            className={tap + (app ? ' min-h-11' : ' min-h-11 bg-lifted')}
            onClick={() => void open()}
          >
            Abrir no VLC
          </button>
        </>
      ) : (
        <p role="status">Nenhuma fonte disponível para abrir no VLC.</p>
      )}
      <button
        type="button"
        className={tap + ' min-h-11'}
        onClick={options.dismiss}
      >
        Continuar aqui
      </button>
    </div>
  )
}

function panelFooter(
  { kind, player, video, source, details, episode }: PanelProps,
  tracks: PanelGroup[],
) {
  if (kind === 'voice' && player.pending && player.selectedSource)
    return (
      <div className="sticky -bottom-4 z-10 -mx-4 -mb-4 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-raised px-4 py-3">
        <span role="status">{player.recovering}</span>
        {player.endSearch && (
          <button
            type="button"
            className={tap + ' min-h-11 px-2'}
            onClick={player.endSearch}
          >
            Encerrar busca e ver opções
          </button>
        )}
        <button
          type="button"
          className={tap + ' min-h-11 px-4 py-2'}
          onClick={() => player.stopRecovery(false)}
        >
          Cancelar
        </button>
      </div>
    )
  if (kind === 'subtitles') {
    const subtitles = tracks[1]!
    if (!subtitles.choices.length) return null
    return (
      <SubtitlesFooter player={player} video={video} chosen={subtitles.value} />
    )
  }
  if (kind === 'details')
    return (
      <DetailsBody
        details={details}
        episode={episode}
        playing={playingFacts(source, tracks, player.subtitleDelay.value)}
      />
    )
  return null
}

/** Voz and Legenda, each switch told in a notice (#2097). An audio that
 * is another source's is told when that source plays. */
function told(
  groups: PanelGroup[],
  tell: (notice: string) => void,
): PanelGroup[] {
  return groups.map((group, index) => ({
    ...group,
    choose(value) {
      group.choose(value)
      const choice = group.choices.find((c) => c.value === value)
      if (!choice || value === group.value) return
      if (index === 0) {
        // A track read from the file is told once it plays (embedded-audio.ts).
        if (!choice.note && !value.startsWith(EMBEDDED))
          tell(switchNotice({ kind: 'audio', label: choice.label }))
        return
      }
      const off = group.choices[0] === choice
      tell(switchNotice({ kind: 'subtitle', label: off ? null : choice.label }))
    },
  }))
}

/** Detalhes (#2055): what is playing first, where the panel opens (#2097),
 * then the film. */
function DetailsBody({
  details,
  episode,
  playing,
}: Pick<Props, 'details' | 'episode'> & { playing: PlayingFact[] }) {
  return (
    <div className="flex flex-col gap-6">
      <PlayingFacts facts={playing} />
      {details && (
        <FilmFacts
          title={details.title}
          episode={episodeLine({ details, episode })}
          facts={[details.year, details.duration, ...(details.genres ?? [])]}
          ageRating={details.ageRating}
          ratings={ratingsOf(details)}
          synopsis={details.synopsis}
          directors={details.directors}
          cast={details.cast}
        />
      )}
    </div>
  )
}

function ratingsOf({ score, imdbRating }: NonNullable<Props['details']>) {
  const imdb = imdbRating?.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  return [
    // As the pause screen and the page say it: "Sua nota: 5 de 5 estrelas".
    score && {
      text:
        (score.predicted ? 'Nota prevista: ' : 'Sua nota: ') +
        starsLabel(Number(score.text.replace(',', '.'))),
      predicted: score.predicted,
    },
    imdb && { text: 'IMDb ' + imdb },
  ].filter(
    (rating): rating is { text: string; predicted?: boolean } =>
      Boolean(rating) && typeof rating === 'object',
  )
}

/** The source, audio and subtitle in play, named as Opções › Fonte, Voz
 * and Legenda name them. Without the browser's audio tracks, the audio is what
 * the source says it carries. */
function playingFacts(
  source: Source,
  [audio, subtitles]: PanelGroup[],
  delay: number,
): PlayingFact[] {
  const playing = playingDetails(source)
  const subtitle = subtitles.choices.find((c) => c.value === subtitles.value)
  return [
    {
      label: 'Fonte',
      value: playing.picture,
      notes: [
        playing.provider,
        playing.release,
        source.replaced && 'no lugar de uma fonte que não abriu',
      ],
    },
    {
      label: voiceLabel,
      value: chosen(audio) ?? playing.audio ?? audioTrackLabel({ position: 1 }),
    },
    {
      label: subtitlesLabel,
      value: subtitle?.label ?? 'Sem legendas',
      notes: [
        subtitle?.note,
        delay !== 0 && subtitle && 'Atraso de ' + delayLabel(delay),
      ],
    },
  ]
}

/** Under the subtitles: the automatic sync of the chosen subtitle,
 * when the server aligned it (#2048), and the delay on top. */
function SubtitlesFooter({
  player,
  video,
  chosen,
}: {
  player: PlayerControls
  video: HTMLVideoElement | null
  chosen: string
}) {
  const { subtitleSync: sync, subtitleDelay: delay } = player
  const state = sync.state(chosen)
  return (
    <>
      {state && (
        <SyncControls
          state={state}
          onUndo={() => sync.undo(chosen)}
          onAgain={() => sync.again(chosen, video?.currentTime ?? 0)}
        />
      )}
      <DelayStepper
        value={delayLabel(delay.value)}
        onLess={() => delay.shift(-1)}
        onMore={() => delay.shift(1)}
      />
    </>
  )
}

function episodeLine({ details, episode }: Pick<Props, 'details' | 'episode'>) {
  return (
    episode && [episode.code, details?.episodeTitle].filter(Boolean).join(' · ')
  )
}

/** True once the film has sat paused about 5 s with no move, tap or key
 * (#2050): `idle` comes 5 s after the last one, and the pause itself may be
 * later. Any move ends it. */
function useRest(paused: boolean, idle: boolean) {
  const since = useRef(0)
  const [rested, setRested] = useState(false)
  useEffect(() => {
    if (paused) since.current = Date.now()
  }, [paused])
  useEffect(() => {
    if (!paused || !idle) return
    const wait = Math.max(0, CONTROLS_IDLE_MS - (Date.now() - since.current))
    const timer = setTimeout(() => setRested(true), wait)
    return () => {
      clearTimeout(timer)
      setRested(false)
    }
  }, [paused, idle])
  return paused && idle && rested
}

/** Whether the media query matches, kept up to date. */
function useMatch(query: string) {
  return useSyncExternalStore(
    (changed) => {
      const list = matchMedia(query)
      list.addEventListener('change', changed)
      return () => list.removeEventListener('change', changed)
    },
    () => matchMedia(query).matches,
    () => false,
  )
}

/** A phone held upright. */
const UPRIGHT = '(pointer: coarse) and (orientation: portrait)'

/** A paused film that sat still: what is playing, over the frame. Not on
 * a phone held upright outside fullscreen, where the page around already
 * says it: there a pause leaves only the controls (#2052). */
function Pause({
  idle,
  details,
  episode,
}: Pick<Props, 'details' | 'episode'> & { idle: boolean }) {
  const paused = useMediaStore(
    (s) => s.paused && s.started && !s.ended && !s.seeking,
  )
  const inline = useMediaStore((s) => !s.isFullscreen)
  const upright = useMatch(UPRIGHT)
  const rested = useRest(paused, idle)
  if (!rested || !details || (inline && upright)) return null
  return (
    <PauseScreen
      title={details.title}
      episode={episodeLine({ details, episode })}
      facts={[details.year, details.duration]}
      ageRating={details.ageRating}
      genres={details.genres}
      score={details.score}
      synopsis={details.synopsis}
      directors={details.directors}
      cast={details.cast}
      evidence={details.evidence}
    />
  )
}

/** Leaves fullscreen, or the page, as a streaming app's back arrow does. */
function back(frame: Element | null) {
  if (document.fullscreenElement) void document.exitFullscreen()
  else if (!collapse(frame)) history.back()
}

/** What is playing: the title and, for an episode, its code and name. */
function Playing(props: Pick<Props, 'details' | 'episode'>) {
  const line = episodeLine(props)
  return (
    <>
      {props.episode && (
        <span className="@lg:hidden">{props.episode.code}</span>
      )}
      <span className={props.episode ? 'hidden @lg:inline' : undefined}>
        {props.details?.title}
        {line && <span className="text-fg-2">{' · ' + line}</span>}
      </span>
    </>
  )
}

/** At the top, the way back and Detalhes; what is playing is in the bar. */
function TopBar({
  open,
  children,
}: {
  /** Opens Detalhes, when there is something to tell. */
  open?: BarActionsProps['open']
  children?: ReactNode
}) {
  return (
    <div
      data-dpad
      data-controls-top
      className="pointer-events-auto flex items-center gap-1 px-3 pt-3 @lg:px-5"
    >
      <button
        type="button"
        aria-label="Voltar"
        onClick={(event) => back(event.currentTarget.closest('[data-player]'))}
        className={control}
      >
        <Icon name="back" />
      </button>
      {open && (
        <button
          type="button"
          aria-haspopup="dialog"
          aria-label="Detalhes"
          onClick={(event) => open('details', event.currentTarget)}
          className={control}
        >
          <InlineIcon name="info" />
        </button>
      )}
      {children}
    </div>
  )
}

/** In the middle, play or pause between the two 10-second jumps; in a wide
 * frame under a mouse they are at the bar's left, as on a streaming
 * service. A touch screen keeps them here, held sideways too. */
function Center() {
  const seek = tap + ' size-11 bg-scrim/50 [&_svg]:size-6'
  return (
    <div
      data-dpad
      data-controls-middle
      className="pointer-events-auto m-auto flex items-center gap-6 pointer-fine:@lg:hidden"
    >
      <SeekButton seconds={-10} className={seek}>
        <SeekIcon className="-scale-x-100" />
      </SeekButton>
      <PlayButton
        className={tap + ' size-14 bg-scrim/50 [&_svg]:size-8'}
        render={(attrs, state) => (
          <button {...attrs}>
            {state.paused ? <PlayIcon /> : <PauseIcon />}
          </button>
        )}
      />
      <SeekButton seconds={10} className={seek}>
        <SeekIcon />
      </SeekButton>
    </div>
  )
}

/** Over the bar, where the pointer is: the frame there, when the Motor on
 * this computer made it (#1948), over the time. */
function SeekPreview({ src }: { src?: string }) {
  const duration = useMediaStore((s) => s.duration)
  const frames = useSeekThumbnails(src, duration)
  return (
    <TimeSlider.Preview className="pointer-events-none absolute bottom-full mb-2 flex flex-col items-center gap-1 opacity-0 transition-opacity group-data-pointing:opacity-100">
      {frames.length > 0 && (
        <Slider.Thumbnail.Root
          thumbnails={frames}
          data-seek-thumbnail
          // Inline: the bounds Video.js sizes the frame to cost the
          // player's stylesheet nothing.
          style={{ maxWidth: 192, maxHeight: 108 }}
          className="overflow-hidden rounded-sm bg-canvas data-hidden:hidden"
        >
          <Slider.Thumbnail.Image crossOrigin="anonymous" alt="" />
        </Slider.Thumbnail.Root>
      )}
      <TimeSlider.Value
        type="pointer"
        className="rounded-sm bg-scrim/50 px-2 text-caption tabular-nums"
      />
    </TimeSlider.Preview>
  )
}

function Progress({ src }: { src?: string }) {
  const time = 'min-w-12 text-caption tabular-nums'
  return (
    <div data-dpad className="flex items-center gap-3">
      <Time.Value type="current" className={time} />
      <TimeSlider.Root className="group relative flex h-6 flex-1 cursor-pointer items-center">
        <TimeSlider.Track className="relative h-1 w-full rounded-full bg-fg/30 transition-[height] group-hover:h-1.5">
          <TimeSlider.Buffer className="absolute inset-y-0 left-0 w-(--media-slider-buffer) rounded-full bg-fg/40" />
          <TimeSlider.Fill className="absolute inset-y-0 left-0 w-(--media-slider-fill) rounded-full bg-mark" />
        </TimeSlider.Track>
        <TimeSlider.Thumb className="absolute left-(--media-slider-fill) size-3.5 -translate-x-1/2 scale-0 rounded-full bg-mark transition-transform group-hover:scale-100 focus-visible:scale-100" />
        <SeekPreview src={src} />
      </TimeSlider.Root>
      <Time.Value type="remaining" className={time + ' text-right'} />
    </div>
  )
}

function Volume() {
  return (
    <div className="group/volume hidden items-center pointer-fine:@lg:flex">
      <MuteButton
        className={control}
        render={(attrs, state) => (
          <button {...attrs} data-hint={hint(attrs, 'm')}>
            {state.muted ? <VolumeOffIcon /> : <VolumeHighIcon />}
          </button>
        )}
      />
      <VolumeSlider.Root className="relative flex h-6 w-20 cursor-pointer items-center">
        <VolumeSlider.Track className="relative h-1 w-full rounded-full bg-fg/30">
          <VolumeSlider.Fill className="absolute inset-y-0 left-0 w-(--media-slider-fill) rounded-full bg-fg" />
        </VolumeSlider.Track>
        <VolumeSlider.Thumb className="absolute left-(--media-slider-fill) size-3 -translate-x-1/2 rounded-full bg-fg" />
      </VolumeSlider.Root>
    </div>
  )
}

const nextIcon = (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
    <path d="M5.5 5.5v13l10-6.5z" />
    <rect x="16.5" y="5.5" width="2.25" height="13" rx="1" />
  </svg>
)

/** A mouse's tooltip (`data-hint`, finder-player.css): the button's name
 * and its key. */
const hint = (attrs: { 'aria-label'?: string }, key: string) =>
  attrs['aria-label'] && `${attrs['aria-label']} (${key})`

/** Play or pause and the two 10-second jumps, at the bar's left. */
function Transport() {
  return (
    <>
      <PlayButton
        className={control}
        render={(attrs, state) => (
          <button {...attrs} data-hint={hint(attrs, 'espaço')}>
            {state.paused ? <PlayIcon /> : <PauseIcon />}
          </button>
        )}
      />
      <SeekButton
        seconds={-10}
        className={control}
        render={(attrs) => <button {...attrs} data-hint={hint(attrs, '←')} />}
      >
        <SeekIcon className="-scale-x-100" />
      </SeekButton>
      <SeekButton
        seconds={10}
        className={control}
        render={(attrs) => <button {...attrs} data-hint={hint(attrs, '→')} />}
      >
        <SeekIcon />
      </SeekButton>
    </>
  )
}

/** The bottom row as a streaming service's (#2043): play, the jumps and the
 * volume at the left, what is playing in the middle, and at the right the
 * panels and Tela cheia. In a narrow frame or on a touch screen the middle
 * of the picture holds play and the jumps, there is no volume, and
 * Velocidade is in Opções alone, as on Android's phone and TV (#2098). */
function Row({ title, ...actions }: BarActionsProps & { title?: ReactNode }) {
  return (
    <Controls.Group
      aria-label="Controles"
      data-dpad
      className="flex items-center gap-1"
    >
      <div className="hidden items-center gap-1 pointer-fine:@lg:flex pointer-fine:@lg:flex-1 pointer-fine:@lg:basis-0">
        <Transport />
        <Volume />
      </div>
      <p className="min-w-0 flex-1 truncate text-title-s pointer-fine:@lg:flex-initial pointer-fine:@lg:px-2 pointer-fine:@lg:text-center">
        {title}
      </p>
      <div className="flex items-center justify-end gap-1 pointer-fine:@lg:flex-1 pointer-fine:@lg:basis-0">
        <BarActions {...actions} />
      </div>
    </Controls.Group>
  )
}

type BarActionsProps = {
  open: (panel: PanelKind, trigger?: HTMLElement) => void
  next?: () => void
  episodes: boolean
}

function BarActions({ open, next, episodes }: BarActionsProps) {
  const panelButton = (panel: PanelKind, label: string, icon: ReactNode) => (
    <button
      type="button"
      aria-haspopup="dialog"
      aria-label={label}
      data-hint={label}
      onClick={(event) => open(panel, event.currentTarget)}
      className={control}
    >
      {icon}
    </button>
  )
  return (
    <>
      {next && (
        <button
          type="button"
          aria-label={nextLabel}
          data-hint={nextLabel}
          onClick={next}
          className={control}
        >
          {nextIcon}
        </button>
      )}
      {episodes && panelButton('episodes', episodesLabel, <Icon name="list" />)}
      {panelButton('voice', voiceLabel, <SpeechIcon />)}
      {panelButton('subtitles', subtitlesLabel, <CaptionsOnIcon />)}
      {/* With a mouse, as the volume: one click to Velocidade. On a touch
            screen and on a TV it is only in Opções (#2098). */}
      <span className="hidden pointer-fine:@lg:contents">
        {panelButton('speed', optionRowLabel('speed'), <SpeedIcon />)}
      </span>
      {panelButton('options', optionsLabel, <GearIcon />)}
      <Fullscreen />
    </>
  )
}

function collapse(frame: Element | null) {
  if (!frame?.hasAttribute('data-expanded')) return false
  frame.removeAttribute('data-expanded')
  frame.removeAttribute('popover')
  return true
}

// A manual popover escapes the sheet's clipping without moving the video.
function expand(frame: HTMLElement) {
  if (!frame.isConnected || document.fullscreenElement) return
  frame.dataset.expanded = 'true'
  if (frame.showPopover) {
    frame.popover = 'manual'
    try {
      frame.showPopover()
    } catch {
      frame.removeAttribute('popover')
    }
  }
}

function Fullscreen() {
  const frame = useContainer()
  const store = useMediaStore()
  const fullscreen = useMediaStore((s) => s.isFullscreen)
  async function toggle() {
    if (!frame) return
    if (fullscreen) {
      await store.exitFullscreen().catch(() => undefined)
      return
    }
    // A visible popover cannot enter native fullscreen.
    collapse(frame)
    await store.requestFullscreen().catch(() => undefined)
    if (!document.fullscreenElement && !store.isFullscreen) expand(frame)
  }
  useHotkey({ keys: 'f', onActivate: toggle })
  useDoubleTapGesture(toggle, { pointer: 'mouse' })
  return (
    <button
      type="button"
      className={control}
      aria-label={fullscreen ? 'Sair da tela cheia' : 'Tela cheia'}
      data-hint="Tela cheia (f)"
      onClick={() => void toggle()}
    >
      {fullscreen ? <FullscreenExitIcon /> : <FullscreenEnterIcon />}
    </button>
  )
}

/** The controls fade 5 s after the last mouse move, tap or key, playing or
 * paused, and come back on the next one (Video.js alone waits 2 s and never
 * fades a paused film). A tap away from a control hides them at once, as a
 * phone player does. True while they are faded. */
function useFade(frame: HTMLElement | null, panel: boolean) {
  const store = useMediaStore()
  const [idle, setIdle] = useState(false)
  // An open panel holds the controls: a sheet is out of the frame, where
  // its taps never reach these listeners. Closed, they fade 5 s later.
  useEffect(
    () => (frame && !panel ? fadeControls(frame, store, setIdle) : undefined),
    [frame, store, panel],
  )
  return idle && !panel
}

const shown = (element: HTMLElement) =>
  element.getClientRects().length > 0 && !element.matches(':disabled')

function focusables(group: Element) {
  return [
    ...group.querySelectorAll<HTMLElement>('button,[role=slider]'),
  ].filter(shown)
}

/** The arrows walk the controls as a remote's D-pad does: left and right
 * along a row, up and down between the rows (back, middle, progress, bottom).
 * Only from a focused button: on the picture, the arrows still seek. */
function dpad(event: KeyboardEvent) {
  const target = event.target as HTMLElement
  const along = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
  const across = { ArrowUp: -1, ArrowDown: 1 }[event.key]
  const group = target.closest('[data-dpad]')
  if (event.defaultPrevented || target.tagName !== 'BUTTON' || !group) return
  let next: HTMLElement | undefined
  if (along) {
    const row = focusables(group)
    next = row[row.indexOf(target) + along]
  } else if (across) {
    const root = event.currentTarget as HTMLElement
    const rows = [...root.querySelectorAll('[data-dpad]')].filter(
      (row) => focusables(row).length,
    )
    const row = rows[rows.indexOf(group) + across]
    next = row && focusables(row)[0]
  }
  if (!next) return
  // Before the player's hotkeys, which skip a handled key.
  event.preventDefault()
  next.focus()
}

/** On a phone, turning it sideways while the film plays puts it in
 * fullscreen, and turning it upright again leaves it, as a streaming app
 * does (#2052). */
function useTurnToFullscreen(frame: HTMLElement | null) {
  const store = useMediaStore()
  const playing = useMediaStore((s) => s.started && !s.paused)
  const latest = useRef(playing)
  const landscape = useRef(false)
  useEffect(() => {
    latest.current = playing
  }, [playing])
  useEffect(() => {
    const sideways = matchMedia(
      '(pointer: coarse) and (orientation: landscape)',
    )
    if (!frame) return
    const turn = new AbortController()
    const fallback = () => {
      if (
        !turn.signal.aborted &&
        sideways.matches &&
        !document.fullscreenElement &&
        !store.isFullscreen
      )
        expand(frame)
    }
    const turned = () => {
      if (sideways.matches && latest.current && !document.fullscreenElement)
        void store.requestFullscreen().then(fallback, fallback)
      else if (matchMedia(UPRIGHT).matches) {
        collapse(frame)
        if (document.fullscreenElement)
          void document.exitFullscreen().catch(() => undefined)
      }
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && collapse(frame)) event.preventDefault()
    }
    document.addEventListener('keydown', escape)
    sideways.addEventListener('change', turned)
    // Fullscreen may resize the viewport before the media query changes.
    landscape.current = window.innerWidth > window.innerHeight
    const resized = () => {
      const wasLandscape = landscape.current
      landscape.current = window.innerWidth > window.innerHeight
      if (
        !wasLandscape ||
        landscape.current ||
        !matchMedia('(pointer: coarse)').matches
      )
        return
      if (document.fullscreenElement === frame)
        void document.exitFullscreen().catch(() => undefined)
    }
    window.addEventListener('resize', resized)
    return () => {
      turn.abort()
      collapse(frame)
      document.removeEventListener('keydown', escape)
      window.removeEventListener('resize', resized)
      sideways.removeEventListener('change', turned)
    }
  }, [store, frame])
}

/** The controls over the picture: back and title on top, play in the middle,
 * the progress and a row of named buttons at the bottom. */
function Chrome({
  frame,
  details,
  episode,
  panel,
  src,
  delay,
  ...row
}: Pick<Props, 'details' | 'episode'> &
  Omit<Parameters<typeof Row>[0], 'title'> & {
    frame: HTMLElement | null
    /** A side panel is open: it takes the place of the pause screen. */
    panel: boolean
    /** What the player reads, for the seek-bar thumbnails. */
    src?: string
    delay: PlayerControls['subtitleDelay']
  }) {
  const idle = useFade(frame, panel)
  useTurnToFullscreen(frame)
  const fade =
    'transition-opacity duration-300 not-data-visible:opacity-0 data-idle:opacity-0'
  const keys = useCallback((element: HTMLElement | null) => {
    element?.addEventListener('keydown', dpad)
    return () => element?.removeEventListener('keydown', dpad)
  }, [])
  return (
    <Controls.Root>
      {!panel && <Pause idle={idle} details={details} episode={episode} />}
      <Controls.Backdrop
        data-idle={idle || undefined}
        data-controls-bands
        className={'pointer-events-none absolute inset-0 ' + fade}
      />
      <Controls.Content
        ref={keys}
        data-controls-content
        data-idle={idle || undefined}
        className={
          'pointer-events-none absolute inset-0 z-10 flex flex-col ' + fade
        }
      >
        <TopBar open={details && row.open}>
          <SubtitleNudge delay={delay} />
        </TopBar>
        {!panel && <Center />}
        <div
          data-controls-bottom
          className="pointer-events-auto mt-auto flex flex-col gap-1 px-3 pb-3 @lg:px-5"
        >
          <Progress src={src} />
          <Row
            {...row}
            title={details && <Playing details={details} episode={episode} />}
          />
        </div>
      </Controls.Content>
    </Controls.Root>
  )
}

/** While a subtitle shows, a quick nudge of its delay at the right of the
 * top bar, clear of the bottom row in a small frame (#2642): − and + move it 0,5 s, as G and H do, saved for the file as the
 * panel's Atraso da legenda. The value reads between them. */
function SubtitleNudge({ delay }: { delay: PlayerControls['subtitleDelay'] }) {
  const showing = useMediaStore((s) => s.subtitlesShowing)
  if (!showing) return null
  return <Nudge delay={delay} />
}

function Nudge({ delay }: { delay: PlayerControls['subtitleDelay'] }) {
  const earlier = () => delay.shift(-1, NUDGE_STEP)
  const later = () => delay.shift(1, NUDGE_STEP)
  useHotkey({ keys: 'g', onActivate: earlier })
  useHotkey({ keys: 'h', onActivate: later })
  const step = tap + ' size-11 text-title-s'
  return (
    <div
      role="group"
      aria-label="Atraso da legenda"
      className="ms-auto flex items-center gap-1 rounded-full bg-canvas/60 ps-3"
    >
      <span className="text-caption text-fg-2">Legenda</span>
      <button
        type="button"
        aria-label="0,5 s antes"
        data-hint="0,5 s antes (g)"
        className={step}
        onClick={earlier}
      >
        −
      </button>
      <output
        aria-live="polite"
        className="min-w-14 text-center text-body-m tabular-nums"
      >
        {delayLabel(delay.value)}
      </output>
      <button
        type="button"
        aria-label="0,5 s depois"
        data-hint="0,5 s depois (h)"
        className={step}
        onClick={later}
      >
        +
      </button>
    </div>
  )
}

/** The keys a streaming service answers to, on the focused player. */
function Shortcuts({ floats }: { floats: boolean }) {
  return (
    <>
      <Hotkey keys="Space" action="togglePaused" />
      <Hotkey keys="k" action="togglePaused" />
      <Hotkey keys="m" action="toggleMuted" />
      <Hotkey keys="c" action="toggleSubtitles" />
      {floats && <Hotkey keys="i" action="togglePictureInPicture" />}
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
  episode,
  picture,
  styledLanguage,
  attach,
}: Pick<Props, 'source' | 'player' | 'episode'> & {
  picture: string
  styledLanguage?: string
  attach: (video: HTMLVideoElement | null) => (() => void) | undefined
}) {
  const label = episode
    ? 'Reprodução de ' + episode.code
    : 'Reprodução do filme'
  const hls = HLS.test(source.url)
  const committed = useCommittedSource(
    source.url,
    attach,
    source.fileId,
    player.cacheScope,
    Boolean(source.local && !source.file),
    // A container or an audio the browser may not open (#2764), or a link
    // whose first track may not be hers (#2879).
    source.container === 'direct' || source.converted
      ? player.fileStart
      : undefined,
    source.converted,
    player.note,
  )
  const preview =
    player.replacement?.source === source ? player.replacement : undefined
  const media = {
    className: 'absolute inset-0 size-full bg-subtitle-edge ' + picture,
    'aria-label': preview ? undefined : label,
    // The cues are drawn by `SubtitleCues`, in the Aparência da legenda.
    'data-own-cues': '',
    'data-styled-language': styledLanguage,
    playsInline: true,
    // The engine on this computer answers only this site's origin (#1938).
    crossOrigin: source.local ? ('anonymous' as const) : undefined,
    // hls.js loads the playlist itself, after the element is in the page.
    src: hls ? source.url : undefined,
    ref: hls ? attach : committed,
    fallback: null,
  }
  const props = preview
    ? {
        ...media,
        preload: 'auto' as const,
        onCanPlay: (event: { currentTarget: HTMLVideoElement }) =>
          preview.check(event.currentTarget),
        onError: () => preview.check(),
      }
    : {
        ...media,
        onLoadedMetadata: (event: { currentTarget: HTMLVideoElement }) =>
          player.loaded(event.currentTarget),
        onTimeUpdate: (event: { currentTarget: HTMLVideoElement }) =>
          player.track(event.currentTarget),
        onPlay: player.started,
        onPlaying: player.recovered,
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
  return hls ? (
    <Suspense fallback={null}>
      <HlsJsVideo {...props} />
    </Suspense>
  ) : (
    <Video {...props} />
  )
}

/** The element's ref, which gives it `url` only once React put it in the
 * page. React sets a prop as it builds the element, before it commits it,
 * and may throw that render away and build the element again: a `src` set
 * then has the discarded element fetch the file too. With a source that
 * fails, that element's error is the one nobody hears, and the committed
 * element's own fetch may open what the first could not (#1932). */
function useCommittedSource(
  url: string,
  attach: (video: HTMLVideoElement | null) => (() => void) | undefined,
  fileId: string | undefined,
  scope: string,
  torrent: boolean,
  fileStart: FileStart | undefined,
  converted: Source['converted'],
  note: PlayerControls['note'],
) {
  return useCallback(
    (video: HTMLVideoElement | null) => {
      const attached = attach(video)
      if (!video) return attached
      const unreadable = Boolean(converted)
      const file = { url, fileId, scope, torrent, unreadable, note }
      if (!fileStart) {
        if (video.getAttribute('src') === url) return attached
        const stop = afterWorker(file, () => video.setAttribute('src', url))
        return () => {
          stop()
          attached?.()
        }
      }
      const stop = keepsStart(video, url)
        ? undefined
        : afterWorker(file, () => startFile(video, url, fileStart, converted))
      return () => {
        stop?.()
        attached?.()
        leaveStart(video)
      }
    },
    [attach, url, fileId, scope, torrent, fileStart, converted, note],
  )
}

type WorkerFile = {
  url: string
  fileId?: string
  scope: string
  torrent: boolean
  /** A Real-Debrid link: it never lets a page read it (#2879). */
  unreadable: boolean
  note: PlayerControls['note']
}

/** Whether the page may read the link, as the service worker's cache needs. */
async function pageReads(
  { href }: URL,
  { note }: WorkerFile,
  signal: AbortSignal,
) {
  const { readable, status = 0 } = await readLink(href, signal)
  const ok = status >= 200 && status < 300
  if (signal.aborted) return ok
  const reason = readable ? 'readable' : 'unreadable'
  note({ step: 'link', reason, status })
  if (!ok) note({ step: 'cache', reason: 'left_out' })
  return ok
}

/** Starts once the service worker knows the file, or at once when it has
 * nothing to do with it; gives what cancels a start still waiting. The
 * browser reads a link the page may not read by itself from its first byte:
 * it refuses the next range of one whose start the worker fetched. */
function afterWorker(file: WorkerFile, start: () => void) {
  const { url, fileId, scope, torrent, unreadable, note } = file
  const worker = navigator.serviceWorker?.controller
  const resolved = new URL(url, location.href)
  const outside = !torrent && resolved.origin !== location.origin
  if (
    !worker ||
    !fileId ||
    (outside && (unreadable || resolved.protocol !== 'https:'))
  ) {
    note({ step: 'cache', reason: 'left_out' })
    start()
    return () => undefined
  }
  const left = new AbortController()
  const { signal } = left
  const register = () => {
    // Do not let the first range outrun registration. An older worker
    // may not understand the message, so never block playback on it.
    const channel = new MessageChannel()
    const ready = (event?: Event) => {
      if (signal.aborted) return
      left.abort()
      note({ step: 'cache', reason: event ? 'given' : 'silent' })
      start()
    }
    const deadline = window.setTimeout(() => ready(), 250)
    signal.addEventListener('abort', () => {
      channel.port1.close()
      window.clearTimeout(deadline)
    })
    channel.port1.onmessage = ready
    try {
      worker.postMessage(
        { type: 'finder-video', url: resolved.href, scope, fileId, torrent },
        [channel.port2],
      )
    } catch {
      ready()
    }
  }
  if (outside)
    void pageReads(resolved, file, signal).then((ok) => {
      if (signal.aborted) return
      if (ok) register()
      else start()
    })
  else register()
  return () => left.abort()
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

/** The loading step until the first frame; after it, a stall is the
 * buffering spinner's. */
function useLoading(video: HTMLVideoElement | null) {
  const [step, setStep] = useState<string | null>('Conectando')
  useEffect(() => (video ? watchLoading(video, setStep) : undefined), [video])
  const drawing = useDrawing(video)
  // The element is ready with the sound: the film waits for its first frame.
  const starting = drawing?.state === 'starting' ? 'Carregando' : null
  return { step: step ?? starting, drawing }
}

/** The media events behind useLoading; returns their cleanup. */
function watchLoading(
  video: HTMLVideoElement,
  setStep: (step: string | null) => void,
) {
  const events = [
    'loadedmetadata',
    'progress',
    'loadeddata',
    'canplay',
    'seeked',
    'suspend',
    'error',
  ]
  const stop = () => {
    for (const name of events) video.removeEventListener(name, read)
  }
  // The browser stopped fetching, or landed a seek: it has what it wants.
  function read(event?: Event) {
    const settled = event?.type === 'suspend' || event?.type === 'seeked'
    const next = loadingStep(video, settled)
    setStep(next)
    if (!next) stop()
  }
  for (const name of events) video.addEventListener(name, read)
  read()
  return stop
}

// The player fits the screen with the app's bar (the tabs at a phone's foot,
// the header from 900px), held sideways too, and scrolls clear of it. Its
// own classes: a generic one here (mx-auto) would be generated again after
// the app's stylesheet and beat its responsive variants (finder-player.css).
const fit =
  '[--player-room:calc(var(--spacing-tab-room)+var(--tabs-room,0px))] min-[900px]:[--player-room:calc(4rem+var(--tabs-room,0px))] ms-auto me-auto max-w-[calc((100dvh-var(--player-room)-1rem)*16/9)] [&:fullscreen]:max-w-none scroll-mb-(--player-room) min-[900px]:scroll-mt-(--player-room) min-[900px]:scroll-mb-0'

const frameClass =
  fit +
  ' @container group/player relative aspect-video w-full overflow-hidden rounded-md bg-canvas font-ui text-fg scheme-dark'

const pictureModes = [
  { value: 'object-contain', label: 'Ajustar' },
  { value: 'object-cover', label: 'Preencher' },
  { value: 'object-fill', label: 'Esticar' },
] as const

function usePicture(film: string): PanelGroup {
  const key = 'finder.picture.' + film
  const [value, setValue] = useState<string>(() => {
    try {
      const saved = openStorage()?.getItem(key)
      return (
        pictureModes.find((mode) => mode.value === saved)?.value ??
        'object-contain'
      )
    } catch {
      return 'object-contain'
    }
  })
  return {
    label: optionRowLabel('picture'),
    value,
    choices: pictureModes,
    empty: '',
    choose(next) {
      setValue(next)
      try {
        openStorage()?.setItem(key, next)
      } catch {
        // Storage may be unavailable in a private browser session.
      }
    },
  }
}

/** Brings the whole player into view as it starts (it may sit below the
 * ficha's header), and leaves it alone when it already is. */
function reveal(frame: HTMLElement | null) {
  // A statement: a browser's scrollIntoView may return a promise, which
  // React would take for a cleanup.
  frame?.scrollIntoView({ block: 'nearest' })
}

const bufferingClass =
  'pointer-events-none absolute inset-0 z-10 place-items-center'

/** The loading screen until the first frame, then the buffering spinner. */
function Loading({
  local,
  step,
  details,
  episode,
  player,
  drawing,
}: {
  player: PlayerControls
  episode?: Props['episode']
  local?: boolean
  drawing?: Drawing
  step: string | null
  details: Props['details']
}) {
  const status = (!player.selectedSource && player.recovering) || step
  if (status)
    return (
      <LoadingScreen
        local={local}
        title={episode?.code ?? details?.title}
        backdrop={details?.backdrop ?? details?.poster}
        step={status}
      >
        {player.recovering && <RecoveryActions player={player} />}
      </LoadingScreen>
    )
  const spinner = <SpinnerIcon className="size-12 animate-spin text-brand" />
  // The element has the sound, and does not know the film stands.
  if (drawing?.state === 'waiting')
    return <div className={bufferingClass + ' grid'}>{spinner}</div>
  return (
    <BufferingIndicator
      className={bufferingClass + ' hidden data-visible:grid'}
    >
      {spinner}
    </BufferingIndicator>
  )
}

function useEpisodeActions(source: Source, advance: Props['advance']) {
  const next = source.nextEpisode
  const episodes = Boolean(
    advance && (source.allEpisodes ?? source.seasonEpisodes)?.length,
  )
  const [gapRequest, setGapRequest] = useState(0)
  if (!next || !advance) return { episodes, gapRequest }
  const requestNext = () => {
    if (next.missing) setGapRequest((request) => request + 1)
    else advance(next.episode)
  }
  return { episodes, gapRequest, requestNext }
}

/** The panel that is open. Closing it gives the focus back to what opened it. */
function usePanel() {
  const [panel, setPanel] = useState<PanelKind>()
  const opener = useRef<HTMLElement | null>(null)
  return {
    panel,
    open: (kind: PanelKind, trigger?: HTMLElement | null) => {
      opener.current = trigger ?? (document.activeElement as HTMLElement | null)
      // Its own button closes it too, as a tap outside does.
      setPanel((current) => (current === kind ? undefined : kind))
    },
    close: () => {
      setPanel(undefined)
      opener.current?.focus()
    },
  }
}

function PlaybackControls({
  frame,
  ...props
}: Props &
  Pick<
    PanelProps,
    'picture' | 'video' | 'styled' | 'look' | 'tell' | 'embedded'
  > & {
    frame: HTMLElement | null
  }) {
  const { source, video, details, episode, overlay, advance, ended } = props
  const { episodes, gapRequest, requestNext } = useEpisodeActions(
    source,
    advance,
  )
  const { panel, open, close } = usePanel()
  const [report, setReport] = useState<ReactNode>()
  return (
    <>
      <Chrome
        frame={frame}
        panel={Boolean(panel)}
        delay={props.player.subtitleDelay}
        // A remuxed file's frames come from the file, not the playlist.
        src={source.file ?? source.url}
        details={details}
        episode={episode}
        next={requestNext}
        episodes={episodes}
        open={open}
      />
      <OverPicture
        video={video}
        markers={props.markers ?? source.markers}
        autoSkip={props.profile.autoSkip}
        ended={ended || gapRequest > 0}
      >
        {panel !== 'episodes' && overlay && (
          <Fragment key={gapRequest}>{overlay}</Fragment>
        )}
      </OverPicture>
      {panel && (
        <Panel kind={panel} {...props} onClose={close} report={setReport} />
      )}
      {report}
    </>
  )
}

function RecoveryActions({ player }: { player: PlayerControls }) {
  return (
    <div className="flex shrink-0 flex-wrap items-center justify-center gap-2">
      <button
        className={tap + ' px-4 py-2'}
        type="button"
        onClick={() => player.stopRecovery(false)}
      >
        Cancelar
      </button>
      {player.watchAnotherLanguage && (
        <button
          type="button"
          className={tap + ' px-4 py-2'}
          onClick={player.watchAnotherLanguage}
        >
          {OTHER_LANGUAGE}
        </button>
      )}
      {!player.selectedSource && (player.source?.sources.length ?? 0) > 1 && (
        <button
          type="button"
          className={tap + ' px-4 py-2'}
          onClick={() => player.stopRecovery(true)}
        >
          Escolher fonte
        </button>
      )}
    </div>
  )
}

// During preload only the media resource is connected. Promotion changes
// the ref, letting useVideo catch up with metadata on that same element.
function preload() {
  return undefined
}
function Skin(props: Props & StyledChoice) {
  const picture = usePicture(props.film)
  const { source, player, details } = props
  const preview = player.replacement?.source === source
  const { video, ref } = useVideo(player, source)
  const [frame, setFrame] = useState<HTMLElement | null>(null)
  const styled = useStyledChoice(props, video, source, props.profile)
  const language = styled.styled[styled.chosen ?? -1]?.language
  const look = useLook(props)
  const { step, drawing } = useLoading(video)
  const notice = useSwitchNotice(source, Boolean(step || player.recovering))
  const embedded = useEmbeddedAudio(preview ? null : video, source, notice.tell)
  const wanted = useLanguageNotice(frame, {
    player,
    embedded,
    waits: Boolean(preview || step || player.recovering || notice.text),
  })
  useEffect(() => {
    if (!preview) reveal(frame)
  }, [frame, preview])
  return (
    <I18nProvider locale="pt-BR" translations={ptBR}>
      <Player>
        <Container
          ref={setFrame}
          hidden={preview}
          data-player={preview ? undefined : true}
          data-theme="dark"
          className={frameClass}
        >
          <Media
            {...props}
            picture={picture.value}
            styledLanguage={language}
            attach={preview ? preload : ref}
          />
          {drawing && <DrawnCanvas drawing={drawing} picture={picture.value} />}
          {!preview && (
            <>
              <Subtitles
                video={video}
                frame={frame}
                subtitle={styled.styled[styled.chosen ?? -1]}
                delay={player.subtitleDelay.value}
                look={look}
              />
              <GoogleCast />
              <Loading
                player={player}
                drawing={drawing}
                episode={props.episode}
                local={Boolean(source.local)}
                // A source swapped on its own, or a start over that saves
                // nothing, is said before the step (#2092).
                step={step && (source.note ? source.note + ' · ' + step : step)}
                details={details}
              />
              <PlaybackControls
                picture={picture}
                {...props}
                frame={frame}
                video={video}
                styled={styled}
                look={look}
                tell={notice.tell}
                embedded={embedded}
              />
              <SwitchNotice text={notice.text} />
              {wanted.over}
              <Shortcuts floats={!drawing} />
              <StatusAnnouncer />
            </>
          )}
        </Container>
        {wanted.under}
      </Player>
    </I18nProvider>
  )
}

/** Below it, the picture has no room for a notice clear of the controls: the
 * container's `@lg`. */
const ROOMY_PX = 512

/** The player is small and not in fullscreen, so what it says at length goes
 * under the picture (#3004). */
function useSmallPicture(frame: HTMLElement | null) {
  const [small, setSmall] = useState(false)
  useEffect(() => {
    if (!frame) return
    const measure = () =>
      setSmall(frame.clientWidth < ROOMY_PX && !document.fullscreenElement)
    const resized = new ResizeObserver(measure)
    resized.observe(frame)
    document.addEventListener('fullscreenchange', measure)
    return () => {
      resized.disconnect()
      document.removeEventListener('fullscreenchange', measure)
    }
  }, [frame])
  return small
}

/** The notice of the language she wanted, over the picture or under it; it
 * waits while something else is said there. */
function useLanguageNotice(
  frame: HTMLElement | null,
  {
    waits,
    ...props
  }: { player: PlayerControls; embedded: EmbeddedAudio; waits: boolean },
) {
  const under = useSmallPicture(frame)
  if (waits) return {}
  const notice = <LanguageNotice {...props} under={under} />
  return under ? { under: notice } : { over: notice }
}

const NOTICE_MS = 4000

/** The short notice after a switch (#2097): which source took over, made by
 * her or by the player when the last one did not open, or the audio or the
 * subtitle she chose. It waits for the picture, then stays a few seconds. */
function useSwitchNotice(source: Source, loading: boolean) {
  const sourceNotice = () =>
    source.missed ??
    switchNotice({
      kind: 'source',
      label: playingSourceLabel(source),
      // The play passed over sources that did not open (#2052, #2092).
      automatic: Boolean(source.replaced || source.skipped),
    })
  // A list fetched again moves the file's number, not the file.
  const key = (source.fileId ?? source.next) + ' ' + source.url
  const [seen, setSeen] = useState(key)
  // Each source mounts the player anew:
  // the source says whether it came by a switch.
  const [text, setText] = useState(() =>
    source.replaced || source.skipped || source.chosen || source.missed
      ? sourceNotice()
      : null,
  )
  if (seen !== key) {
    setSeen(key)
    setText(sourceNotice())
  }
  useEffect(() => {
    if (!text || loading) return
    const timer = setTimeout(() => setText(null), NOTICE_MS)
    return () => clearTimeout(timer)
  }, [text, loading])
  return { text: loading ? null : text, tell: setText }
}

/** Over the picture, bottom left, or under it on a small player (#3004): the
 * language she wanted, while another plays. A new file in it comes first
 * (#2704), then where it plays besides this browser (#2765). */
function LanguageNotice({
  player,
  embedded,
  under,
}: {
  player: PlayerControls
  embedded: EmbeddedAudio
  /** Under the picture, not over it. */
  under: boolean
}) {
  const { languageOffer: offer, languageElsewhere: elsewhere, inFile } = player
  if (inFile) {
    const { language, track, close } = inFile
    const id = embedded.switching ?? embedded.playing
    const heard = embedded.tracks.find((item) => item.id === id)?.language
    if (heard && languageBase(heard) === language) return null
    if (track !== undefined)
      return (
        <LanguageOffer
          labels={languageBackLabels(language)}
          accept={() => embedded.choose(track, player.audioChosen)}
          decline={close}
          under={under}
        />
      )
  }
  const extension = elsewhere?.extension && EXTENSION
  const plays = player.preferredInApp ?? (extension || elsewhere?.motor)
  if (elsewhere && plays && (!offer || offer.status === 'ask'))
    return (
      <LanguageElsewhere
        elsewhere={elsewhere}
        app={player.preferredInApp}
        under={under}
      />
    )
  return offer ? (
    <LanguageOffer
      labels={languageOfferLabels(offer.language)[offer.status]}
      accept={offer.accept}
      decline={offer.decline}
      searching={offer.status === 'searching'}
      under={under}
    />
  ) : null
}

function LanguageOffer({
  labels: { note, action },
  accept,
  decline,
  searching = false,
  under,
}: {
  labels: { note?: string; action?: string }
  accept: () => void
  decline: () => void
  searching?: boolean
  under: boolean
}) {
  return (
    <LanguageBox
      under={under}
      note={note}
      action={
        action && (
          <button type="button" className={languageAction} onClick={accept}>
            {action}
          </button>
        )
      }
      dismiss={searching ? 'Cancelar' : 'Agora não'}
      onDismiss={decline}
    />
  )
}

function LanguageElsewhere({
  elsewhere,
  app,
  under,
}: {
  elsewhere: NonNullable<PlayerControls['languageElsewhere']>
  app: PlayerControls['preferredInApp']
  under: boolean
}) {
  const { language, converter, motor, close } = elsewhere
  // The app has no way to install it, and the Motor asks for more.
  const extension = app || !EXTENSION ? undefined : elsewhere.extension
  const [installing, setInstalling] = useState(false)
  useEffect(() => {
    if (!installing || !extension) return
    // The extension only speaks to a page opened after it.
    return awaitExtension(extension, () => location.reload())
  }, [installing, extension])
  const { note, action } = languageElsewhereLabels(
    language,
    app ? 'app' : extension ? 'extension' : 'motor',
    converter,
  )
  const href = extension ? extensionPage(EXTENSION) : motor
  return (
    <LanguageBox
      under={under}
      note={note}
      action={
        app ? (
          <FinderLink {...app} label={action} className={languageAction} />
        ) : (
          href && (
            <AppLink
              href={href}
              rel="noreferrer"
              className={languageAction}
              {...(extension && {
                target: '_blank',
                onClick: () => setInstalling(true),
              })}
            >
              {action}
            </AppLink>
          )
        )
      }
      dismiss="Agora não"
      onDismiss={() => {
        if (extension) declineExtension(browserStorage())
        close()
      }}
    />
  )
}

/** The extension's ID in the store; empty until it is published (#3116). */
const EXTENSION = import.meta.env.FINDER_EXTENSION

const languageAction = tap + ' min-h-11 shrink-0 px-4 text-control-m'

function LanguageBox({
  note,
  action,
  dismiss,
  onDismiss,
  under,
}: {
  note?: string
  action?: ReactNode
  dismiss: string
  onDismiss: () => void
  under: boolean
}) {
  return (
    <div
      data-theme="dark"
      className={
        'flex flex-wrap items-center gap-x-2 rounded-md px-3 py-2 font-ui text-fg ' +
        (under
          ? 'mt-2 w-full bg-sunken'
          : // A small fullscreen has room under the top bar.
            'absolute inset-x-2 top-16 z-30 bg-canvas/90 @lg:inset-x-auto @lg:top-auto @lg:bottom-28 @lg:left-4 @lg:max-w-[calc(100%-2rem)]')
      }
    >
      {note && (
        <p role="status" className="text-body-m">
          {note}
        </p>
      )}
      <div className={'flex flex-wrap items-center' + (under ? ' -ms-4' : '')}>
        {action}
        <button type="button" className={languageAction} onClick={onDismiss}>
          {dismiss}
        </button>
      </div>
    </div>
  )
}

/** The notice over the picture, at the top. */
function SwitchNotice({ text }: { text: string | null }) {
  if (!text) return null
  return (
    <p
      role="status"
      className="pointer-events-none absolute top-1 right-2 left-28 z-30 line-clamp-2 rounded-sm bg-canvas/85 px-2 text-center text-caption text-fg @max-lg:group-has-[[data-skip]]/player:right-36 @lg:top-4 @lg:right-auto @lg:left-1/2 @lg:max-w-[calc(100%-14rem)] @lg:-translate-x-1/2 @lg:px-3 @lg:py-2 @lg:text-body-m"
    >
      {text}
    </p>
  )
}

/** The Aparência da legenda of this player: the profile's, then what
 * Opções chooses, each choice saved in order. */
function useLook({ profile, onAppearance }: Props) {
  const [appearance, setAppearance] = useState(() => appearanceOf(profile))
  const [previewing, preview] = useState(false)
  const change = useCallback(
    (next: SubtitleAppearance) => {
      setAppearance(next)
      onAppearance?.(next)
    },
    [onAppearance],
  )
  return { appearance, change, previewing, preview }
}

/** The room the controls take while they are on screen (shown, not faded),
 * measured on the bars, so a cue never sits under them. */
function useControlsRoom(frame: HTMLElement | null): CueRoom {
  const [room, setRoom] = useState<CueRoom>({ bottom: 0, top: 0 })
  useEffect(() => (frame ? watchControls(frame, setRoom) : undefined), [frame])
  return room
}

/** The lines on screen now, or one line's height when none shows. */
const cueHeight = (frame: HTMLElement) =>
  frame.querySelector('[data-cue-area]')?.getBoundingClientRect().height || 40

/** The listeners behind useControlsRoom; returns their cleanup. */
function watchControls(frame: HTMLElement, setRoom: (room: CueRoom) => void) {
  const shown = (part: string) => {
    const bar = frame.querySelector(`[data-controls-${part}]`)
    const content = bar?.closest('[data-visible]')
    return content && !content.hasAttribute('data-idle')
      ? bar?.getBoundingClientRect()
      : undefined
  }
  // A side panel covers the picture's right: the lines center on the rest.
  const panel = () =>
    frame.querySelector(':scope > dialog[open]')?.getBoundingClientRect()
      .width ?? 0
  const measure = () => {
    const bottom = shown('bottom')
    const middle = shown('middle')
    setRoom({
      bottom: bottom?.height ?? 0,
      top: shown('top')?.height ?? 0,
      right: panel(),
      // On a touch screen, play and the jumps sit mid-picture: the line
      // waits for them to fade unless it fits between them and the bar.
      covered:
        Boolean(middle?.height && bottom) &&
        bottom!.top - middle!.bottom < cueHeight(frame) + 16,
    })
  }
  const resized = new ResizeObserver(measure)
  resized.observe(frame)
  const toggled = new MutationObserver(measure)
  toggled.observe(frame, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['data-visible', 'data-idle'],
  })
  measure()
  return () => {
    resized.disconnect()
    toggled.disconnect()
  }
}

/** The subtitle over the picture: an ASS file through JASSUB, or the cues
 * of the track that shows, both in the Aparência da legenda. */
function Subtitles({
  video,
  frame,
  subtitle,
  delay,
  look,
}: {
  video: HTMLVideoElement | null
  frame: HTMLElement | null
  subtitle?: StyledSubtitle
  delay: number
  look: ReturnType<typeof useLook>
}) {
  const room = useControlsRoom(frame)
  const { appearance, previewing } = look
  const drawn = Boolean(useDrawing(video))
  if (video && subtitle)
    return (
      <StyledSubtitles
        key={subtitle.url + drawn}
        drawn={drawn}
        video={video}
        subtitle={subtitle}
        delay={delay}
        appearance={appearance}
        room={room}
      />
    )
  return (
    <SubtitleCues
      video={video}
      appearance={appearance}
      room={room}
      sample={previewing}
    />
  )
}

/** Before a source, the server is still looking for one: the frame already
 * shows the film and that step, while this chunk and the source arrive. */
export default function FinderPlayer(props: FinderPlayerProps) {
  const { source, details } = props
  const [manual, select] = useState<StyledSubtitle | null>()
  if (source) {
    const replacement = props.player.replacement
    return (replacement ? [source, replacement.source] : [source]).map(
      (item) => (
        <Skin
          manual={manual}
          select={select}
          key={item.fileId ?? item.next}
          {...props}
          source={item}
        />
      ),
    )
  }
  return (
    <div ref={reveal} data-theme="dark" className={frameClass}>
      <Loading
        player={props.player}
        episode={props.episode}
        details={details}
        step="Procurando fonte"
      />
    </div>
  )
}
