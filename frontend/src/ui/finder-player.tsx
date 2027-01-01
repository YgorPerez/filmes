import { isAside } from '@filmes/finder/audio-role'
import { titleLine } from '@filmes/finder/title-card'
import { titleWord } from '@filmes/engine/title-word'
import { NativeSelect, NativeSelectOption } from './shadcn/native-select'
import { VlcGuidance } from './vlc-guidance'
import { FinderLink } from './continue-in-app'
import { ratingAtStart } from './opening-rating'
import { fadeControls } from './player-fade'
import { episodeLine, watchLoading, type Wait } from './player-loading'
import { askingOver } from './asking-over'
import { reveal, tap } from './player-frame'
import { PlayerLoading, Searching } from './player-loading-screen'
import { toggleWhole, UPRIGHT, useNativeWhole } from './player-whole'
import { TopBar } from './player-top-bar'
import { WholeButton } from './player-whole-button'
import { ChoicesMenu, PanelButton, QualityButton } from './player-panels'
import { DetailsBody } from './player-details'
import { PanelBack, useSmallPlayer } from './player-panel-shape'
import {
  chosen,
  control,
  nextLabel,
  optionsLabel,
  originalOf,
  panelTitle,
  pickNow,
  qualityGroup,
  qualityLabel,
  qualityNow,
  subtitlesLabel,
  usePanel,
  voiceLabel,
  type PanelKind,
  type Said,
} from './player-choices'
import { openStorage } from './billboard-marks'
import { spokenPlace, useSeekDrag, type BarDrag } from './seek-drag'
import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useEffectEvent,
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
  PauseIcon,
  PipEnterIcon,
  PlayIcon,
  SeekIcon,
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
  useKeptThumbnails,
  useSeekThumbnails,
  type KeptThumbnails,
  delayLabel,
  NUDGE_STEP,
  steppedDelay,
  subtitleCandidate,
  subtitleSections,
  type ListedTrack,
} from '@filmes/finder/web-player'
import {
  CONTROLS_IDLE_MS,
  PLAYER_OPTION_ROWS,
  SOURCES_LABEL,
  optionRowLabel,
  tvChoices,
  CHROMECAST_LABEL,
  type PlayerOptionKey,
  type PlayerTvChoice,
} from '@filmes/finder/player-options'
import {
  isSearch,
  subtitleLines,
  subtitleNote,
  voiceLines,
  type Voices,
} from '@filmes/finder/language-lines'
import { audioList, subtitleList } from '@filmes/finder/language-lists'
import { barClock } from '@filmes/finder/seek-drag'
import './finder-player.css'
import {
  PauseScreen,
  OpeningRating,
  PlayerPanel,
  type PanelChoice,
  type PanelGroup,
  Choices,
} from './finder-player-panel'
import { EpisodeMenu, PlayerMenu, type MenuRow } from './finder-player-menu'
import { SourceList } from './finder-player-sources'
import {
  LanguageInVoice,
  useLanguageLine,
  useLanguageWay,
  type LanguageWay,
} from './finder-player-language'
import {
  sourceLabel,
  spokenLabel,
  languageBase,
  detailsOf,
  playingSourceLabel,
} from '@filmes/finder/source-details'
import type { NowPlaying } from '@filmes/finder/details-panel'
import {
  fragmentLoading,
  pinEpisode,
  followEpisode,
} from '@filmes/finder/media-reading'
import {
  guardPlaylist,
  tellSpareNetwork,
  raceEpisode,
  usePlaylistRef,
} from './episode-loader'
import { keepSubtitles, SUBTITLE_LATE } from './subtitle-loader'
import type { HlsJsAdapter } from '@videojs/react/media/hlsjs-video'
import { EPISODE_METADATA_MS } from '@filmes/finder/playback-recovery'
import { holdsWithNetwork, secondsAhead } from '@filmes/finder/playback-outcome'
import { audioTrackLabel, switchNotice } from '@filmes/finder/play-labels'
import { unheardOn } from '@filmes/finder/unheard-voices'
import { voiceName } from '@filmes/finder/voice-labels'
import { embeddedLabel } from '@filmes/finder/embedded-audio'
import { readLink } from '@filmes/finder/link-test'
import { useEmbeddedAudio, type EmbeddedAudio } from './embedded-audio'
import { DrawnCanvas } from './drawn-picture/drawn-canvas'
import { drawingOf, useDrawing, type Drawing } from './drawn-picture/drawing'
import { changeStream } from './embedded-file'
import { keepsStart, leaveStart, startFile, type FileStart } from './file-start'
import type { OtherReaders } from './open-file'
import { Icon, InlineIcon } from './ds/icons'
import {
  useCastToTv,
  useHandToTv,
  type OwnCast,
  type ToTv,
} from './use-hand-to-tv'
import type { HandedTo, Handing } from './handing'
import { AppLink } from './outside-shell'
import { ReportProblem } from './report-button'
import { AUDIO_PROFILE_PATH, TV_GUIDE_PATH } from '#/content/paths'
import { OverPicture } from './finder-skip'
import { usePlaylistVoices, useStartInVoice } from './playlist-voice'
import { KeyList } from './finder-player-keys'
import {
  keyName,
  leaveToBrowser,
  PLAYER_KEYS,
  playerKeys,
  type PlayerKeyName,
} from './player-keys'
import { covered } from './panel-dismiss'
import type { Look } from './finder-player-appearance'
import {
  SubtitlesMenu,
  type SubtitleGroup,
  type SubtitleTime,
} from './finder-player-subtitles'
import { SubtitleCues, type CueRoom } from './subtitle-cue'
import {
  appearanceOf,
  subtitleHeight,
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

type PlayerControls = ReturnType<typeof usePlayer>

export type FinderPlayerProps = {
  film: string
  /** The wait for the first frame and the open panel, kept by who outlives
   * the search. */
  wait: Wait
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
  /** Ver na TV (#3768): who watches, and what takes the player's place once
   * the TV has the film. */
  tv?: HandedTo
  /** The Aparência da legenda changed in Legenda: save it for her. */
  onAppearance?: (appearance: SubtitleAppearance) => void
  /** What a change of source that failed says while the film goes on. */
  refused?: ReactNode
}
type Props = FinderPlayerProps & {
  source: Source
  ratingStart: ReturnType<typeof ratingAtStart>
}
const StyledSubtitles = lazy(() => import('./styled-subtitles'))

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
  byHand: PlayerControls['styledChosen'],
) {
  const tracks = source.styledSubtitles
  const hint = audioHint(source)
  const [chosen, setChosen] = useState<number | null>(null)
  function choose(index: number | null) {
    const track = index === null ? undefined : tracks?.[index]
    byHand(track?.url)
    select(track ?? null)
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
  const match =
    manual &&
    (styled.find((track) => track === manual) ??
      styled.find(
        (track) =>
          languageBase(track.language) === languageBase(manual.language) &&
          (!profile.animeAudio ||
            (track.label === manual.label && track.forced === manual.forced)),
      ))
  return {
    styled,
    chosen:
      manual === undefined ? chosen : match ? styled.indexOf(match) : null,
    choose,
  }
}

/** The other files Voz may open, the best first: not the one that plays under
 * another number, nor one known to be blocked. */
function otherSources(source: Source, { audioResults }: PlayerControls) {
  const details = detailsOf(source)
  const playing =
    source.fileId ?? details.find((d) => d.next === source.next)?.fileId
  return details
    .filter(
      ({ next, fileId, camera }) =>
        next !== source.next &&
        // Only she picks one, in Fonte (#4331).
        !camera &&
        (!fileId || fileId !== playing) &&
        audioResults[next] !== 'restricted',
    )
    .toSorted((a, b) => a.next - b.next)
}

const EMBEDDED = 'embedded:'
/** The file's tracks are worth listing: several, or one the browser plays
 * only once the device converts it (#2572). */
const listsEmbedded = ({ tracks }: EmbeddedAudio) =>
  tracks.length > 1 || !!tracks[0]?.converts

type AudioOptions = ReturnType<typeof useAudioTrackOptions>
type ListedAudio = readonly { id: string; language?: string; label?: string }[]

/** The file's own tracks: the browser's list, or those read from the file
 * (#2570), which Brave and Chrome hide after the first. None while nobody
 * listed them. `playing` is the technical name of the one heard, for
 * Detalhes. */
type FileAudio = Pick<Voices, 'tracks' | 'on' | 'heard'> & { playing?: string }

function browserAudio(
  { options, value: on }: NonNullable<AudioOptions>,
  listed: ListedAudio,
  unheard: ReadonlySet<string>,
): FileAudio {
  const tracks = options.map(({ value }, index) => {
    const track = listed.find((t) => t.id === value)
    return {
      value,
      position: index + 1,
      language: track?.language,
      label: track?.label,
      unheard: unheard.has(value),
    }
  })
  const playing = tracks.find(({ value }) => value === on)
  return { tracks, on, playing: playing && audioTrackLabel(playing) }
}

function fileAudio(
  audio: AudioOptions,
  listed: ListedAudio,
  embedded: EmbeddedAudio,
  unheard: ReadonlySet<string>,
): FileAudio {
  if (audio && audio.options.length > 1)
    return browserAudio(audio, listed, unheard)
  if (!listsEmbedded(embedded))
    return { tracks: [], heard: listed[0]?.language }
  const { tracks, switching, playing } = embedded
  const heard = tracks.find((track) => track.id === playing)
  return {
    tracks: tracks.map((track) => ({ ...track, value: EMBEDDED + track.id })),
    on: EMBEDDED + (switching ?? playing),
    playing: heard && embeddedLabel(heard),
  }
}

/** What the source that plays was opened for. */
const askedAudio = (source: Source, player: PlayerControls) =>
  source.chosen &&
  !player.pending &&
  !player.failure &&
  player.selectedSource === source.next
    ? (player.selectedLanguage ?? player.viewing.audio)
    : player.viewing.audio

/** A track of the file: the browser switches its own; one read from the
 * file plays through `embedded`. */
function chooseFileTrack(
  value: string,
  audio: AudioOptions,
  listed: ListedAudio,
  video: HTMLVideoElement | null,
  embedded: EmbeddedAudio,
  heard: PlayerControls['audioChosen'],
) {
  if (value.startsWith(EMBEDDED))
    return embedded.choose(Number(value.slice(EMBEDDED.length)), heard)
  if ((audio?.options.length ?? 0) <= 1) return
  audio?.setValue(value)
  heard(listed.find(({ id }) => id === value)?.language)
  const list = (video as { audioTracks?: EventTarget } | null)?.audioTracks
  list?.dispatchEvent(new Event('change'))
}

const saidBy = (source: Source, next: number | undefined) =>
  detailsOf(source).find((d) => d.next === next)

/** What the line that is on says while its audio is on the way. */
function changingAudio(
  source: Source,
  { pending, selectedSource }: PlayerControls,
  { switching }: EmbeddedAudio,
  { lines, value: heard }: ReturnType<typeof voiceLines>,
) {
  if (switching !== undefined && heard === EMBEDDED + switching)
    return 'Trocando o áudio'
  if (!pending || selectedSource === source.next) return
  const next = saidBy(source, selectedSource)
  const searched = lines.some((l) => l.search && l.value === heard)
  return next && searched ? 'Abrindo ' + sourceLabel(next) : undefined
}

/** Why the voice she asked for did not come. */
const audioFailure = (
  { selectedSource, failure }: PlayerControls,
  embedded: EmbeddedAudio,
) =>
  selectedSource && failure
    ? 'Fonte ' + selectedSource + ' · ' + failure.message
    : embedded.failure

/** Voz (#2049, #3938): a line per language, of the file's tracks and of the
 * other sources (`voiceLines`). */
function useAudioGroup(
  video: HTMLVideoElement | null,
  source: Source,
  player: PlayerControls,
  embedded: EmbeddedAudio,
  { profile, details }: Pick<PanelProps, 'profile' | 'details'>,
): PanelGroup {
  const audio = useAudioTrackOptions({ formatTrack: trackLabel })
  // The options carry only the track's id; its language comes from here.
  const listed = useMediaStore((s) => s.audioTrackList)
  const native = (audio?.options.length ?? 0) > 1
  const { request } = embedded
  useEffect(() => {
    if (!native) request()
  }, [native, request])
  const file = fileAudio(audio, listed, embedded, unheardOn(video))
  const { selectedLanguage } = player
  const voices = voiceLines({
    ...file,
    said: saidBy(source, source.next)?.audio ?? source.audio,
    asked: askedAudio(source, player),
    sources: otherSources(source, player),
    profile,
    original: originalOf(details, source),
    opening:
      player.pending && selectedLanguage
        ? languageBase(selectedLanguage)
        : undefined,
  })
  const { lines, value: heard } = voices
  const changing = changingAudio(source, player, embedded, voices)
  const told = <Choice extends PanelChoice>(choice: Choice): Choice =>
    changing && choice.value === heard ? { ...choice, note: changing } : choice
  return {
    label: voiceLabel,
    playing: file.playing,
    error: audioFailure(player, embedded),
    value: heard ?? '',
    choices: lines.map((line) => ({
      ...told(line),
      versions: line.versions.map(told),
    })),
    empty: '',
    confirm(value) {
      if (embedded.switching !== undefined || isSearch(value)) return
      const on = file.tracks.find((track) => track.value === value)
      const language = on ? on.language : file.heard
      if (!language) {
        const hint = !on && audioHint(source)
        if (hint) player.audioChosen(hint, undefined, 'hint')
        return
      }
      if (on && isAside(on))
        player.audioChosen(language, undefined, undefined, true)
      else player.audioChosen(language)
    },
    choose(value) {
      const other = lines.find((line) => line.value === value)
      // No other file says it: the search goes on from the one that plays.
      if (other?.search)
        return void player.chooseSource(
          other.source ?? source.next,
          other.search,
        )
      player.vlc?.dismiss()
      // Her own track goes back to what plays; it is no word on a quality.
      if (player.pick ? player.pick.kind === 'voice' : player.pending)
        player.stopRecovery(false)
      player.changes()
      chooseFileTrack(value, audio, listed, video, embedded, player.audioChosen)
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

/** A track the browser lists, as Legenda and Detalhes name it. */
function listedTrack(
  value: string,
  track: { id: string; label?: string; language: string },
  sync: PlayerControls['subtitleSync'],
): ListedTrack {
  const found = sync.subtitle(track.id)
  const state = sync.state(track.id)
  const { origin, forced } = subtitleCandidate(track)
  return {
    value,
    language: track.language,
    origin,
    forced,
    label: track.label,
    description: trackDescription(track, sync),
    short: subtitleNote({
      origin: found && found.provider !== 'embedded' ? found.match : 'embedded',
      forced,
      synced: state === 'synced' || state === 'speech',
      sameRelease: found?.sameRelease,
    }),
    provider: found?.provider,
  }
}

/** The browser's subtitles and, "com estilo", the ASS ones JASSUB draws, a
 * line per language, hers first (`subtitleLines`). */
function useSubtitleGroup(
  styled: ReturnType<typeof useStyledChoice>,
  sync: PlayerControls['subtitleSync'],
  profile: PanelProps['profile'],
): SubtitleGroup {
  const captions = useCaptionsOptions({ formatTrack: trackLabel })
  // The options carry only the track's id; its language comes from here.
  const browser = useMediaStore((s) => s.textTrackList)
  const native = captions?.options ?? []
  const off = native[0]?.value ?? 'off'
  const tracks: ListedTrack[] = [
    ...native.slice(1).flatMap(({ value }) => {
      const track = browser.find((t) => t.id === value)
      return track ? [listedTrack(value, track, sync)] : []
    }),
    ...styled.styled.map((track, index) => ({
      value: 'ass' + index,
      language: track.language,
      label: track.label,
      forced: track.forced,
      description: ['com estilo', track.label].filter(Boolean).join(' · '),
      short: 'com estilo',
    })),
  ]
  const value =
    styled.chosen === null ? (captions?.value ?? off) : 'ass' + styled.chosen
  const lines = subtitleLines(tracks, profile, value)
  const entry = subtitleSections(tracks, subtitleList(profile))
    .flatMap((section) => section.entries)
    .find((track) => track.value === value)
  return {
    label: subtitlesLabel,
    value,
    tracks,
    showing: entry,
    choices: tracks.length
      ? [{ value: off, label: 'Desligada' }, ...lines]
      : [],
    empty: 'Nenhuma legenda disponível nesta fonte.',
    choose(value) {
      const index = value.startsWith('ass') ? Number(value.slice(3)) : null
      styled.choose(index)
      captions?.setValue(index === null ? value : off)
    },
  }
}

/** "Legenda fora de tempo?" of the subtitle that is on: the delay, and the
 * automatic sync when the server aligned it (#2048) or the audio does. */
function subtitleTime(
  { subtitleSync: sync, subtitleDelay: delay }: PlayerControls,
  video: HTMLVideoElement | null,
  chosen: string,
): SubtitleTime {
  const state = sync.state(chosen)
  return {
    value: delayLabel(delay.value),
    less: () => delay.shift(-1),
    more: () => delay.shift(1),
    original() {
      if (delay.value)
        delay.shift(delay.value > 0 ? -1 : 1, Math.abs(delay.value))
      // One moved by a guess (#5461) shows no state, and has its own time too.
      if (state ? state !== 'raw' : sync.subtitle(chosen)?.raw)
        sync.undo(chosen)
    },
    sync: state,
    before: sync.before(chosen),
    again: () => sync.again(chosen, video?.currentTime ?? 0),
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

/** A source opens and there is no film meanwhile: the choices wait for it.
 * They do not wait for a pick, whose film goes on (#3914). */
const waitsForSource = ({ pending, pick }: PlayerControls) => pending && !pick

/** Qualidade (#3652): the qualities, then every source (#2046). */
function QualityMenu({
  source,
  player,
  profile,
  onClose,
}: Pick<PanelProps, 'source' | 'player' | 'profile' | 'onClose'>) {
  const group = qualityGroup(
    player,
    source,
    (quality, language) => void player.chooseQuality(quality, language),
  )
  return (
    <PlayerMenu
      title={qualityLabel}
      kind="quality"
      top={<Choices group={group} legend={false} />}
      rows={[
        {
          label: 'Ver todas as fontes',
          // Its own field: more of them come while the page is open.
          count: source.sources.length,
          heading: SOURCES_LABEL,
          icon: <Icon name="list" size={20} />,
          page: (
            <SourceList
              source={source}
              languages={audioList(profile)}
              // Another pick takes the place of the one under way.
              disabled={waitsForSource(player)}
              picked={player.pick && player.selectedSource}
              choose={(next) => void player.chooseSource(next)}
            />
          ),
        },
      ]}
      onClose={onClose}
    />
  )
}

/** What Opções shows by what is there now: null leaves a row out. */
type RowsNow = Record<'float' | 'tv' | 'guide', MenuRow | null>

/** Opções (#2043): a row per submenu, each with its current value, then
 * the rows that act at once or leave the player, in the order and with the
 * labels Android uses too (`PLAYER_OPTION_ROWS`, #2098). */
function optionRows(
  speed: PanelGroup,
  picture: PanelGroup,
  report: MenuRow,
  app: PlayerControls['inApp'],
  now: RowsNow,
): MenuRow[] {
  const rows: Record<PlayerOptionKey, MenuRow | null> = {
    speed: {
      label: optionRowLabel('speed'),
      value: chosen(speed),
      icon: <SpeedIcon />,
      list: speed,
    },
    picture: {
      label: picture.label,
      value: chosen(picture),
      icon: <Icon name="picture" size={20} />,
      list: picture,
    },
    // Conectar celular and Controles conectados are a TV's, and Baixar the
    // phone app's.
    connect: null,
    remote: null,
    download: null,
    settings: ACTION_ROWS.settings,
    report,
    ...now,
  }
  return PLAYER_OPTION_ROWS.flatMap(({ key }) => {
    const row = rows[key]
    if (!row) return []
    // Only the web leads to the app.
    return key === 'settings' && app ? [appRow(app), row] : [row]
  })
}

/** Keep the single Finder TV shortcut, but always let her choose Cast
 * explicitly, even while Finder is still looking for open TVs. */
function useTvRows(
  { tvs, start, lists, list }: ToTv,
  cast: OwnCast,
  video: HTMLVideoElement | null,
  onClose: () => void,
): Omit<RowsNow, 'float'> {
  const available = useMediaStore(
    (s) => s.remotePlaybackAvailability === 'available',
  )
  const google = !cast.own && 'chrome' in globalThis && available
  const choices = tvChoices(tvs, cast.own ? cast.offered : google)
  if (lists === 'always' || (lists && choices.length > 1))
    return listedTvs(() => list(onClose), google)
  return waysToTv(choices, {
    guide: guideRow(video),
    start: (tv) => start(onClose, tv),
    cast: cast.own ? castRow(() => cast.start(onClose)) : ACTION_ROWS.cast,
  })
}

/** Ver na TV with every way there is: one alone is its own row. */
function waysToTv(
  choices: readonly PlayerTvChoice[],
  {
    guide,
    start,
    cast,
  }: { guide: MenuRow; start: (tv: string) => void; cast: MenuRow },
) {
  const [only, ...others] = choices
  if (!only) return { tv: null, guide: null }
  if (!others.length && only.route === 'guide') return { tv: null, guide }
  if (!others.length && only.route === 'finder')
    return { tv: tvRow(() => start(only.id)), guide: null }
  return tvSubmenu(
    choices.map((choice) => {
      if (choice.route === 'guide') return guide
      if (choice.route === 'finder')
        return tvRow(() => start(choice.id), choice.label)
      return cast
    }),
  )
}

/** Ver na TV where the TVs are a list over the film (#4937). Google's own
 * button works only when it is pressed itself: it stays here, beside the list. */
const listedTvs = (open: () => void, google: boolean) =>
  google
    ? tvSubmenu([tvRow(open, 'TV com o Finder'), ACTION_ROWS.cast])
    : { tv: tvRow(open), guide: null }

/** Ver na TV with a row for each way to one. */
const tvSubmenu = (rows: MenuRow[]) => ({
  tv: {
    label: optionRowLabel('tv'),
    icon: <Icon name="tv" size={20} />,
    rows,
  },
  guide: null,
})

/** Continuar no app (#3186), at this place, on an Android phone. */
const appRow = (app: NonNullable<PlayerControls['inApp']>): MenuRow => ({
  label: 'Continuar no app',
  icon: <Icon name="install" size={20} />,
  render: ({ className, children }) => (
    <FinderLink {...app} label={children} className={className} />
  ),
})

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
    label: CHROMECAST_LABEL,
    render: ({ className, children }) => (
      <CastButton
        // Shown only with a device to cast to, as a streaming app does.
        className={className + ' data-disabled:hidden'}
        render={(attrs) => (
          <button {...attrs} aria-label={CHROMECAST_LABEL}>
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

/** Ver na TV (#3768): the film goes on there from here. */
const tvRow = (
  start: () => void,
  label: string = optionRowLabel('tv'),
): MenuRow => ({
  label,
  render: ({ className, children }) => (
    <button type="button" className={className} onClick={start}>
      {children}
    </button>
  ),
  icon: <Icon name="tv" size={20} />,
})

/** Transmitir by Finder's own receiver (#4029). */
const castRow = (start: () => void): MenuRow => ({
  ...ACTION_ROWS.cast,
  render: ({ className, children }) => (
    <button type="button" className={className} onClick={start}>
      {children}
    </button>
  ),
})

/** The guide of the TVs (#4027), in a tab of its own: the film waits here,
 * stopped at its place. */
const guideRow = (video: HTMLVideoElement | null): MenuRow => ({
  label: optionRowLabel('guide'),
  render: ({ className, children }) => (
    <a
      href={TV_GUIDE_PATH}
      target="_blank"
      rel="noreferrer"
      className={className}
      onClick={() => video?.pause()}
    >
      {children}
    </a>
  ),
  icon: <Icon name="tv" size={20} />,
})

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
  'source' | 'player' | 'profile' | 'details' | 'episode' | 'advance'
> & {
  picture: PanelGroup
  /** What is said of the language she wanted while another plays. */
  way: LanguageWay
  kind: PanelKind
  video: HTMLVideoElement | null
  embedded: EmbeddedAudio
  styled: ReturnType<typeof useStyledChoice>
  look: ReturnType<typeof useLook>
  /** Says a switch in a short notice over the picture. */
  tell: (notice: string) => void
  toTv: ToTv
  toCast: OwnCast
  /** Draws the sheet of "Relatar problema" outside the panel, which a turned
   * phone draws again from nothing, her words with it. */
  report: (sheet: ReactNode) => void
  wait: Wait
  onClose: () => void
}

/** Opções, with Episódios first on the web alone (#3780): the app has it in
 * its bar. The small player has them in the page under it (#3654). It looks
 * for the open TVs while it is there (#3768). */
function OptionsMenu({
  speed,
  source,
  advance,
  video,
  player,
  wait,
  toTv,
  toCast,
  onClose,
  ...props
}: PanelProps & { speed: PanelGroup }) {
  const small = useSmallPlayer()
  const { enter } = usePanel(wait)
  const { look } = toTv
  useEffect(look, [look])
  const { look: lookCast } = toCast
  useEffect(lookCast, [lookCast])
  const rows = optionRows(
    speed,
    props.picture,
    reportRow(video, props.report),
    player.inApp,
    {
      float: useDrawing(video) ? null : ACTION_ROWS.float,
      ...useTvRows(toTv, toCast, video, onClose),
    },
  )
  const episodes = source.allEpisodes ?? source.seasonEpisodes
  if (!small && advance && episodes?.length)
    rows.unshift({
      label: panelTitle('episodes'),
      icon: <Icon name="list" size={20} />,
      enter: () => enter('episodes'),
    })
  const last = wait.panel?.last
  return (
    <PlayerMenu
      title={optionsLabel}
      kind="options"
      rows={rows}
      last={last && panelTitle(last)}
      busy={waitsForSource(player)}
      onClose={onClose}
    />
  )
}

function Panel(props: PanelProps) {
  const { kind, video, player, styled, look, tell, onClose } = props
  const store = useMediaStore()
  const voice = toldVoice(
    useAudioGroup(video, props.source, player, props.embedded, props),
    tell,
  )
  const subtitles = toldSubtitle(
    useSubtitleGroup(styled, player.subtitleSync, props.profile),
    tell,
  )
  const speed = useSpeedGroup()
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
  if (kind === 'choices')
    return (
      <ChoicesMenu
        wait={props.wait}
        quality={qualityNow(player, props.source).now}
        voice={voice}
        subtitles={subtitles}
        options
      />
    )
  if (kind === 'quality')
    return (
      <QualityMenu
        source={props.source}
        player={player}
        profile={props.profile}
        onClose={onClose}
      />
    )
  if (kind === 'options') return <OptionsMenu {...props} speed={speed} />
  const busy = waitsForSource(player)
  if (kind === 'subtitles')
    return (
      <SubtitlesMenu
        group={subtitles}
        time={subtitleTime(player, video, subtitles.value)}
        look={look}
        busy={busy}
        onClose={onClose}
      />
    )
  const footer = panelFooter(props, voice, subtitles)
  if (kind === 'voice')
    return (
      <PlayerMenu
        title={voiceLabel}
        kind={kind}
        intro={<VoiceExtras {...props} />}
        rows={[{ label: voiceLabel, lines: voice }]}
        busy={busy}
        footer={footer}
        onClose={onClose}
      />
    )
  return (
    <PlayerPanel
      title={panelTitle(kind)}
      kind={kind}
      groups={kind === 'speed' ? [speed] : []}
      busy={busy}
      onClose={onClose}
      footer={footer}
    />
  )
}

/** What Voz has besides the audios: the language she wanted, and VLC. */
function VoiceExtras({ way, player, video, styled }: PanelProps) {
  return (
    <>
      <LanguageInVoice way={way} player={player} />
      {player.vlc && (
        <VlcOptions
          options={player.vlc}
          second={Boolean(player.preferredInApp)}
          video={video}
          styled={styled.styled[styled.chosen ?? -1]}
        />
      )}
    </>
  )
}

function VlcOptions({
  options,
  second,
  video,
  styled,
}: {
  styled?: StyledSubtitle
  options: NonNullable<PlayerControls['vlc']>
  /** The app, over these options, comes first (#2567). */
  second: boolean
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
            className={tap + (second ? ' min-h-11' : ' min-h-11 bg-lifted')}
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
  { kind, player, source, profile, details, episode }: PanelProps,
  voice: PanelGroup,
  subtitles: SubtitleGroup,
) {
  // The status over one row of buttons: a window over a card's picture is
  // short, and the list must show over them.
  if (kind === 'voice' && player.pending && player.selectedSource)
    return (
      <div className="sticky -bottom-4 z-10 -mx-4 -mb-4 flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-line bg-raised px-4 py-2 text-caption">
        <span role="status" className="w-full">
          {player.recovering}
        </span>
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
          className={tap + ' min-h-11 px-2'}
          onClick={() => player.stopRecovery(false)}
        >
          Cancelar
        </button>
      </div>
    )
  if (kind === 'details')
    return (
      <DetailsBody
        details={details}
        episode={episode}
        reasons={source.supplied ? undefined : player.searchReasons()}
        playing={nowPlaying(
          source,
          audioList(profile),
          voice.playing,
          subtitles.showing,
          player.subtitleDelay.value,
        )}
      />
    )
  return null
}

/** `group`, with each switch told in a notice (#2097). */
function told<Group extends PanelGroup>(
  group: Group,
  say: (choice: PanelChoice) => void,
): Group {
  return {
    ...group,
    choose(value: string) {
      group.choose(value)
      // One picked behind an arrow is told by its own name.
      const choice =
        group.choices.find((c) => c.value === value) ??
        group.choices
          .flatMap((c) => c.versions ?? [])
          .find((c) => c.value === value)
      if (choice && value !== group.value) say(choice)
    },
  }
}

/** An audio that is another source's is told when that source plays, and a
 * track read from the file once it plays (embedded-audio.ts). */
const toldVoice = (group: PanelGroup, tell: PanelProps['tell']) =>
  told(group, (choice) => {
    if (!choice.value.startsWith(EMBEDDED) && !isSearch(choice.value))
      tell(switchNotice({ kind: 'audio', label: voiceName(choice) }))
  })

const toldSubtitle = (group: SubtitleGroup, tell: PanelProps['tell']) =>
  told(group, (choice) => {
    const off = group.choices[0]?.value === choice.value
    tell(switchNotice({ kind: 'subtitle', label: off ? null : choice.label }))
  })

/** What `detailsPanel` tells of what plays: the source, the audio track by its
 * technical name (#3185) and the subtitle as Legenda names it. Of her own file
 * or link nobody described anything. */
function nowPlaying(
  source: Source,
  languages: readonly string[],
  track: string | undefined,
  subtitle: SubtitleGroup['showing'],
  delay: number,
): NowPlaying {
  const shown = {
    track,
    subtitle: subtitle && { label: subtitle.label, note: subtitle.note, delay },
  }
  if (source.supplied)
    return { ...shown, own: source.url.startsWith('blob:') ? 'file' : 'link' }
  const { next, audio } = source
  const listed = detailsOf(source).find((d) => d.next === next)
  return {
    ...shown,
    // Without a description, the server may still have read its languages.
    detail: { next, audio: audio ? [...audio] : undefined, ...listed },
    listener: { languages, original: source.originalAudio },
    previous: source.previous,
  }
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
  const inline = !useNativeWhole()
  const upright = useMatch(UPRIGHT)
  const small = useSmallPlayer()
  const rested = useRest(paused, idle)
  if (!rested || !details || small || (inline && upright)) return null
  return (
    <PauseScreen
      title={titleLine(details)}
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

/** The top bar over the film: the title and, for an episode, its code and
 * name. The page under the small player says them (#3654). */
function FilmTop({
  details,
  episode,
  open,
  leave,
}: Pick<ChromeProps, 'details' | 'episode' | 'open' | 'leave'>) {
  const small = useSmallPlayer()
  if (!details || small) return <TopBar leave={leave} />
  const line = episodeLine({ details, episode })
  const title = (
    <>
      {titleLine(details)}
      {line && <span className="text-fg-2">{' · ' + line}</span>}
    </>
  )
  return (
    <TopBar leave={leave} title={title}>
      <PanelButton kind="details" open={open} />
    </TopBar>
  )
}

/** At the centre of the picture, whatever the bars take (#3183), play or
 * pause between the two 10-second jumps; in a wide frame under a mouse they
 * are at the bar's left, as on a streaming service. A touch screen keeps them
 * here, held sideways too. Play is smaller in a small frame, clear of the
 * bar, and alone in one so low that the jumps would reach Voltar (#3779). */
function Center() {
  const seek = tap + ' size-11 bg-scrim/50 [&_svg]:size-6 @max-[19.5rem]:hidden'
  return (
    <div
      data-dpad
      data-controls-middle
      // The centre, or as near as a low frame's bar lets it (#3779).
      style={{ bottom: 'max(50%, 5.875rem)', translate: '0 50%' }}
      className="pointer-events-auto absolute inset-x-0 m-auto flex size-fit items-center gap-6 pointer-fine:@lg:hidden"
    >
      <SeekButton seconds={-10} className={seek}>
        <SeekIcon className="-scale-x-100" />
      </SeekButton>
      <PlayButton
        className={tap + ' size-12 bg-scrim/50 [&_svg]:size-8 @lg:size-14'}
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

/** What the seek bar's frames are read for. */
type SeekFrames = {
  video: HTMLVideoElement | null
  /** What the player reads, for the frames. */
  src?: string
  /** Those of the title's earlier sources. */
  kept: KeptThumbnails
}

/** Over the bar, where the pointer is: the frame there, when the Motor on
 * this computer made it (#1948), over the time. */
function SeekPreview({
  video,
  src,
  kept,
  drag,
}: SeekFrames & { drag?: BarDrag }) {
  const duration = useMediaStore((s) => s.duration)
  const frames = useSeekThumbnails(video, src, duration, kept)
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
        format={drag && (() => barClock(drag.to * 1000))}
        className="rounded-sm bg-scrim/50 px-2 text-caption tabular-nums"
      />
    </TimeSlider.Preview>
  )
}

/** While she drags, the thumb is where she goes and a dot stays where she
 * was; the film goes there when she lets go (#3762). */
function Progress(frames: SeekFrames) {
  const { drag, bar } = useSeekDrag(useMediaStore((s) => s.duration))
  const time = 'min-w-12 text-caption tabular-nums'
  return (
    <div data-dpad className="flex items-center gap-3">
      <Time.Value type="current" className={time} />
      <TimeSlider.Root
        data-seek-bar
        render={(props, film) => (
          <div {...bar(props, film)} data-dragging={drag && ''} />
        )}
        className="group relative flex h-6 flex-1 cursor-pointer items-center"
      >
        <TimeSlider.Track className="relative h-1 w-full rounded-full bg-fg/30 transition-[height] group-hover:h-1.5">
          <TimeSlider.Buffer className="absolute inset-y-0 left-0 w-(--media-slider-buffer) rounded-full bg-fg/40" />
          <TimeSlider.Fill className="absolute inset-y-0 left-0 w-(--media-slider-fill) rounded-full bg-mark group-data-dragging:w-(--media-slider-pointer)" />
          {drag && (
            <span
              data-seek-mark
              style={{ left: (drag.from / drag.duration) * 100 + '%' }}
              className="absolute inset-y-0 aspect-square -translate-x-1/2 rounded-full bg-fg"
            />
          )}
        </TimeSlider.Track>
        <TimeSlider.Thumb
          {...(drag && {
            'aria-valuenow': drag.to,
            'aria-valuetext': spokenPlace(drag),
          })}
          className="absolute left-(--media-slider-fill) size-3.5 -translate-x-1/2 scale-0 rounded-full bg-mark transition-transform group-hover:scale-100 group-data-dragging:left-(--media-slider-pointer) group-data-dragging:scale-100 focus-visible:scale-100"
        />
        <SeekPreview {...frames} drag={drag} />
      </TimeSlider.Root>
      <Time.Value type="remaining" className={time + ' text-right'} />
    </div>
  )
}

/** Mute in every frame, and the level beside it under a mouse, in a frame that
 * has room for it by an episode's eleven buttons, or in full screen on a phone
 * held sideways (finder-player.css). A browser that keeps the level to itself
 * has no slider: Video.js finds out on a video of its own, out of the page
 * (#3651). */
function Volume() {
  return (
    <div data-volume className="relative flex items-center">
      <MuteButton
        className={control}
        render={(attrs, state) => (
          <button {...attrs} data-hint={hint(attrs, 'mute')}>
            {state.muted ? <VolumeOffIcon /> : <VolumeHighIcon />}
          </button>
        )}
      />
      <VolumeSlider.Root
        data-volume-slider
        className="relative hidden h-6 w-20 cursor-pointer items-center pointer-fine:@min-[41rem]:flex"
      >
        <VolumeSlider.Track className="relative h-1 w-full rounded-full bg-fg/30">
          <VolumeSlider.Fill className="absolute inset-y-0 left-0 w-(--media-slider-fill) rounded-full bg-fg" />
        </VolumeSlider.Track>
        <VolumeSlider.Thumb className="absolute left-(--media-slider-fill) size-3 -translate-x-1/2 rounded-full bg-fg" />
      </VolumeSlider.Root>
      <VolumePercent />
    </div>
  )
}

/** The volume in percent, from each change of it until a second later. The
 * slider and Video.js's announcer already say it to the screen reader. */
function VolumePercent() {
  const volume = useMediaStore((s) => s.volume)
  const [last, setLast] = useState({ volume, moving: false })
  if (volume !== last.volume) setLast({ volume, moving: true })
  useEffect(() => {
    if (!last.moving) return
    const rest = setTimeout(
      () => setLast((now) => ({ ...now, moving: false })),
      1000,
    )
    return () => clearTimeout(rest)
  }, [last])
  if (!last.moving) return null
  return (
    <span
      aria-hidden
      data-volume-percent
      // Between the seek bar and the level.
      style={{ top: -6 }}
      className="pointer-events-none absolute right-0 rounded-sm bg-scrim/50 px-2 text-caption tabular-nums"
    >
      {Math.round(volume * 100)}%
    </span>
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
const hint = (attrs: { 'aria-label'?: string }, key: PlayerKeyName) =>
  attrs['aria-label'] &&
  `${attrs['aria-label']} (${keyName(PLAYER_KEYS[key].keys[0])})`

/** Play or pause and the two 10-second jumps, at the bar's left. */
function Transport() {
  return (
    <>
      <PlayButton
        className={control}
        render={(attrs, state) => (
          <button {...attrs} data-hint={hint(attrs, 'pause')}>
            {state.paused ? <PlayIcon /> : <PauseIcon />}
          </button>
        )}
      />
      <SeekButton
        seconds={-10}
        className={control}
        render={(attrs) => (
          <button {...attrs} data-hint={hint(attrs, 'back')} />
        )}
      >
        <SeekIcon className="-scale-x-100" />
      </SeekButton>
      <SeekButton
        seconds={10}
        className={control}
        render={(attrs) => (
          <button {...attrs} data-hint={hint(attrs, 'forward')} />
        )}
      >
        <SeekIcon />
      </SeekButton>
    </>
  )
}

/** The bottom row as a streaming service's (#2043): play, the jumps and the
 * volume at the left, and at the right the panels and Tela cheia; what is
 * playing is at the top (#3780). In a narrow frame or on a touch screen the
 * middle of the picture holds play and the jumps, and Velocidade is in Opções
 * alone, as on Android's phone and TV (#2098). A 320 px phone fits its seven
 * buttons. The small player (#3654) has the title here, and one button for the
 * choices. */
function Row({ title, ...actions }: BarActionsProps & { title: string }) {
  const small = useSmallPlayer()
  return (
    <Controls.Group
      aria-label="Controles"
      data-dpad
      className="-mx-2 flex items-center @lg:mx-0"
    >
      <div className="flex items-center gap-1">
        <span className="hidden pointer-fine:@lg:contents">
          <Transport />
        </span>
        <Volume />
      </div>
      <p className="min-w-0 flex-1 truncate text-title-s">{small && title}</p>
      <div className="flex items-center justify-end @lg:gap-1">
        {small ? (
          <>
            <PanelButton
              kind="choices"
              changing={actions.quality.changing || actions.voice?.changing}
              open={actions.open}
            />
            <Fullscreen />
          </>
        ) : (
          <BarActions {...actions} />
        )}
      </div>
    </Controls.Group>
  )
}

type BarActionsProps = {
  open: (panel: PanelKind) => void
  next?: () => void
  /** The quality playing now, or asked for, as its button says it. */
  quality: ReturnType<typeof qualityNow>
  /** The voice asked for, while its file opens. */
  voice?: Said
}

function BarActions({ open, next, quality, voice }: BarActionsProps) {
  return (
    <>
      <QualityButton
        {...quality}
        open={open}
        // Seven buttons do not fit an episode's card on a computer.
        className={next ? ' @max-[20rem]:hidden' : ''}
      />
      <PanelButton kind="voice" {...voice} open={open} />
      <PanelButton kind="subtitles" open={open} />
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
      {/* With a mouse, one click to Velocidade, where an episode's bar has
            room for it. On a touch screen and on a TV it is only in Opções
            (#2098). */}
      <span className="hidden pointer-fine:@min-[36rem]:contents">
        <PanelButton kind="speed" open={open} />
      </span>
      <PanelButton kind="options" open={open} />
      <Fullscreen />
    </>
  )
}

function Fullscreen() {
  const frame = useContainer()
  const toggle = () => void (frame && toggleWhole(frame))
  usePlayerKey('fullscreen', toggle)
  useDoubleTapGesture(toggle, { pointer: 'mouse' })
  return (
    <WholeButton hint={hint({ 'aria-label': 'Tela cheia' }, 'fullscreen')} />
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

function withDpad(element: HTMLElement | null) {
  element?.addEventListener('keydown', dpad)
  return () => element?.removeEventListener('keydown', dpad)
}

type ChromeProps = Pick<Props, 'details' | 'episode'> &
  BarActionsProps &
  Pick<Parameters<typeof TopBar>[0], 'leave'> & {
    idle: boolean
    /** A panel is open: it keeps the controls up and hides the pause screen. */
    panel: boolean
    /** A panel covers the picture itself: hide the centre play/pause controls. */
    covered: boolean
    /** The loading screen, with buttons of its own, is over them. */
    opening: boolean
    /** The seek-bar thumbnails'. */
    frames: SeekFrames
  }

/** The controls over the picture: back and title on top, play in the middle,
 * the progress and a row of named buttons at the bottom. */
function Chrome({
  idle,
  details,
  episode,
  panel,
  covered,
  opening,
  frames,
  leave,
  ...row
}: ChromeProps) {
  const fade =
    'transition-opacity duration-300 not-data-visible:opacity-0 data-idle:opacity-0'
  return (
    <Controls.Root>
      {!panel && <Pause idle={idle} details={details} episode={episode} />}
      <Controls.Backdrop
        data-idle={idle || undefined}
        data-controls-bands
        className={'pointer-events-none absolute inset-0 ' + fade}
      />
      <Controls.Content
        ref={withDpad}
        hidden={opening}
        data-controls-content
        data-idle={idle || undefined}
        className={
          'pointer-events-none absolute inset-0 z-10 flex flex-col ' + fade
        }
      >
        <FilmTop {...{ details, episode, leave }} open={row.open} />
        {!covered && <Center />}
        <div
          data-controls-bottom
          className="pointer-events-auto mt-auto flex flex-col px-3 @lg:gap-1 @lg:px-5 @lg:pb-3"
        >
          <Progress {...frames} />
          <Row
            {...row}
            title={[episode?.code, details && titleLine(details)]
              .filter(Boolean)
              .join(' · ')}
          />
        </div>
      </Controls.Content>
    </Controls.Root>
  )
}

/** While a subtitle shows, G and H move its delay 0,5 s (#2642), saved for
 * the file as Legenda's − and + are, and the notice says where it is:
 * its buttons are only in Legenda (#3183). */
function DelayKeys(props: {
  delay: PlayerControls['subtitleDelay']
  tell: (notice: string) => void
}) {
  const showing = useMediaStore((s) => s.subtitlesShowing)
  return showing && <DelayHotkeys {...props} />
}

function DelayHotkeys({ delay, tell }: Parameters<typeof DelayKeys>[0]) {
  const move = (by: -1 | 1) => {
    delay.shift(by, NUDGE_STEP)
    const next = steppedDelay(delay.value, by, NUDGE_STEP)
    tell('Atraso da legenda: ' + delayLabel(next))
  }
  usePlayerKey('earlier', () => move(-1))
  usePlayerKey('later', () => move(1))
  return null
}

/** Registers one of `PLAYER_KEYS` that Video.js has no action for. */
const usePlayerKey = (
  name: PlayerKeyName,
  onActivate: (event: KeyboardEvent) => void,
) => useHotkey({ keys: PLAYER_KEYS[name].keys[0], onActivate })

/** The keys a streaming service answers to, on the focused player. */
function Shortcuts({ floats }: { floats: boolean }) {
  return (
    <>
      {playerKeys({ float: floats }).flatMap(({ keys, action, value }) =>
        action
          ? keys.map((key) => (
              <Hotkey key={key} keys={key} action={action} value={value} />
            ))
          : [],
      )}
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

/** What an element that plays says, unless only its sound does: the film then
 * begins with `useDrawnStart`. */
const begins =
  ({
    recovered,
    playingVideo,
  }: Pick<PlayerControls, 'recovered' | 'playingVideo'>) =>
  ({ currentTarget: video }: { currentTarget: HTMLVideoElement }) => {
    const drawing = drawingOf(video)
    if (!drawing) playingVideo(video)
    else if (drawing.state !== 'starting') recovered(true)
  }

function holdEpisode(
  media: HlsJsAdapter,
  opening: {
    picked?: number
    ceiling: number
    episode: string
    originals: string[]
    remux: boolean
    prepare?: Source['prepareEpisode']
  },
) {
  let cancel: (() => void) | undefined
  let prepare = opening.prepare
  const loading = () => {
    cancel?.()
    const engine = media.engine
    if (!engine) return
    // The adapter constructs hls.js lazily. MANIFEST_PARSED runs before
    // the playlist loader starts fragments, including for preview videos.
    const parsed = 'hlsManifestParsed' as Parameters<typeof engine.on>[0]
    const loaded = 'hlsFragLoaded' as Parameters<typeof engine.on>[0]
    const error = 'hlsError' as Extract<
      Parameters<typeof engine.on>[0],
      'hlsError'
    >
    let stop: ReturnType<typeof followEpisode>
    let proof:
      | import('@filmes/finder/media-reading').EpisodeRendition[]
      | undefined
    const detach =
      prepare && !engine.url && opening.picked === undefined
        ? raceEpisode(engine, prepare, (grant) => {
            proof = grant.episodeRenditions
            engine.startLevel = 0
            engine.autoLevelCapping = 0
          })
        : undefined
    prepare = undefined
    const pin = () => {
      const video = engine.media
      if (!video || media.engine !== engine) return
      if (opening.picked === undefined && proof?.length) {
        stop = followEpisode(
          engine,
          opening.episode,
          opening.originals,
          proof,
          opening.ceiling,
        )
        if (stop) {
          engine.on(error, stop.onError)
          engine.on(loaded, stop.loaded)
          return
        }
      }
      if (pinEpisode(engine, opening.picked, opening.ceiling)) return
      engine.detachMedia()
      video.dispatchEvent(new Event('error'))
    }
    const fragment = 'hlsFragLoading' as Extract<
      Parameters<typeof engine.on>[0],
      'hlsFragLoading'
    >
    const requested = (
      _: typeof fragment,
      { frag }: { frag: Parameters<typeof fragmentLoading>[1] },
    ) => {
      if (engine.media instanceof HTMLVideoElement && media.engine === engine)
        fragmentLoading(engine.media, frag)
    }
    const policy = engine.config.fragLoadPolicy
    const restore = () => {
      engine.off(fragment, requested)
      engine.config.fragLoadPolicy = policy
      media.removeEventListener('loadedmetadata', restore)
    }
    if (opening.remux) {
      engine.on(fragment, requested)
      // Its subtitles come after the first segment, however long that takes.
      engine.config.fragLoadPolicy = {
        default: {
          ...policy.default,
          maxTimeToFirstByteMs: EPISODE_METADATA_MS,
        },
      }
      media.addEventListener('loadedmetadata', restore)
    }
    engine.once(parsed, pin)
    cancel = () => {
      if (opening.remux) restore()
      detach?.()
      engine.off(parsed, pin)
      if (stop) {
        engine.off(error, stop.onError)
        engine.off(loaded, stop.loaded)
      }
      stop?.()
    }
  }
  media.addEventListener('loadstart', loading)
  // The adapter can dispatch loadstart before React hands us its ref.
  // A master already in flight must never race the next fragment.
  if (opening.remux && media.engine) loading()
  return () => {
    media.removeEventListener('loadstart', loading)
    cancel?.()
  }
}

function Media({
  source,
  player,
  episode,
  details,
  picture,
  styledLanguage,
  attach: attachPlayer,
}: Pick<Props, 'source' | 'player' | 'episode' | 'details'> & {
  picture: string
  styledLanguage?: string
  attach: (video: HTMLVideoElement | null) => (() => void) | undefined
}) {
  const label = episode
    ? 'Reprodução de ' + episode.code
    : `Reprodução do ${titleWord({ anime: details?.anime }).toLowerCase()}`
  const hls = HLS.test(source.url)
  const { attach, tellVoice } = usePlaylistVoices(attachPlayer, hls)
  // hls.js loads the playlist itself, after the element is in the page, and
  // holds less when the browser's buffer is full. Another `engine` here would
  // open the film again: `holdsWithNetwork` changes the one that plays.
  const playlist = useMemo(
    () => ({
      src: source.url,
      engine: {
        hlsJs: {
          maxBufferLength: secondsAhead(),
          // Video.js otherwise rewrites autoLevelCapping on every resize,
          // even after a pause or seek cancelled the episode upgrade.
          ...(source.prepareEpisode && {
            capLevelToPlayerSize: false,
          }),
        },
      },
    }),
    [source.url, source.prepareEpisode],
  )
  /** hls.js of this element, which reads the playlist for it. */
  const reader = useRef<HlsJsAdapter | null>(null)
  // A quality pick mounts a second Media. Never reconfigure the one still
  // playing when the pick changes, fails or is cancelled.
  const [opening] = useState(
    () =>
      episode && {
        episode: episode.episodeId,
        remux: source.container === 'remux',
        prepare: source.manual ? undefined : source.prepareEpisode,
        originals: source.originalAudio ?? [],
        picked: source.manual ? undefined : player.pickedQuality,
        ceiling: player.ceiling,
      },
  )
  const { segments } = player
  const remux = source.container === 'remux'
  const readerRef = useCallback(
    (media: typeof reader.current) => {
      reader.current = media
      if (!media) return
      const stop = holdsWithNetwork(media)
      const quiet = tellSpareNetwork(media)
      // First: `holdEpisode` lends its loader to the first playlist.
      const unguard = remux ? guardPlaylist(media, segments) : undefined
      const kept = keepSubtitles(media)
      const release = opening && holdEpisode(media, opening)
      // Video.js applies the source prop during render and queues a load
      // even if React discards that render. Only the attached adapter
      // should open the playlist, after its load listeners are installed.
      media.source = playlist
      return () => {
        release?.()
        unguard?.()
        kept()
        quiet()
        stop?.()
        reader.current = null
      }
    },
    [opening, playlist, remux, segments],
  )
  const playlistRef = usePlaylistRef(reader, attach)
  const { converted, proxy } = source
  useStartInVoice(tellVoice, reader, (tracks) =>
    player.playlistVoice(source.fileId, tracks),
  )
  // The same object while the file is: the element's ref depends on it.
  const others = useMemo(() => ({ converted, proxy }), [converted, proxy])
  const committed = useCommittedSource(
    source.url,
    attach,
    source.fileId,
    player.cacheScope,
    Boolean(source.local && !source.file),
    // A container or an audio the browser may not open (#2764), or a link
    // whose first track may not be hers (#2879).
    // The browser alone plays one known to be in her language (#3315).
    (source.container === 'direct' || source.converted) &&
      !source.selfSufficient
      ? player.fileStart
      : undefined,
    others,
    player.note,
    Boolean(source.converted || source.selfSufficient),
    source.nativePlayback,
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
    ref: hls ? playlistRef : committed,
    fallback: null,
  }
  const props = preview
    ? {
        ...media,
        preload: 'auto' as const,
        onLoadedMetadata: (event: { currentTarget: HTMLVideoElement }) =>
          player.placed(event.currentTarget),
        onCanPlay: (event: { currentTarget: HTMLVideoElement }) =>
          preview.check(event.currentTarget),
        onError: ({
          currentTarget: video,
        }: {
          currentTarget: HTMLVideoElement
        }) => preview.check(video.error ? video : undefined),
      }
    : {
        ...media,
        onLoadedMetadata: ({
          currentTarget: video,
        }: {
          currentTarget: HTMLVideoElement
        }) => player.loaded(video, video.currentTime),
        onDurationChange: (event: { currentTarget: HTMLVideoElement }) =>
          player.durationChanged(event.currentTarget),
        onResize: ({ currentTarget }: { currentTarget: HTMLVideoElement }) =>
          player.resized(currentTarget),
        onTimeUpdate: ({
          currentTarget,
        }: {
          currentTarget: HTMLVideoElement
        }) => {
          player.track(currentTarget)
        },
        onPlay: (event: { currentTarget: HTMLVideoElement }) =>
          player.started(event.currentTarget),
        onPlaying: begins(player),
        onPause: (event: { currentTarget: HTMLVideoElement }) =>
          player.save(event.currentTarget),
        onSeeked: (event: { currentTarget: HTMLVideoElement }) =>
          player.seeked(event.currentTarget),
        onEnded: (event: { currentTarget: HTMLVideoElement }) =>
          player.end(event.currentTarget),
        onSeeking: (event: { currentTarget: HTMLVideoElement }) =>
          player.seeking(event.currentTarget),
        onError: ({ currentTarget }: { currentTarget: HTMLVideoElement }) => {
          void player.mediaFailed(currentTarget, source.next)
        },
      }
  return hls ? (
    <Suspense fallback={null}>
      <HlsJsVideo {...props} mediaRef={readerRef} />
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
  fileStart: ((file?: string) => ReturnType<FileStart>) | undefined,
  others: OtherReaders,
  note: PlayerControls['note'],
  unreadable: boolean,
  nativePlayback?: string,
) {
  return useCallback(
    (video: HTMLVideoElement | null) => {
      const attached = attach(video)
      if (!video) return attached
      const file = { url, fileId, scope, torrent, unreadable, note }
      if (nativePlayback && !fileStart) {
        // Only this element uses the playback view. A failed local read
        // gets one retry on the original before normal source recovery.
        const fallback = (event: Event) => {
          if (video.src !== nativePlayback) return
          event.stopImmediatePropagation()
          note({
            step: 'link',
            reason: 'motor_read',
            status: video.error?.code,
          })
          video.removeAttribute('crossorigin')
          changeStream(video, url)
        }
        video.addEventListener('error', fallback, true)
        if (!video.hasAttribute('src')) {
          video.crossOrigin = 'anonymous'
          video.src = nativePlayback
        }
        return () => {
          video.removeEventListener('error', fallback, true)
          attached?.()
        }
      }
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
        : afterWorker(file, () =>
            startFile(video, url, () => fileStart(fileId), others),
          )
      return () => {
        stop?.()
        attached?.()
        leaveStart(video)
      }
    },
    [
      attach,
      url,
      fileId,
      scope,
      torrent,
      fileStart,
      others,
      note,
      unreadable,
      nativePlayback,
    ],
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
  if (video.error) void player.mediaFailed(video, next)
  else if (video.readyState >= HTMLMediaElement.HAVE_METADATA)
    player.loaded(video)
}

/** The rendered element, handed to the player as it enters the page. */
function useVideo(player: PlayerControls, source: Source) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)
  const { attach } = player
  // A promoted preview already has metadata. Its previous render still
  // belongs to the old play, so catch up with the newly committed player.
  const attached = useRef<HTMLVideoElement | null>(null)
  useLayoutEffect(() => {
    const element = attached.current
    attached.current = null
    if (element) catchUp(element, player, source.next)
  })
  const ref = useCallback(
    (element: HTMLVideoElement | null) => {
      setVideo(element)
      attached.current = element
      return attach(element)
    },
    [attach],
  )
  return { video, ref }
}

/** The loading step until the first frame; after it, a stall is the
 * buffering spinner's. */
function useLoading(video: HTMLVideoElement | null) {
  const [step, setStep] = useState<string | null>('Conectando')
  useEffect(
    () =>
      video ? watchLoading(video, setStep, () => drawingOf(video)) : undefined,
    [video],
  )
  return { step, drawing: useDrawing(video) }
}

/** A drawn film begins with its first frame. The element, which has the sound
 * alone, says it plays before that, and does not say it again. */
function useDrawnStart(
  video: HTMLVideoElement | null,
  drawing: Drawing | undefined,
  recovered: () => void,
) {
  const state = drawing?.state
  const before = useRef(state)
  const drawn = useEffectEvent(() => {
    if (video && !video.paused) recovered()
  })
  useEffect(() => {
    if (before.current === 'starting' && state === 'showing') drawn()
    before.current = state
  }, [state])
}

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

const bufferingClass =
  'pointer-events-none absolute inset-0 z-10 place-items-center'

/** The spinner over a picture that stands. */
function Buffering({ drawing }: { drawing?: Drawing }) {
  const spinner = (
    <SpinnerIcon className="size-12 motion-safe:animate-spin text-brand" />
  )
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

/** The loading screen until the first frame, then the buffering spinner. */
function Loading({
  status,
  drawing,
  ...props
}: Omit<Parameters<typeof PlayerLoading>[0], 'status'> & {
  drawing?: Drawing
  status: string | null
}) {
  const loading = Boolean(status)
  const { over } = props.wait
  // The wait is over: the next one starts calm again.
  useEffect(() => {
    if (!loading) over()
  }, [loading, over])
  if (status) return <PlayerLoading {...props} status={status} />
  return <Buffering drawing={drawing} />
}

function useEpisodeActions(source: Source, advance: Props['advance']) {
  const next = source.nextEpisode
  const [gapRequest, setGapRequest] = useState(0)
  if (!next || !advance) return { gapRequest }
  const requestNext = () => {
    if (next.missing) setGapRequest((request) => request + 1)
    else advance(next.episode)
  }
  return { gapRequest, requestNext }
}

/** The list under ?, while it is open. */
function useKeyList(video: HTMLVideoElement | null) {
  const store = useMediaStore()
  const showing = useMediaStore((s) => s.subtitlesShowing)
  const drawn = Boolean(useDrawing(video))
  // What had the focus as it opened.
  const [from, setFrom] = useState<HTMLElement>()
  usePlayerKey('list', ({ target, repeat }) => {
    if (repeat || covered()) return
    setFrom(from ? undefined : (target as HTMLElement))
  })
  // The controls stay while it is open, as with a panel.
  useEffect(
    () => (from ? store.requestControlsLock() : undefined),
    [store, from],
  )
  return (
    from && (
      <KeyList
        keys={playerKeys({ float: !drawn, earlier: showing, later: showing })}
        from={from}
        onClose={() => setFrom(undefined)}
      />
    )
  )
}

/** The panel over the film: one the loading screen opened is drawn there
 * until the first frame. */
function useFilmPanel(wait: Wait, opening: boolean) {
  const { leave } = wait
  useEffect(() => leave, [leave])
  const panel = opening && wait.panel?.opening ? undefined : wait.panel
  return { ...usePanel(wait), panel }
}

/** What goes over the picture by the film's time: the skip, and what comes
 * after the episode. */
function TimedOffers({
  source,
  video,
  markers,
  profile,
  ended,
  overlay,
  gapRequest,
  episode,
}: Pick<
  Props,
  'source' | 'markers' | 'profile' | 'ended' | 'overlay' | 'episode'
> &
  Pick<PanelProps, 'video'> & { gapRequest: number }) {
  return (
    <OverPicture
      video={video}
      runtime={episode?.runtime}
      markers={markers ?? source.markers}
      autoSkip={profile.autoSkip}
      ended={ended || gapRequest > 0}
    >
      {overlay && <Fragment key={gapRequest}>{overlay}</Fragment>}
    </OverPicture>
  )
}

type PlaybackControlsProps = Props &
  Pick<
    PanelProps,
    | 'picture'
    | 'video'
    | 'styled'
    | 'look'
    | 'tell'
    | 'toTv'
    | 'toCast'
    | 'embedded'
    | 'way'
  > &
  Pick<SeekFrames, 'kept'> & {
    frame: HTMLElement | null
    /** The loading screen is over the picture, with the panel it opened. */
    opening: boolean
  }

function FilmOpeningRating({
  details,
  episode,
  ratingStart,
  look,
  opening,
  clear,
}: Pick<
  PlaybackControlsProps,
  'details' | 'episode' | 'ratingStart' | 'look' | 'opening'
> & {
  clear: boolean
}) {
  const playing = useMediaStore(
    (s) =>
      s.started &&
      !s.paused &&
      !s.ended &&
      !s.seeking &&
      !s.waiting &&
      !s.isPictureInPicture &&
      s.remotePlaybackState !== 'connected',
  )
  if (episode || !details?.brazilianRating) return null
  return (
    <OpeningRating
      start={ratingStart}
      rating={details.brazilianRating}
      playing={playing && !opening}
      clear={clear}
      high={subtitleHeight(look.appearance.subtitlePosition) > 50}
    />
  )
}

function PlaybackControls(input: PlaybackControlsProps) {
  const { frame, opening, wait, ...props } = input
  const { source, video, details, episode, overlay, advance } = props
  const { gapRequest, requestNext } = useEpisodeActions(source, advance)
  const { panel, open, close, back } = useFilmPanel(wait, opening)
  const [report, setReport] = useState<ReactNode>()
  const keyList = useKeyList(video)
  const sheet = useSmallPlayer()
  const held = Boolean(wait.panel ?? keyList)
  const idle = useFade(frame, held)
  return (
    <>
      <FilmOpeningRating
        details={details}
        episode={episode}
        ratingStart={props.ratingStart}
        look={props.look}
        opening={opening}
        clear={idle && !report}
      />
      <Chrome
        idle={idle}
        panel={held}
        covered={Boolean(keyList) || (Boolean(wait.panel) && !sheet)}
        opening={opening}
        // A remuxed file's frames come from the file, not the playlist.
        frames={{ video, src: source.file ?? source.url, kept: props.kept }}
        details={details}
        episode={episode}
        next={requestNext}
        quality={qualityNow(props.player, source)}
        voice={pickNow(props.player, 'voice')}
        open={open}
        leave={props.player.leave}
      />
      <DelayKeys delay={props.player.subtitleDelay} tell={props.tell} />
      <TimedOffers
        {...props}
        overlay={panel?.kind !== 'episodes' && overlay}
        gapRequest={gapRequest}
      />
      {panel && (
        <PanelBack value={back}>
          <Panel
            kind={panel.kind}
            {...props}
            wait={wait}
            onClose={close}
            report={setReport}
          />
        </PanelBack>
      )}
      {keyList}
      {report}
    </>
  )
}

// During preload only the media resource is connected. Promotion changes
// the ref, letting useVideo catch up with metadata on that same element.
function preload() {
  return undefined
}

/** What the loading screen says, or null under the film. A source swapped on
 * its own, or a start over that saves nothing, is said before the step
 * (#2092). */
function loadingStatus(
  { selectedSource, recovering }: PlayerControls,
  { note }: Source,
  step: string | null,
) {
  if (!selectedSource && recovering) return recovering
  return step && note ? note + ' · ' + step : step
}

/** The TVs with Finder open, by the list over the film, and Finder's own
 * receiver, which that list offers too (#4937). */
function useTvs(given: Handing) {
  const {
    dialog: castDialog,
    device: castDevice,
    ...toCast
  } = useCastToTv(given)
  const { dialog, busy, ...toTv } = useHandToTv({
    ...given,
    cast: {
      offered: toCast.own && castDevice,
      start: () => toCast.start(() => undefined),
    },
  })
  // The list over the film outlives Opções, and so does the way to cast.
  const { look } = toCast
  useEffect(() => (busy ? look() : undefined), [busy, look])
  return {
    toTv,
    toCast,
    dialogs: (
      <>
        {dialog}
        {castDialog}
      </>
    ),
  }
}

function Skin(
  props: Props & StyledChoice & { wait: Wait } & Pick<SeekFrames, 'kept'>,
) {
  const picture = usePicture(props.film)
  const { source, player, details } = props
  const preview = player.replacement?.source === source
  const { video, ref } = useVideo(player, source)
  const [frame, setFrame] = useState<HTMLElement | null>(null)
  const styled = useStyledChoice(
    props,
    video,
    source,
    props.profile,
    player.styledChosen,
  )
  const language = styled.styled[styled.chosen ?? -1]?.language
  const look = useLook(props)
  const asking = askingOver(player.askedFirst, {
    preview,
    frame,
    backdrop: details?.backdrop,
  })
  const { step, drawing } = useLoading(video)
  const status = loadingStatus(player, source, step)
  useDrawnStart(video, drawing, player.recovered)
  const notice = useSwitchNotice(source, {
    loading: Boolean(preview || status),
    pick: preview ? undefined : player.pick,
    subtitle: player.subtitleSync.notice,
  })
  useLateSubtitle(video, notice.tell)
  const { toTv, toCast, dialogs } = useTvs({ ...props, tell: notice.tell })
  const embedded = useEmbeddedAudio(
    preview ? null : video,
    source,
    notice.tell,
    player.tracksRead,
  )
  const way = useLanguageWay(player, embedded)
  const line = useLanguageLine(frame, {
    way,
    seen: player.languageLine,
    waits: Boolean(preview || status || notice.text),
  })
  useEffect(() => {
    if (!preview) reveal(frame)
  }, [frame, preview])
  return (
    <I18nProvider locale="pt-BR" translations={ptBR}>
      <Player>
        <Container
          ref={setFrame}
          onKeyDownCapture={leaveToBrowser}
          hidden={preview}
          data-player={preview ? undefined : true}
          data-theme="dark"
          className={asking.frameClass}
        >
          <Media
            key={props.episode?.episodeId}
            {...props}
            picture={picture.value}
            styledLanguage={language}
            attach={preview ? preload : ref}
          />
          {drawing && <DrawnCanvas drawing={drawing} picture={picture.value} />}
          {asking.notice}
          {!preview && <RefusedSwitch>{props.refused}</RefusedSwitch>}
          {asking.controls && (
            <>
              <Subtitles
                video={video}
                frame={frame}
                subtitle={styled.styled[styled.chosen ?? -1]}
                failed={player.styledFailed}
                delay={player.subtitleDelay.value}
                look={look}
              />
              {!toCast.own && <GoogleCast />}
              <Loading
                player={player}
                wait={props.wait}
                drawing={drawing}
                episode={props.episode}
                local={Boolean(source.local)}
                status={status}
                details={details}
              />
              <PlaybackControls
                picture={picture}
                {...props}
                opening={Boolean(status)}
                frame={frame}
                video={video}
                styled={styled}
                look={look}
                tell={notice.tell}
                toTv={toTv}
                toCast={toCast}
                embedded={embedded}
                way={way}
              />
              {/* The loading screen has its own. */}
              {!status && <SwitchNotice text={notice.text} />}
              {line.over}
              <Shortcuts floats={!drawing} />
              <StatusAnnouncer />
            </>
          )}
        </Container>
        {line.under}
        {/* Out of the player, which hears every tap inside it and would play the
            film. */}
        {dialogs}
      </Player>
    </I18nProvider>
  )
}

const NOTICE_MS = 4000
/** One of two sentences, which says where to go. */
const LONG_MS = 8000

/** What the notice says of the source that took over: made by her, or by the
 * player when the last one did not open or stopped. */
const sourceNotice = (source: Source) =>
  [source.otherQuality, source.missed].filter(Boolean).join(' ') ||
  source.told ||
  switchNotice({
    kind: 'source',
    label: playingSourceLabel(source),
    // Why the play left the last one by itself (#2052, #2092, #3721).
    previous: source.previous,
  })

/** The short notice of a switch (#2097): the pick under way, for as long as it
 * is (#3914), and how it ended; which source took over; or the audio or the
 * subtitle she chose. It waits for the picture, then stays a few seconds. */
function useSwitchNotice(
  source: Source,
  {
    loading,
    pick,
    subtitle,
  }: {
    loading: boolean
    pick: PlayerControls['pick']
    subtitle: PlayerControls['subtitleSync']['notice']
  },
) {
  const key = playedFile(source)
  const [seen, setSeen] = useState(key)
  // Each source mounts the player anew:
  // the source says whether it came by a switch.
  const [said, say] = useState<Announced>(() =>
    cameBySwitch(source) ? { source: true } : null,
  )
  if (seen !== key) {
    setSeen(key)
    say({ source: true })
  }
  const told = pick?.told
  const [heard, setHeard] = useState(told)
  if (heard !== told) {
    setHeard(told)
    if (told) say(told.changing ? null : { text: told.notice })
  }
  const [toldOf, setToldOf] = useState(subtitle)
  if (toldOf !== subtitle) {
    setToldOf(subtitle)
    if (subtitle) say({ ...subtitle, long: true })
  }
  useEffect(() => {
    if (!said || loading) return
    const long = 'long' in said && said.long
    const timer = setTimeout(() => say(null), long ? LONG_MS : NOTICE_MS)
    return () => clearTimeout(timer)
  }, [said, loading])
  const tell = useCallback((text: string) => say({ text }), [])
  return { text: loading ? null : saidNow(said, source, told), tell }
}

/** Says that the subtitle that is on has no text yet for what plays (#5982). */
function useLateSubtitle(
  video: HTMLVideoElement | null,
  tell: PanelProps['tell'],
) {
  useEffect(() => {
    const late = () => tell('A legenda ainda está carregando')
    video?.addEventListener(SUBTITLE_LATE, late)
    return () => video?.removeEventListener(SUBTITLE_LATE, late)
  }, [video, tell])
}

/** A list fetched again moves the file's number, not the file. */
const playedFile = ({ fileId, next, url }: Source) =>
  (fileId ?? next) + ' ' + url

type Announced = { source: true } | { text: string; long?: true } | null

/** The last thing said, for as long as it stays, comes before the pick under
 * way. */
function saidNow(
  said: Announced,
  source: Source,
  told: NonNullable<PlayerControls['pick']>['told'] | undefined,
) {
  if (said) return 'source' in said ? sourceNotice(source) : said.text
  return told?.changing ? told.notice : null
}

/** This play came by a switch, which the notice says as it opens. */
const cameBySwitch = (source: Source) =>
  Boolean(
    source.previous || source.chosen || source.missed || source.otherQuality,
  )

/** The place of a notice over the picture: under the top bar, or in it on the
 * small player, whose bar has room. */
function useNoticePlace() {
  const small = useSmallPlayer()
  return {
    style: small ? { insetInline: '4rem' } : undefined,
    look: 'rounded-sm bg-canvas/85 px-2 text-center text-caption text-fg @lg:px-3 @lg:py-2 @lg:text-body-m',
    place:
      'absolute inset-x-2 m-auto size-fit ' +
      (small ? 'top-3 group-has-[[data-skip]]/player:top-14' : 'top-14'),
  }
}

/** A screen reader hears what enters a region it knows, so the region is there
 * before its first text. */
function SwitchNotice({ text }: { text: string | null }) {
  const { style, place, look } = useNoticePlace()
  const [known, setKnown] = useState(false)
  useEffect(() => {
    const frame = requestAnimationFrame(() => setKnown(true))
    return () => cancelAnimationFrame(frame)
  }, [])
  return (
    <div
      data-switch-notice
      role="status"
      data-notice
      style={style}
      className={place + ' pointer-events-none z-30'}
    >
      {known && text && <p className={look + ' line-clamp-2'}>{text}</p>}
    </div>
  )
}

/** The change of source that failed, in the same place, with its way on. It
 * shows over a loading screen too. */
function RefusedSwitch({ children }: { children?: ReactNode }) {
  const { style, place, look } = useNoticePlace()
  return (
    children && (
      <div
        data-refused
        style={style}
        className={place + ' ' + look + ' z-40 py-2'}
      >
        {children}
      </div>
    )
  )
}

/** The Aparência da legenda of this player: the profile's, then what
 * Legenda chooses, each choice saved in order. */
function useLook({
  profile,
  onAppearance,
}: Props): Look & { previewing: boolean } {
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

/** The film's own size; with no picture yet, the element's. */
function filmSize(frame: HTMLElement, video: HTMLVideoElement) {
  if (video.videoWidth)
    return { width: video.videoWidth, height: video.videoHeight }
  // A picture the page draws is not in the element (#3159).
  const drawn = frame.querySelector<HTMLCanvasElement>('[data-drawn] canvas')
  if (drawn) return { width: drawn.width, height: drawn.height }
  return { width: video.clientWidth, height: video.clientHeight }
}

/** Where the film is in the player's frame, whole inside its element: how far
 * it is from each edge, and how much smaller than in the whole frame. */
function filmRoom(frame: HTMLElement): CueRoom['film'] {
  const video = frame.querySelector('video')
  if (!video?.clientWidth || !video.clientHeight) return undefined
  const { clientWidth, clientHeight } = video
  const { width, height } = filmSize(frame, video)
  const scaleIn = (box: HTMLElement) =>
    Math.min(box.clientWidth / width, box.clientHeight / height)
  const scale = scaleIn(video)
  const side = (clientWidth - width * scale) / 2
  const above = (clientHeight - height * scale) / 2
  return {
    left: side,
    right: frame.clientWidth - clientWidth + side,
    top: above,
    bottom: above,
    part: scale / scaleIn(frame),
  }
}

/** The listeners behind useControlsRoom; returns their cleanup. */
function watchControls(frame: HTMLElement, setRoom: (room: CueRoom) => void) {
  const shown = (part: string) => {
    const bar = frame.querySelector(`[data-controls-${part}]`)
    const content = bar?.closest('[data-visible]')
    return content && !content.hasAttribute('data-idle')
      ? bar?.getBoundingClientRect()
      : undefined
  }
  // At the side, the lines stay inside the smaller film (#3647); a window on
  // the picture's right has them center on the rest; and under the picture, on
  // an upright phone, the panel takes its foot (#3183).
  const panel = (): Partial<CueRoom> => {
    const dialog = frame.querySelector<HTMLElement>(':scope > dialog[open]')
    if (!dialog) return {}
    const { shape } = dialog.dataset
    if (shape === 'side') return { film: filmRoom(frame) }
    const box = dialog.getBoundingClientRect()
    if (shape === 'foot') return { foot: box.height }
    const { left, right, width } = frame.getBoundingClientRect()
    return box.left - left > width * 0.4 ? { right: right - box.left } : {}
  }
  const measure = () => {
    const bottom = shown('bottom')
    const middle = shown('middle')
    setRoom({
      bottom: bottom?.height ?? 0,
      top: shown('top')?.height ?? 0,
      ...panel(),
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
    attributeFilter: ['data-visible', 'data-idle', 'data-shape'],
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
  failed,
  delay,
  look,
}: {
  video: HTMLVideoElement | null
  frame: HTMLElement | null
  subtitle?: StyledSubtitle
  failed: PlayerControls['styledFailed']
  delay: number
  look: ReturnType<typeof useLook>
}) {
  const room = useControlsRoom(frame)
  const { appearance, previewing } = look
  const drawn = Boolean(useDrawing(video))
  if (video && subtitle)
    return (
      <Suspense fallback={null}>
        <StyledSubtitles
          key={subtitle.url + drawn}
          failed={failed}
          video={video}
          subtitle={subtitle}
          delay={delay}
          appearance={appearance}
          room={room}
        />
      </Suspense>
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
  const [ratingStart] = useState(ratingAtStart)
  const { source } = props
  const kept = useKeptThumbnails(props.player.cacheScope)
  const [track, select] = useState<StyledSubtitle | null>()
  // "Desligada" on the loading screen holds for the styled ones too (#3466).
  const manual =
    track ?? (props.player.viewing.subtitles === null ? null : track)
  if (source) {
    const replacement = props.player.replacement
    return (replacement ? [source, replacement.source] : [source]).map(
      (item) => (
        <Skin
          ratingStart={ratingStart}
          manual={manual}
          select={select}
          kept={kept}
          key={item.fileId ?? item.next}
          {...props}
          source={item}
        />
      ),
    )
  }
  return <Searching {...props} />
}
