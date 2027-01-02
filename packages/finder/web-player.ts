import {
  AIRED_WAIT_MS,
  type AirDate,
  airedByNow,
  asksAirDate,
  type AtTheEnd,
} from './dates.ts'
import type { FailureCode } from '@filmes/engine/failure-codes'
import type { LastAired, NotAired } from './not-aired.ts'
import {
  PlaybackLifecycle,
  SubtitleRecovery,
  ProgressOwner,
  samePoint,
  pastCredits,
  eligibleChallenger,
  outputResolution,
  keepsLanguage,
  opensBeside,
  guessedFirst,
  preferred,
  speaks,
  subtitleTrack,
  unnamedTrack,
  VOICE_LEAVES,
} from './playback-lifecycle'
import { dialogueOf, isAside } from './audio-role'
import {
  isEnough,
  playbackAttempt,
  PROBE_LIMIT,
  hearsGesture,
  type Hold,
  secondsHeld,
} from './playback-attempt'
import { neededHeight } from './start-rule'
import { measure } from './playback-start-guard'
import {
  deliveryOf,
  firstFragmentAt,
  awaitsSegment,
  episodeLength,
  episodeSeconds,
  holdReading,
  lookAt,
  readsAlone,
} from './media-reading'
import { continuesPlaying } from './aligned-playback'
import { MOVES_KEEPS_MS, networkStep, PlayNetwork } from './network-speed'
import {
  handoffVoice,
  type ReadAlignment,
  PreviewError,
  SlowChange,
  SlowFiles,
  TooLate,
  TooSlow,
  WrongLength,
  WrongVoice,
  comparisonsAllowed,
} from './slow-change'
import {
  CHANGES,
  type FilmLook,
  lastsOther,
  nextDown,
  ofQuality,
  PLENTY_MS,
} from './slow-file'
import { switchNotice } from './play-labels'
import { siteFetch } from './web-profile'
import {
  playbackTrace,
  type ResolverAttempt,
  type ResolverTrace,
} from './playback-trace'
import {
  describePlaying,
  kindOf,
  reportFailure,
  reportsLeave,
  type Failure as PlayFailure,
  type FailureFile,
  type FailureStep,
  type PickEnding,
} from './failure-report'
import { missedOf, missedWatch } from './missed-preference.ts'
import { watchStutter } from './stutter-watch.ts'
import { NOT_HERE } from './from-tv'
import { testLink } from './link-test'
import { STREAM_CHANGES, watchPlay } from './play-watch'
import type { Intent } from './playback-start-gather'
import {
  isMovedByItself,
  movesByItself,
  watchFirstMotion,
} from './playback-start-watch'
import { noteStart, startClock, takeStart, tapTime } from './start-intent'
import { webStarts, whyFailed } from './web-start'
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  appLink,
  continuationLink,
  tvLinkInApp,
  continuationPlace,
  finderLinks,
  playbackLinks,
  type PlayerLink,
  playbackTarget,
  type PlaybackResume,
} from './handoff'
import type { Profile } from './client'
import {
  acceptsAudio,
  mayFallBack,
  audioList,
  audioOrder,
  onlyAudio,
  onlyOriginal,
  spokenAudio,
  withAudioFirst,
} from './language-lists'
import { recordingsLeft } from './cinema-recording'
import type { playerEpisodes } from './player-options'
import {
  sourceLabel,
  type SourceDetail,
  type TorrentReason,
} from './source-details'
import {
  heldUntil,
  LEFT_HOUSEHOLD,
  POSITION_FAILURE,
  isResolverCode,
  RECOVERY_MESSAGES,
  recoveryKind,
  unnamedFailure,
  RESOLVER_TIMEOUT_MS,
  resolverRecovery,
  leaving,
  leftSource,
  NO_CHANGE,
  switchedNote,
  type LeftSource,
  attemptNote,
  JUMP_MS,
  EPISODE_METADATA_MS,
  QUIET_MS,
  languageNote,
  missedNote,
  watchStalls,
  type RecoveryAction,
} from './playback-recovery'
import {
  conversionAttempt,
  type ConversionProbe,
  type ConversionFailures,
  convertedQuality,
  converterRests,
  converterWorked,
  type Conversion,
  type ConvertedFile,
} from './converted-file'
import {
  checkedFile,
  checkNow,
  useOpenedCheck,
  usePlayingCheck,
  type CheckAnswer,
  type TitleCheck,
} from './background-check'
import { useAskFirst, type LanguageChoice } from './ask-first'
import type { AskedLanguage, OfferedLanguage } from './ask-language'
import {
  extensionVersion,
  neutralLink,
  offersExtension,
  readsEveryLink,
  rememberUnreadLinks,
} from './extension'
import { linkCapabilities } from './native-containers'
import { convertedPictures } from './picture-conversion'
import {
  isOfReader,
  readerFailure,
  type LeftFile,
  type ReaderFailure,
} from './left-file'
import { decodedCodecs } from './decoded-codecs'
import { browserStorage, readMaxQuality } from './settings'
import {
  forgetLink,
  keepBetter,
  keepLink,
  mayMove,
  resumeLink,
  type KeptSource,
} from './kept-links'
import { keepQuality, keptQuality } from './kept-quality'
import {
  setAside as keepLacking,
  filesOf,
  setAsideFor,
  setAsideForAll,
  setAsideWith,
  lacksAudio,
  listFiles,
  mayHaveMore,
  otherLength,
  type FileTracks,
} from './set-aside-files'
import { forgetFiles } from './forget-links'
import {
  fallbackTiers,
  namesNone,
  replacesFilm,
  wellKnown,
  qualityHas,
  qualityNotice,
} from './quality-list'
import { lostMedia, NO_COPIES, TriedCopies } from './quality-proof'
import {
  PICK_FILE_LIMIT_MS,
  PICK_LIMIT_MS,
  PickRecovery,
  RestrictedFiles,
  pickQueue,
  choiceAfter,
  matchesPick,
  matchesQuality,
  pictureHeight,
  pickClock,
  pickTold,
  type PickStage,
  type PickTold,
  type PlayerPick,
} from './player-pick'
import {
  Looks,
  type AfterLook,
  type Press,
  type WaitFor,
} from './preparation-wait'
import {
  LOOK_MS,
  preparingNote,
  UNKNOWN_PREPARATION,
  type Preparing,
} from './preparation-words'
import { browserTimers, Exhausted, raceSources } from './source-race'
import {
  CHECKED_BESIDE,
  searchLanguage,
  type LanguageOffer,
  type LanguageSearch,
} from './language-search'
import {
  browserContext,
  deliveryMeasurement,
  deliveryOutcome,
  type DeliveryPath,
  type DeliveryResult,
  onWifi,
  holdsTwo,
  isMetered,
  mayOpenBeside,
  outcomeAttempt,
  playTimer,
  slowStartMs,
  type OutcomeAttempt,
  type PlayEnd,
  watchConnection,
} from './playback-outcome'
import {
  closeLocal,
  findLocalService,
  knownLocalService,
  metLocalService,
  motorInstallers,
  openLocal,
  nativeMatroska,
  prepareEpisode,
  rememberedRemux,
  rememberRemux,
  rememberLocalService,
  torrentSpeeds,
  audioFingerprint,
  TorrentUnavailable,
  type LocalService,
  type LocalSource,
  type LocalTorrent,
} from './local-service'
import {
  browserTorrents,
  openBrowserTorrent,
  type BrowserTorrent,
  type TorrentObservation,
} from './browser-torrent'
import {
  chooseSubtitle,
  signs,
  languageName,
  namesLanguage,
  languageBase as language,
  externalLabel,
  fileHash,
  type FileEnds,
  sourceHash,
  type ExternalSubtitle,
  type SubtitleCandidate,
} from './subtitles'
export { delayLabel, NUDGE_STEP, steppedDelay } from './subtitle-delay'
export {
  useKeptThumbnails,
  useSeekThumbnails,
  spares,
  type KeptThumbnails,
} from './seek-thumbnails'
export {
  languageName,
  subtitleCredit,
  subtitleSections,
  type ListedTrack,
} from './subtitles'
import { applyDelay, steppedDelay, subtitleDelayKey } from './subtitle-delay'
import { keepUndone, undoneIn, undoneKey } from './undone-subtitles'
import {
  ownFile,
  subtitleFor,
  useSpeechSync,
  type SpeechReader,
  type SpeechStatus,
} from './speech-sync'
import { pause, readLocally } from './local-reading'
import { spares } from './seek-thumbnails'
import { unheardOn, voicePlayback, whenVoicePlays } from './unheard-voices'

export type { SpeechReader } from './speech-sync'

type PlaybackProfile = Profile['playbackProfile']

// HTMLMediaElement.audioTracks is optional in browsers. Leave native
// selection alone when the file or browser exposes no matching language.
type Audio = {
  id?: string
  kind?: string
  language: string
  label?: string
  enabled: boolean
}
type Tracks = ArrayLike<Audio> & EventTarget

/** The audio playing: the browser's track, or else the language the server
 * says the source has, when it has only one. */
function spokenLanguage(audio: Tracks | undefined, hint?: string | null) {
  const active = audio && Array.from(audio).find((t) => t.enabled)
  return (
    language(active?.language ?? '') ||
    ((audio?.length ?? 0) <= 1 ? hint : null)
  )
}

function hideSubtitles(
  audio: Tracks | undefined,
  profile: PlaybackProfile,
  hint?: string | null,
) {
  const spoken = spokenLanguage(audio, hint)
  return (
    profile.subtitlesOnlyWhenAudioDiffers &&
    spoken &&
    language(spoken) === language(profile.subtitleLanguage)
  )
}

type Selection = {
  /** The voice this play goes by. */
  audio?: string
  /** The one she picked by hand, in this play or before: the only one that the
   * next play starts from. Any other voice was the player's choice, and it
   * chooses again (#6130). */
  hers?: string
  /** Last confirmed dialogue, kept apart from a request still opening. */
  confirmed?: string
  /** What plays is a commentary she picked: `hers` is as it was before it. */
  aside?: boolean
  /** The very track she picked, for when the same file opens again. */
  exact?: { file?: string; at: number; language: string; label?: string }
  /** What she had picked before `hers`, for when that one does not play. */
  earlier?: Pick<Selection, 'hers' | 'audio' | 'recalled' | 'exact' | 'aside'>
  /** The track that was on when somebody last looked. */
  on?: Audio
  file?: string
  subtitles?: string | null
  /** Undefined until a native choice, null when she turned subtitles off. */
  manual?: TextTrack | null
  /** The server's file of that one, which the next source may list too. */
  manualFile?: string
  lastShown?: TextTrack | null
  /** The one the player put in the place of another of its language (#5462). */
  instead?: TextTrack
  insteadFile?: string
  /** The source's one audio language, when the server knows it. */
  hint?: string | null
  /** The languages the source says it has, when nobody guessed them. */
  promised?: readonly string[]
  /** The audio of her last play of the title, until this one says its own. */
  recalled?: string
  /** The title's original languages, when the server knows them (#2702). */
  original?: string[]
  /** What its country speaks, when nobody knows them (#6130). */
  guessed?: string[]
  /** She chose this file, or its language, by hand (#2705). */
  picked?: boolean
  /** The request that opened this file, if she chose a voice instead of a file. */
  pickedVoice?: string
  /** She chose this very file (#4323). */
  byHand?: boolean
  /** The file she chose, while another plays in its place: the one that the next
   * play starts from (#6253). */
  standsFor?: string
}

/** What she picked while the title opened (#3466), ahead of the profile's and
 * for this viewing alone. */
type Picked = { audio?: string; subtitles?: string | null }

const withAudio = (
  profile: PlaybackProfile,
  audio: string | undefined,
): PlaybackProfile => (audio ? withAudioFirst(profile, audio) : profile)

/** Her subtitle whatever the audio, and the profile's after it. */
function withSubtitles(
  profile: PlaybackProfile,
  code: string | null | undefined,
): PlaybackProfile {
  if (!code) return profile
  const { subtitleLanguage, subtitleFallbacks } = profile
  const others = new Set([subtitleLanguage, ...subtitleFallbacks])
  others.delete(code)
  return {
    ...profile,
    animeAudio: undefined,
    subtitleLanguage: code,
    subtitleFallbacks: [...others],
    subtitlesOnlyWhenAudioDiffers: false,
  }
}

function subtitleTracks(text: TextTrackList) {
  return Array.from(text).filter(
    (t) => t.kind === 'subtitles' || t.kind === 'captions',
  )
}

function showing(tracks: TextTrack[]) {
  return tracks.find((t) => t.mode === 'showing') ?? null
}

// The last play's file and tracks; its link is in kept-links.ts, and no
// credential survives a play. Preferences invalidate the hint when the
// profile or the device quality changes.
function titleScope({
  household,
  person,
  film,
  episode,
  shared,
}: FilmPlayerProps) {
  return {
    household,
    person,
    film,
    episodeId: episode?.episodeId,
    viewers: shared?.viewers.map((v) => v.person),
  }
}

// Keep both persisted key formats. Only playback belongs to a session.
function playScope(props: FilmPlayerProps) {
  const { household, person, film, episodeId, viewers } = titleScope(props)
  return [household, person, film, episodeId, props.shared?.session, viewers]
}

/** What a file belongs to, whoever watches. */
const titleOf = ({ film, episode }: FilmPlayerProps) =>
  episode?.episodeId ?? film

function cacheScope(props: FilmPlayerProps) {
  const { household, person, film, episodeId, viewers } = titleScope(props)
  return JSON.stringify([household, person, viewers, film, episodeId])
}

function playbackKey(props: FilmPlayerProps) {
  const profile = props.historyProfile ?? props.profile
  return (
    'finder:last:' +
    JSON.stringify([
      ...playScope(props),
      profile.preferredAudioLanguage,
      profile.fallbackAudioLanguage,
      profile.subtitleLanguage,
      profile.subtitleFallbacks,
      profile.subtitlesOnlyWhenAudioDiffers,
      profile.maxResolution,
      readMaxQuality(browserStorage()),
      ...listsKey(profile),
    ])
  )
}

/** What the pair in the key leaves out of her lists (#3937): nothing for a
 * profile from before, whose last plays stay known. */
function listsKey(profile: PlaybackProfile) {
  const list = audioList(profile)
  const { onlyAudioLanguages = false, onlySubtitleLanguages = false } = profile
  return list.length === 2 && !onlyAudioLanguages && !onlySubtitleLanguages
    ? []
    : [list, onlyAudioLanguages, onlySubtitleLanguages]
}

function previousPlay(props: FilmPlayerProps): Pick<
  Selection,
  'audio' | 'hers' | 'subtitles' | 'picked' | 'byHand'
> & {
  fileId?: string
} {
  try {
    const data = JSON.parse(
      browserStorage()?.getItem(playbackKey(props)) ?? '{}',
    ) as Record<string, unknown>
    const voice = typeof data.voice === 'string' ? data.voice : undefined
    return {
      fileId:
        typeof data.fileId === 'string' && /^[a-f0-9]{64}$/.test(data.fileId)
          ? data.fileId
          : undefined,
      picked: data.picked === true,
      byHand: data.byHand === true,
      // An older page kept as `audio` whatever played, a dub that stood in for
      // the original too: nobody can tell those from her own.
      audio: voice,
      hers: voice,
      subtitles:
        data.subtitles === null || typeof data.subtitles === 'string'
          ? data.subtitles
          : undefined,
    }
  } catch {
    return {}
  }
}
/** The file she picked by hand in her last play of it. */
function handPicked(props: FilmPlayerProps) {
  const { byHand, fileId } = previousPlay(props)
  return byHand ? fileId : undefined
}
/** Whether the voice `wanted` came: one that did not come plays in no file. */
function voiceCameIn(
  video: HTMLVideoElement,
  { original, aside }: Selection,
  wanted: string,
  /** What the page itself plays of the file, which its label may not say. */
  read?: string,
) {
  if (aside) return false
  // A release label cannot confirm what played. Use the reader or the
  // browser's active dialogue, never an unidentified track or commentary.
  const active = audioOf(video).find((track) => track.enabled)
  const playback = voicePlayback.get(video)
  if (
    active &&
    (isAside(active) ||
      (active.id && playback && String(playback.sounded) !== active.id))
  )
    return false
  const spoken =
    read ?? (active && !isAside(active) ? active.language : undefined)
  if (!spoken || !namesLanguage(spoken)) return false
  if (wanted === 'original')
    return Boolean(original?.some((code) => speaks([spoken], code)))
  return speaks([spoken], wanted)
}
function keepPlay(
  key: string,
  fileId: string | undefined,
  selection: Selection,
  video: HTMLVideoElement,
  /** Its language is not what the next play starts from. */
  alone: boolean,
  /** What the page itself plays of the file, which its label may not say. */
  read?: string,
) {
  if (!fileId || !/^[a-f0-9]{64}$/.test(fileId)) return
  try {
    const { hers, subtitles, picked, byHand, pickedVoice, standsFor } =
      selection
    if (hers && voiceCameIn(video, selection, hers, read))
      selection.confirmed = hers
    browserStorage()?.setItem(
      key,
      JSON.stringify({
        fileId: standsFor ?? fileId,
        voice: alone ? undefined : selection.confirmed,
        subtitles,
        picked:
          (picked &&
            (!pickedVoice ||
              voiceCameIn(video, selection, pickedVoice, read))) ||
          undefined,
        byHand: byHand || undefined,
      }),
    )
  } catch {
    /* Playback also works without browser storage. */
  }
}

/** The speed and the volume of the film: each file has an element of its own,
 * which begins without them. */
type Dials = Pick<HTMLVideoElement, 'playbackRate' | 'volume' | 'muted'>
function keepDials(video: HTMLVideoElement, kept: { current?: Dials }) {
  function set(now: Dials) {
    kept.current = now
    // The one it goes back to when it loads a file.
    video.defaultPlaybackRate = now.playbackRate
  }
  if (kept.current) {
    Object.assign(video, kept.current)
    set(kept.current)
  }
  const changed = () => {
    const { playbackRate, volume, muted } = video
    set({ playbackRate, volume, muted })
  }
  video.addEventListener('ratechange', changed)
  video.addEventListener('volumechange', changed)
  return () => {
    video.removeEventListener('ratechange', changed)
    video.removeEventListener('volumechange', changed)
  }
}

/** The tracks the browser itself lists of the file of `source`; none while the
 * page or the Motor gives the element a stream of its own, which has only the
 * track that plays. */
function nativeTracks(
  video: HTMLVideoElement,
  source: Source,
): FileTracks | undefined {
  const { audioTracks } = video as { audioTracks?: Tracks }
  if (
    !audioTracks?.length ||
    source.container === 'remux' ||
    video.getAttribute('src') !== source.url
  )
    return undefined
  return { tracks: Array.from(audioTracks), duration: video.duration }
}

/** The server's file behind `track`, in whatever time it shows. */
function fileOf(video: HTMLVideoElement, track: TextTrack) {
  const element = Array.from(video.querySelectorAll('track')).find(
    (each) => each.track === track,
  )
  return element && subtitleFiles.get(element)
}

const audioOf = (video: HTMLVideoElement) =>
  Array.from((video as { audioTracks?: Tracks }).audioTracks ?? [])

/** She picked the voice that is on, in `spoken`. */
function rememberVoice(
  video: HTMLVideoElement,
  selection: Selection,
  spoken?: string,
  aside?: boolean,
) {
  const tracks = audioOf(video)
  const on = tracks.find((track) => track.enabled)
  const code = spoken ?? on?.language ?? ''
  // A second tap can overtake the first before any sound comes. Keep the
  // selection that the loader can actually return to.
  const sounded = voicePlayback.get(video)?.sounded
  if (
    on !== selection.on &&
    (sounded === undefined || selection.on?.id === String(sounded))
  ) {
    const { hers, audio, recalled, exact } = selection
    selection.earlier = { hers, audio, recalled, exact, aside: selection.aside }
  }
  selection.on = on
  selection.audio = language(code) ? code : undefined
  // The page may play the voice itself, beside what the browser lists.
  selection.aside =
    aside ?? (on && language(on.language) === language(code) && isAside(on))
  if (!selection.aside) {
    selection.hers = selection.audio
  }
  selection.recalled = undefined
  // The page may play the voice itself, which the browser does not list.
  selection.exact =
    on && language(on.language) === language(code)
      ? {
          file: selection.file,
          at: tracks.indexOf(on),
          language: on.language,
          label: on.label,
        }
      : undefined
}

function rememberTracks(
  video: HTMLVideoElement,
  selection: Selection,
  picked: () => void,
  turnedBack?: (from: Audio) => void,
) {
  const audio = audioOf(video)
  const on = audio.find((track) => track.enabled)
  const before = selection.on
  if (on && on !== before) {
    if (before && audio.includes(before)) {
      // The page left a voice that does not play: that is no pick of hers.
      if (unheardOn(video).has(before.id ?? '')) {
        Object.assign(selection, selection.earlier)
        turnedBack?.(before)
      }
      // The browser has a list of voices of its own, whose picks nobody else tells.
      else {
        rememberVoice(video, selection)
        picked()
      }
    }
    selection.on = on
  }
  const tracks = subtitleTracks(video.textTracks)
  if (!tracks.length) return
  // HLS can enable a second track before a queued change or a source switch.
  // Only an exclusive selection (or Off) identifies a native pick.
  const visible = tracks.filter((track) => track.mode === 'showing')
  if (visible.length > 1) return
  const shown = visible[0] ?? null
  if (shown !== selection.lastShown) {
    selection.manual = shown
    selection.manualFile = shown ? fileOf(video, shown) : undefined
    selection.subtitles = shown?.language ?? null
    selection.lastShown = shown
  }
}

/** The audio she chose, or the one of her last play: that one only while it
 * may still start by itself (#3937). */
const wantedTrack = (
  { audio, recalled, original }: Selection,
  profile: PlaybackProfile,
) =>
  audio && recalled === audio && !acceptsAudio(profile, [audio], original)
    ? undefined
    : audio

/** Whether nothing says which voice is the original she asks for. With "Só
 * estes" on, only a language of hers may start. */
const originalUnknown = (
  profile: PlaybackProfile,
  original?: readonly string[],
) =>
  audioList(profile)[0] === 'original' &&
  !original?.length &&
  !profile.onlyAudioLanguages

type Voice = {
  kind?: string
  language: string
  label?: string
  /** Nothing on this computer decodes it (#6109). */
  unheard?: boolean
}

/** The very voice she picked in this file. By its place, for two may say the same
 * of themselves; a list in another order has it by what it says. */
function exactVoice<T extends Voice>(
  tracks: readonly T[],
  { exact, file }: Selection,
) {
  if (!exact || exact.file !== file) return undefined
  const is = (track?: Voice) =>
    track?.language === exact.language && track.label === exact.label
  return is(tracks[exact.at]) ? tracks[exact.at] : tracks.find(is)
}

/** The voice a file starts in, of those it lists; undefined when none is hers.
 * Nobody knows the original of some titles: the voice of its country passes for
 * it, and then the main one. Only one that `plays` here. */
function startingVoice<T extends Voice>(
  listed: readonly T[],
  selection: Selection,
  profile: PlaybackProfile,
  plays: (voice: T) => boolean = () => true,
) {
  // Of two voices of a language, the file's main one goes first.
  const turn = ({ kind }: Voice) => (kind === 'main' ? 0 : 1)
  // A commentary is no voice of the film, though the others do not play here.
  const tracks = dialogueOf(listed)
    .filter(plays)
    .sort((a, b) => turn(a) - turn(b))
  const exact = exactVoice(listed, selection)
  const { original, guessed = [], promised } = selection
  const speaking = (code: string) =>
    preferred(tracks, code) ?? unnamedTrack(tracks, code, promised)
  const wanted = wantedTrack(selection, profile)
  const main = tracks.find((track) => track.kind === 'main')
  const guess = () =>
    guessedFirst(guessed, main?.language).map(speaking).find(Boolean) ?? main
  return (
    (exact && plays(exact) && exact) ||
    (wanted && speaking(wanted)) ||
    (originalUnknown(profile, original) && guess()) ||
    audioOrder(audioList(profile), original).map(speaking).find(Boolean)
  )
}

function showOnly(video: HTMLVideoElement, track: TextTrack) {
  for (const other of subtitleTracks(video.textTracks))
    other.mode = other === track ? 'showing' : 'disabled'
}

function playbackTracks(
  video: HTMLVideoElement,
  profile: PlaybackProfile,
  selection: Selection,
  /** She picked another voice in the browser's own list. */
  picked: () => void,
  turnedBack: (from: Audio) => void,
) {
  const audio = (video as HTMLVideoElement & { audioTracks?: Tracks })
    .audioTracks
  const text = video.textTracks
  const recovery = new SubtitleRecovery()
  let listed: TextTrack[] = []
  function files() {
    return new Map(
      Array.from(
        video.querySelectorAll('track'),
        (element) =>
          [element.track, subtitleFiles.get(element) ?? element.src] as const,
      ),
    )
  }
  function show(track?: TextTrack) {
    if (!track) return subtitles()
    if (
      selection.subtitles !== undefined ||
      track !== selection.lastShown ||
      track.mode !== 'showing' ||
      !subtitleTracks(text).includes(track)
    )
      return
    if (
      selection.instead === track ||
      (selection.insteadFile && files().get(track) === selection.insteadFile)
    )
      selection.instead = selection.insteadFile = undefined
    if (recovery.reject(files().get(track) || track)) subtitles()
  }
  /** The track of the file `picked` had, in a source that came after it. */
  function sameFile(
    tracks: TextTrack[],
    identities: Map<TextTrack, string>,
    file?: string,
  ) {
    return file && tracks.find((track) => identities.get(track) === file)
  }
  /** The one that took the place of another goes on in place of `found`, also
   * in the next source: there only its lines do, and one that has its time in
   * that source comes first. */
  function goingOn(
    tracks: TextTrack[],
    identities: Map<TextTrack, string>,
    found?: TextTrack,
  ) {
    const { instead, insteadFile, manual } = selection
    if (manual || !found) return
    if (instead && tracks.includes(instead))
      return instead.language === found.language ? instead : undefined
    if (subtitleCandidate(found).origin !== 'imdb' || timedTracks.has(found))
      return
    const next = sameFile(tracks, identities, insteadFile)
    return next && next.language === found.language ? next : undefined
  }
  function subtitles() {
    const tracks = subtitleTracks(text)
    listed = tracks
    const identities = files()
    const { manual, manualFile } = selection
    const choice =
      selection.subtitles == null
        ? selection.subtitles
        : manual && tracks.includes(manual)
          ? manual
          : sameFile(tracks, identities, manualFile) || {
              language: selection.subtitles,
            }
    const found = subtitleTrack(
      choice === undefined
        ? tracks.filter((track) =>
            recovery.allows(identities.get(track) || track),
          )
        : tracks,
      choice,
      spokenLanguage(audio, selection.hint),
      profile,
      (track) => ({
        ...subtitleCandidate(track),
        synced: alignedTracks.has(track),
      }),
    )
    const match = goingOn(tracks, identities, found) ?? found
    for (const track of tracks)
      track.mode = track === match ? 'showing' : 'disabled'
    selection.lastShown = showing(tracks)
  }
  function select() {
    if (audio) {
      const tracks = Array.from(audio)
      const unheard = unheardOn(video)
      const choice = startingVoice(
        tracks,
        selection,
        profile,
        ({ id = '' }) => !unheard.has(id),
      )
      if (choice) for (const track of tracks) track.enabled = track === choice
      selection.on = choice ?? tracks.find((track) => track.enabled)
    }
    subtitles()
  }
  function changed() {
    if (video.readyState && !video.error)
      rememberTracks(video, selection, picked, turnedBack)
  }
  function audioChanged() {
    changed()
    subtitles()
  }
  select()
  video.addEventListener('loadedmetadata', select)
  audio?.addEventListener('addtrack', select)
  audio?.addEventListener('change', audioChanged)
  function textChanged(event: Event) {
    const visible = subtitleTracks(text).filter(
      (track) => track.mode === 'showing',
    )
    // A default can fire change before addtrack. Rank it without turning
    // it into a manual pick, even if the preferred file has yet to arrive.
    if (visible.length > 1 || visible.some((track) => !listed.includes(track)))
      return subtitles()
    // An exclusive pick on a listed track can precede a queued addtrack.
    if (event.type === 'change' || visible.length) changed()
    if (event.type === 'addtrack') subtitles()
  }
  text.addEventListener('addtrack', textChanged)
  text.addEventListener('removetrack', subtitles)
  audio?.addEventListener('removetrack', subtitles)
  text.addEventListener('change', textChanged)
  function detach() {
    video.removeEventListener('loadedmetadata', select)
    audio?.removeEventListener('addtrack', select)
    audio?.removeEventListener('change', audioChanged)
    text.removeEventListener('addtrack', textChanged)
    text.removeEventListener('removetrack', subtitles)
    audio?.removeEventListener('removetrack', subtitles)
    text.removeEventListener('change', textChanged)
  }
  return { detach, subtitles: show }
}

/** How a text track came: the external ones carry the server's match in
 * their id (`finder-hash-0`); the rest are the file's own. */
export function subtitleCandidate(track: {
  id: string
  language: string
  label?: string
}): SubtitleCandidate {
  const origin = /^finder-(hash|imdb|translated)-/.exec(track.id)?.[1]
  return {
    language: track.language,
    origin:
      origin === 'hash' || origin === 'imdb' || origin === 'translated'
        ? origin
        : 'embedded',
    forced: /forced|forçad/i.test(track.label ?? ''),
    label: track.label,
  }
}

/** Retiming a track changes its src but keeps the same underlying file. */
const subtitleFiles = new WeakMap<HTMLTrackElement, string>()
const alignedTracks = new WeakSet<TextTrack>()
/** Those, the ones in a time kept for the file, which is still checked, and the
 * ones she undid. */
const timedTracks = new WeakSet<TextTrack>()

/** Puts the server's subtitles in the element as `<track>`s; the choice
 * above starts the right one when each arrives. */
export function addSubtitles(
  video: HTMLVideoElement,
  subtitles: readonly ExternalSubtitle[],
  /** The ones she wants in the time they came with (#5828). */
  undone: ReadonlySet<string> = new Set(),
  offset = 0,
) {
  const added = subtitles.map((subtitle, index) => {
    const track = document.createElement('track')
    track.id = `finder-${subtitle.match}-${offset + index}`
    track.kind = 'subtitles'
    track.srclang = subtitle.language
    track.label = externalLabel(subtitle)
    const own = subtitle.raw ?? subtitle.url
    const isUndone = undone.has(undoneKey(subtitle))
    track.src = isUndone ? own : subtitle.url
    subtitleFiles.set(track, own)
    // No other is chosen for its time instead of one she undid.
    const aligned = subtitle.synced || isUndone
    if (aligned && track.track) alignedTracks.add(track.track)
    if ((aligned || subtitle.kept) && track.track) timedTracks.add(track.track)
    video.append(track)
    return track
  })
  return () => {
    for (const track of added) track.remove()
  }
}

/** Where the page reads the bytes of `source`: a Real-Debrid link has no
 * file name in it when the extension is what lets the page read it. */
function readAddress({ file, url, converted }: Source) {
  const address = file ?? url
  return converted && extensionVersion() ? neutralLink(address) : address
}

/** The hash of a file, and its two ends when it is a Matroska. */
type Inspected = { file: SubtitleFile; ends?: FileEnds }

async function inspectFile(
  source: Source,
  motor?: () => ReturnType<typeof knownLocalService>,
  signal?: AbortSignal,
): Promise<Inspected> {
  const read: typeof fetch = (input, init) => {
    signal?.throwIfAborted()
    if (!signal) return fetch(input, init)
    return fetch(input, {
      ...init,
      signal: init?.signal ? AbortSignal.any([signal, init.signal]) : signal,
    })
  }
  const service = motor ?? (() => knownLocalService(browserStorage(), read))
  const url = readAddress(source)
  let ends: FileEnds | undefined
  const inspect = (value: FileEnds) => {
    ends = value
  }
  const file = await (source.local && !source.file
    ? fileHash(url, read, inspect)
    : sourceHash(url, service, read, inspect))
  return { file, ends }
}

/** The external subtitles of the file the browser plays (the file itself,
 * never the remux playlist): by its hash when the bytes answer a range (the
 * local engine, or a link that allows it), else by the title alone. None
 * when the server cannot say. */
export async function externalSubtitles(
  props: FilmPlayerProps,
  source: Source,
  chapterFailed: (reason: string) => void,
  signal?: AbortSignal,
): Promise<FoundSubtitles> {
  const { file, ends } =
    (await source.inspected) ??
    (await inspectFile(source, undefined, signal).catch(() => undefined)) ??
    {}
  signal?.throwIfAborted()
  const listed = listedSubtitles(
    props,
    file,
    {
      ...releaseOf(source),
      initialSubtitles: true,
      ...(!file && { fileLines: source.fileLines }),
    },
    signal,
  )
  if (!ends || !file) return listed
  const [own, found] = await Promise.all([
    ownOf(props, source, file, ends, chapterFailed),
    listed,
  ])
  return { ...found, ...own }
}

/** The ASS tracks and the chapters of a Matroska, by its two ends. */
async function ownOf(
  props: FilmPlayerProps,
  source: Source,
  file: SubtitleFile,
  ends: FileEnds,
  chapterFailed: (reason: string) => void,
): Promise<FoundSubtitles> {
  const { assTracks, readChapters } = await import('./ass-track')
  const chapters = props.episode
    ? await readChapters(ends).catch((error: unknown) => {
        chapterFailed(
          error instanceof Error && error.name === 'TimeoutError'
            ? 'timeout'
            : 'unreadable',
        )
        return undefined
      })
    : undefined
  const chapter = chapters
    ? (await import('./skip-markers.ts')).chaptersOf(chapters)
    : undefined
  const withChapter = chapter ? { markers: { ...source.markers, chapter } } : {}
  if (!new TextDecoder('latin1').decode(ends.head).includes('S_TEXT/ASS'))
    return withChapter
  const embedded = assTracks(ends, file.hash).map((track) => ({
    ...track,
    url: track.url + ':' + file.hash,
  }))
  return {
    ...withChapter,
    styledSubtitles: [
      ...embedded,
      ...(source.styledSubtitles ?? []).filter((t) => !t.embedded),
    ],
  }
}

/** Only the playing source contributes a release name and inline offers. */
function releaseOf(source: Source) {
  const detail = source.sourceDetails?.find((d) => d.next === source.next)
  return { release: detail?.release, inline: detail?.inline }
}

/** The server's subtitles for `file`, sending what the Motor read of it
 * (`reading`, #1945) when there is any. */
async function listedSubtitles(
  props: FilmPlayerProps,
  file: SubtitleFile | undefined,
  reading: object = {},
  signal?: AbortSignal,
): Promise<FoundSubtitles> {
  try {
    const response = await post(
      props,
      'legendas',
      {
        language: props.profile.subtitleLanguage,
        subtitleFallbacks: props.profile.subtitleFallbacks,
        autosync: props.profile.subtitleAutosync,
        liveSpeech: true,
        ...file,
        ...reading,
      },
      undefined,
      signal,
    )
    const data = (await response.json()) as {
      more?: boolean
      subtitles?: ExternalSubtitle[]
      delay?: number
      local?: string[]
    }
    const subtitles = data.subtitles ?? []
    const moreSubtitles = data.more === true
    if (!file || typeof data.delay !== 'number')
      return { subtitles, moreSubtitles, subtitleFile: file }
    // A list without needs clears the ones the last list had.
    return {
      subtitles,
      moreSubtitles,
      subtitleFile: file,
      subtitleDelay: data.delay,
      needsEmbedded: data.local?.includes('embedded'),
    }
  } catch {
    return { subtitles: [] }
  }
}

type SubtitleFile = { hash: string; size: number }
type FoundSubtitles = Pick<
  Source,
  | 'subtitles'
  | 'subtitleFile'
  | 'subtitleDelay'
  | 'needsEmbedded'
  | 'moreSubtitles'
  | 'markers'
  | 'styledSubtitles'
>

/** Saves the subtitle delay of the file `source` plays, for every device
 * that plays it (#1943); nothing without the file's hash. */
export async function saveSubtitleDelay(
  props: FilmPlayerProps,
  source: Source,
  delay: number,
) {
  if (!source.subtitleFile) return
  await post(props, 'legendas', {
    language: props.profile.subtitleLanguage,
    ...source.subtitleFile,
    delay,
  }).catch(() => undefined)
}

/** Saves the Aparência da legenda chosen in the player on her account
 * (#2045), so the phone and the TV show it too. */
export async function saveSubtitleAppearance(
  props: FilmPlayerProps,
  appearance: object,
) {
  return post(props, 'aparencia', { person: props.person, appearance }).then(
    () => true,
    () => false,
  )
}

const previewTracks = new WeakMap<HTMLVideoElement, () => void>()

function useSubtitleMoves() {
  const [moved, setMoved] = useState(() => new Map<string, number>())
  return {
    delay(source: Source) {
      const key = subtitleDelayKey(source.fileId, source.file || source.url)
      return moved.get(key) ?? source.subtitleDelay ?? 0
    },
    save(key: string, next: number) {
      setMoved((previous) => new Map(previous).set(key, next))
    },
  }
}

/** The subtitle delay of what plays (#1943): the one saved for the file
 * once the server says it, moved by the panel's − and + and by the nudge in
 * the controls (#2642), a `step` of 0,5 s. Each press is saved
 * for the file, in order, so the phone and the TV show the same; before the
 * file is known the delay still moves, for this browser only. */
function useSubtitleDelay(
  props: FilmPlayerProps,
  shown: Source | undefined,
  video: HTMLVideoElement | null,
  fit: ReturnType<typeof useSpeechSync>['fit'],
  moves: ReturnType<typeof useSubtitleMoves>,
) {
  const key = shown && subtitleDelayKey(shown.fileId, shown.file || shown.url)
  const delay = shown ? moves.delay(shown) : 0
  useEffect(() => {
    if (!video) return
    const tracks = video.textTracks
    const apply = () => applyDelay(tracks, delay, fit)
    apply()
    const stop = new AbortController()
    const { signal } = stop
    // Lines come along with the film (#5982), and no event tells of them. One
    // already in its place stays.
    video.addEventListener('timeupdate', apply, { signal })
    tracks.addEventListener('addtrack', apply, { signal })
    tracks.addEventListener('change', apply, { signal })
    video.addEventListener('load', apply, { signal, capture: true })
    return () => stop.abort()
  }, [video, delay, fit])
  const saving = useRef(Promise.resolve())
  function shift(by: -1 | 1, step?: number) {
    const next = steppedDelay(delay, by, step)
    if (!shown || !key) return
    moves.save(key, next)
    saving.current = saving.current.then(() =>
      saveSubtitleDelay(props, shown, next),
    )
  }
  return { value: delay, shift }
}

/** How the chosen subtitle shows: aligned by the server (#2048) or to the
 * file's own lines (#5464), by the audio (`speech`, #2641), with the timing it
 * came with after Desfazer (`raw`), or what the sync is doing meanwhile. */
export type SyncState = 'synced' | 'speech' | 'raw' | SpeechStatus

/** The tracks of `source` she undid in an earlier play of its file (#5828). */
function undoneTracks(source?: Source): Record<string, boolean> {
  const undone = undoneIn(browserStorage(), source?.fileId)
  const ofFile = [...undone]
    .filter((key) => key.startsWith('track:'))
    .map((key) => decodeURIComponent(key.slice('track:'.length)))
  const found = (source?.subtitles ?? []).flatMap((subtitle, index) =>
    undone.has(undoneKey(subtitle))
      ? [`finder-${subtitle.match}-${index}`]
      : [],
  )
  return Object.fromEntries([...ofFile, ...found].map((id) => [id, true]))
}

/** Sincronização automática of what plays (#2048): for each `<track>` the
 * server aligned, Desfazer puts back the timing it came with, and Sincronizar
 * de novo aligns it again around the second the film is at. Both swap the
 * track's file, so its cues reload and the delay moves them again; a new
 * source starts aligned, but for what she undid in it before. */
function useSubtitleSync(
  props: FilmPlayerProps,
  mounted: Source | undefined,
  shown: Source | undefined,
  video: HTMLVideoElement | null,
  swap: Parameters<typeof useSpeechSync>[4],
  readSpeech?: SpeechReader,
  said?: (outcome: string, ms: number) => void,
) {
  const [changed, setChanged] = useState<{
    source?: Source
    raw: Record<string, boolean>
  }>({ raw: {} })
  const before = useMemo(() => undoneTracks(shown), [shown])
  const changes = changed.source === mounted ? changed.raw : undefined
  const raw = changes ? { ...before, ...changes } : before
  const { fit, status, replaced, notice } = useSpeechSync(
    video,
    props.profile.subtitleAutosync !== false ? mounted : undefined,
    { listed: shown, raw, changes },
    async (alignment) => {
      const response = await post(props, 'legendas', {
        language: props.profile.subtitleLanguage,
        ...shown?.subtitleFile,
        ...(shown && releaseOf(shown)),
        autosync: true,
        alignment,
      }).catch((error: unknown) => {
        // `post` throws the status of an answer that is no answer. A server
        // from before the question refuses it, and always will.
        const status = error instanceof Error ? Number(error.cause) : 0
        if (status >= 400 && status < 500) return { status }
        throw error
      })
      if (!('json' in response)) return { status: response.status }
      return { status: 200, body: (await response.json()) as unknown }
    },
    swap,
    readSpeech,
    said,
  )
  return {
    ...syncControls(shown, video, { fit, status }, raw, (next) =>
      setChanged({ source: mounted, raw: next }),
    ),
    /** What there is to tell of the subtitle, said once (#5462). */
    notice,
    /** Brings back the one that `track` took the place of. */
    before(track: string) {
      const on = subtitleFor(shown, track)
      if (!video || !on || !replaced || replaced.own !== ownFile(on)) return
      // A source that came later may list it in another place, or not at all.
      const from = Array.from(video.textTracks).find((each) => {
        const listed = subtitleFor(shown, each.id)
        return listed && ownFile(listed) === replaced.before
      })
      // As if she picked it in the list: it is not changed again.
      return from && (() => showOnly(video, from))
    },
  }
}

function syncControls(
  shown: Source | undefined,
  video: HTMLVideoElement | null,
  { fit, status }: Pick<ReturnType<typeof useSpeechSync>, 'fit' | 'status'>,
  raw: Record<string, boolean>,
  setChanged: (next: Record<string, boolean>) => void,
) {
  const subtitleOf = (track: string) => {
    const subtitle = subtitleFor(shown, track)
    return subtitle && subtitle.synced && subtitle.raw ? subtitle : undefined
  }
  function retime(track: string, url: string, undone: boolean) {
    if (url) {
      const element = video?.querySelector<HTMLTrackElement>(
        `track#${CSS.escape(track)}`,
      )
      if (element) element.src = url
    }
    setChanged({ ...raw, [track]: undone })
    const key = undoneKey(subtitleFor(shown, track), track)
    keepUndone(browserStorage(), shown?.fileId, key, undone)
  }
  return {
    fit,
    subtitle: (track: string) => subtitleFor(shown, track),
    state(track: string): SyncState | undefined {
      if (fit?.key === track) return fit.by === 'file' ? 'synced' : 'speech'
      if (raw[track]) return 'raw'
      // One that was settled is checked again while she waits (#5457).
      if (status?.key === track) return status.state
      return subtitleOf(track) ? 'synced' : undefined
    },
    undo(track: string) {
      retime(track, subtitleFor(shown, track)?.raw ?? '', true)
    },
    again(track: string, seconds: number) {
      const subtitle = subtitleFor(shown, track)
      const from = Math.max(0, Math.floor(seconds))
      // One with `raw` alone was moved by a guess (#5461), which has no place
      // to be aligned from. A kept time (#5463) stays as it is until the page
      // finds a better one from here.
      const url =
        subtitle?.synced && !subtitle.kept
          ? `${subtitle.url}?desde=${from}`
          : subtitle?.url
      retime(track, (subtitle?.raw && url) || '', false)
    },
  }
}

/** The source's audio, when the server names one language only (a dual
 * audio source leaves it to the browser's track). */
export function audioHint(source?: Source) {
  const detail = source?.sourceDetails?.find(
    (item) => item.next === source.next,
  )
  if (detail?.ambiguousAudio) return null
  const codes = new Set(
    [...(source?.audio ?? []), ...(detail?.audio ?? [])].map(language),
  )
  return codes.size === 1 ? [...codes][0] : null
}

/** The languages the listing says the source has, without the English that the
 * server only assumed. */
function promisedAudio(source?: Source) {
  const detail = source?.sourceDetails?.find(
    (item) => item.next === source.next,
  )
  return detail?.assumedAudio
    ? undefined
    : [...(source?.audio ?? []), ...(detail?.audio ?? [])]
}

/** The external subtitle the web player shows itself: an ASS/SSA file renders
 * through JASSUB with its styles, which no browser `<track>` keeps. */
export type StyledSubtitle = {
  url: string
  language: string
  label?: string
  forced?: boolean
  embedded?: import('./ass-track').EmbeddedAss
}

/** The file is not one whose ASS this page can take out. */
const ASS_BROKEN = /^ass_(?:index|size|cluster)$/
/** Whether an ASS inside the file was not read because of the network, which
 * says nothing of the file (#6014). */
export const assUnread = (reason: string) => /^ass_(?:range|read)$/.test(reason)

/** How long to wait before the next try to read a file for its subtitles, once
 * `turn` tries before failed: 2 s, 4 s, and so on to a minute. */
export const readGap = (turn: number) => Math.min(60_000, 2000 * 2 ** turn)

/** If the script cannot be read, keep the selected language and purpose. */
export function plainAlternative(
  video: HTMLVideoElement,
  subtitle: StyledSubtitle,
) {
  const tracks = subtitleTracks(video.textTracks)
  const partial = signs({ ...subtitle, origin: 'embedded' })
  return tracks.find(
    (track) =>
      language(track.language) === language(subtitle.language) &&
      signs(subtitleCandidate(track)) === partial,
  )
}

/** Which ASS subtitle starts showing: the profile's language, unless the
 * profile shows subtitles only when the audio is in another language and it
 * is not. */
export function styledDefault(
  video: HTMLVideoElement,
  tracks: readonly StyledSubtitle[],
  profile: PlaybackProfile,
  hint?: string | null,
) {
  const audio = (video as HTMLVideoElement & { audioTracks?: Tracks })
    .audioTracks
  if (!profile.animeAudio && hideSubtitles(audio, profile, hint))
    return undefined
  const active = showing(subtitleTracks(video.textTracks))
  // Anime's styled tracks are embedded fansubs. Otherwise, keep the browser's
  // equivalent full track ahead of one drawn by JASSUB.
  const candidates = tracks.map(({ language, label, forced }) => ({
    language,
    label,
    forced,
    origin: profile.animeAudio ? ('embedded' as const) : undefined,
  }))
  const index = chooseSubtitle(
    active ? [...candidates, subtitleCandidate(active)] : candidates,
    {
      audio: spokenLanguage(audio, hint),
      subtitleLanguage: profile.subtitleLanguage,
      subtitleFallbacks: profile.subtitleFallbacks,
      onlyWhenAudioDiffers: profile.subtitlesOnlyWhenAudioDiffers,
      animeAudio: profile.animeAudio,
    },
  )
  return index === null ? undefined : tracks[index]
}

export type FilmPlayerProps = {
  readAlignment?: ReadAlignment
  /** Episode history belongs to the profile before a series voice is inherited. */
  historyProfile?: PlaybackProfile
  responseSession?: string
  resumeNow?: boolean
  /** A new request from the series header, even for the current episode. */
  restart?: number
  details?: {
    /** Only on an anime, which Assistir and the picture name (#3189). */
    anime?: boolean
    title: string
    secondTitle?: string
    year?: number | null
    poster?: string | null
    /** The wide image the player's loading screen dims (#1972). */
    backdrop?: string | null
    synopsis?: string | null
    genres?: readonly string[]
    duration?: string | null
    imdbRating?: number | null
    episodeTitle?: string
    /** What the pause screen tells besides (#2050): ClassInd's rating,
     * else another country's on its scale. */
    ageRating?: import('./details-panel.ts').AgeRating | null
    brazilianRating?: import('./details-panel.ts').AgeRating | null
    directors?: readonly { name: string }[]
    /** The top-billed first. */
    cast?: readonly { name: string }[]
    /** Her Nota, else her Nota prevista, as "8". */
    score?: { predicted: boolean; text: string } | null
    /** Her strongest Evidência for the film, as the ficha words it: the
     * pause screen's one line under the synopsis (#2052). */
    evidence?: string | null
    /** The languages it was made in, for Voz while it opens; `code` when the
     * server can look for one. */
    originalLanguages?: readonly { code?: string }[]
  }
  advance?: (id: string) => void
  shared?: {
    session: string
    viewers: readonly { person: string; name: string }[]
  }
  episode?: {
    episodeId: string
    season: number
    episode: number
    code: string
    runtime?: number | null
  }
  /** An episode waits for her: its sheet offers her own file (#2977). */
  idle?: boolean
  /** Ver aqui (#3767): the title a TV plays, on its way here. */
  fromTv?: {
    /** The TV's place, in ms, once, when this is the title. */
    take: () => number | undefined
    /** Its picture is here. Ends when this player may save, and says whether
     * the TV answered. */
    shown: () => Promise<boolean>
    /** She closed the player before that. */
    gaveUp: () => void
  }
  household: string
  person: string
  film: string
  position: number
  profile: PlaybackProfile
}
/** Where an episode's recap, intro and credits are, in seconds from its
 * start (IntroDB, #1946). */
export type { EpisodeMarkers } from './skip-markers.ts'
import type { EpisodeMarkers } from './skip-markers.ts'
export type Source = {
  prepareEpisode?: ReturnType<typeof prepareEpisode>
  deliveryAttempt?: string
  manualFallback?: boolean
  /** The episode's Marcadores, for its skip buttons; none without them. */
  markers?: EpisodeMarkers
  /** Without IntroDB's markers, the file whose Impressão do áudio (#1947)
   * the Motor may read for the server. */
  audioFile?: string
  /** ASS/SSA subtitles beside or inside the file. */
  styledSubtitles?: StyledSubtitle[]
  allEpisodes?: ReturnType<typeof playerEpisodes>['allEpisodes']
  seasonEpisodes?: ReturnType<typeof playerEpisodes>['seasonEpisodes']
  nextEpisode?: AirDate & {
    episode: string
    season?: number | null
    number?: number | null
    code: string
    title: string
    missing?: { episode: string; code: string }
  }
  /** The Episódio that follows, when it had not aired as this one opened. */
  stillToAir?: string
  url: string
  fileId?: string
  linkId?: string
  /** The debrid key that opened the file, as the server names it to a page:
   * it goes back with what the page asks about the file (#3450). */
  debridRef?: string
  rejectedFiles?: string[]
  next: number
  sources: number[]
  /** What each of `sources` is, when the server knows (#2046). */
  sourceDetails?: SourceDetail[]
  /** Played through the engine on this computer: the media element asks it
   * with CORS, so the engine sees this site's origin. */
  local?: boolean
  /** The source's audio languages, as the addons named them. */
  audio?: string[]
  /** The title's original languages: what a profile's "Áudio original"
   * stands for (#2702). */
  originalAudio?: string[]
  /** What the title's country speaks, when nobody knows the original; empty
   * when nobody knows the country either (#6130). */
  guessedOriginal?: string[]
  /** The external subtitles the server found for this file (#1942). */
  subtitles?: ExternalSubtitle[]
  /** The file those subtitles are for, by its hash, when the browser read
   * it: its subtitle delay is saved under it (#1943). */
  subtitleFile?: SubtitleFile
  /** The delay saved for that file, in ms. */
  subtitleDelay?: number
  /** What the server asks the Motor to read of that file (#1945). */
  needsEmbedded?: boolean
  moreSubtitles?: boolean
  /** A container or audio a browser may not open (MKV, AC3, DTS: #1940):
   * `remux` plays it through the engine's HLS remux, `direct` tries it as it
   * is, or reads it in the page (#2764). */
  container?: 'remux' | 'direct'
  /** Real-Debrid's converted version of the file (#2879). */
  converted?: Conversion
  /** The Finder's own path to the file, for what the page reads of it when its
   * host lets no page read it (#3619). */
  proxy?: string
  /** The server's name for the file it opened, to ask it for the file's own
   * times when this page cannot read them (#5487). */
  fileLines?: string
  /** The browser plays the link by itself, in her language and at once: the
   * start asks neither the converter nor the Motor (#3315). */
  selfSufficient?: boolean
  /** Beside the Motor, the browser plays the file as it is (#6014): this opens
   * the same file through the Motor, for when it does not. */
  throughMotor?: (signal: AbortSignal) => Promise<Source>
  /** What the Motor read of that file as it opened: undefined when it could
   * not. The subtitles are looked up by it, with no second read. */
  inspected?: Promise<Inspected | undefined>
  /** Only the native element reads this. All other readers keep the original. */
  nativePlayback?: string
  /** The file as the server gave it, for the hand-off (`url` may be the
   * engine's playlist). */
  file?: string
  /** The viewer picked this file, or the language it was found by. */
  manual?: boolean
  /** She picked this very file. */
  byHand?: boolean
  /** The voice she asked for, which this file came to bring. */
  pickedVoice?: string
  remaining?: number
  /** Some addons had not answered yet: the list has more to come (#3239). */
  more?: boolean
  /** Played in place of a source that would not open. */
  replaced?: boolean
  /** Sources the server skipped before this one: their files did not open
   * (#2092). */
  skipped?: number
  /** Why the play left the one before this by itself (#3721). */
  previous?: LeftSource
  /** The height below the one she picked that this file has, for picture
   * checks. */
  restoredHeight?: number
  /** The file she picked, which this one plays for until it is back (#6253). */
  standsFor?: string
  /** What the loading screen says before its step (#2092): the sources the
   * play switched on its own, or that it starts over without saving. */
  note?: string
  /** No file in her language opened: what the player says of it (#2703). */
  missed?: string
  /** What the player says when it is not of the quality she picked (#3652). */
  otherQuality?: string
  /** What the player says once the file she picked took over (#3914). */
  told?: string
  /** She switched to it (a source or a quality) from one that played: the
   * player tells it in a notice (#2097). */
  chosen?: boolean
  /** A file of this device or a link she gave (#2569): never sent to the
   * server, saved or handed to another player. */
  supplied?: boolean
  /** The profile's language, whose files did not play in this browser: this
   * source plays another one, and the app is offered for it (#2578). */
  preferredAudio?: string
  /** With `preferredAudio`: no Motor played beside the page, so installing it
   * may play that language (#2765). */
  motorless?: boolean
}

/** A torrent the server ranked for a Casa without Real-Debrid. */
export type Torrent = {
  next: number
  magnet: string
  resolution?: number
  audio: string[]
  filename?: string
  /** Why this browser does not play it, as the server judged (#2639). */
  reason?: TorrentReason
}
/** Under each Fonte (#2639): the outcome, never how the file travels. */
export const TORRENT_REASONS: Record<TorrentReason, string> = {
  browser: 'Este navegador não abre esta fonte',
  peers: 'Sem conexão com esta fonte pelo navegador',
  format: 'Formato não suportado neste navegador',
  failed: 'Não abriu neste navegador',
}
/** The torrents handed off to this browser (#2639), kept while she tries one
 * in the player: the failure that listed them, the one she chose, and why it
 * did not play. */
export type TorrentChoice = {
  failure: Failure & { torrents: Torrent[] }
  chosen?: number
  error?: string
}
/** The next source, prepared while the server converts `first` (#3242). */
type Beside = {
  first: Source
  began: number
  /** `first` stays: the other one is let go of, or none opened. Never told
   * when the other one plays. */
  stays: Promise<void>
  /** Tells `stays`. */
  settle: () => void
  link?: GoingLink
  /** The file whose player loads, and how to give up on it. */
  loading?: { file: string; refuse: () => void; wrongLength?: () => boolean }
}
/** The change from a slow file (#5001), while another gets ready. */
type SlowChanging = Pick<Beside, 'loading'> & {
  /** The links asked for, by file: of the one that gets ready, and of those
   * whose turn may come (#5304). */
  links: Map<string, GoingLink>
  change: SlowChange<SourceDetail, Source>
  /** What she heard as it began. */
  voice?: string
  from: Source
}
/** A link that was asked for beside a slow film. With the film gone, `takes`
 * leaves it to the search that comes next, which does not ask for it again
 * (#4998). */
class GoingLink {
  private readonly stop = new AbortController()
  private free = false
  private plays = false
  readonly found: Promise<Source>
  constructor(
    readonly fileId: string,
    ask: (signal: AbortSignal) => Promise<Source>,
    beside: AbortSignal,
  ) {
    beside.addEventListener('abort', () => this.free || this.drop(), {
      once: true,
    })
    this.found = ask(this.stop.signal)
    // Whoever waits for it hears why it did not open.
    this.found.catch(() => undefined)
  }
  /** It goes on without the film it was asked beside of. */
  outlives() {
    this.free = true
  }
  get isFree() {
    return this.free
  }
  get isGone() {
    return this.stop.signal.aborted
  }
  /** It is of the race with this `signal` from here on. */
  takes(signal: AbortSignal) {
    if (signal.aborted) this.drop()
    else signal.addEventListener('abort', () => this.drop(), { once: true })
    return this.found
  }
  /** It is the file that plays next. */
  wins() {
    this.plays = true
  }
  drop() {
    if (this.plays || this.stop.signal.aborted) return
    this.stop.abort()
    void this.found.then(
      (found) => found.converted?.leave(),
      () => undefined,
    )
  }
}
/** The links that go on without their slow film, for the search after it. */
class GoingLinks {
  private readonly links: readonly GoingLink[]
  constructor(links: readonly GoingLink[] = []) {
    this.links = links
  }
  get any() {
    return this.links.length > 0
  }
  of(fileId: string | undefined) {
    return this.links.find((link) => link.fileId === fileId)
  }
  drop() {
    for (const link of this.links) link.drop()
  }
}
/** What a failure of a play may be called. */
type PlayCode = FailureCode<'playback'>
type MediaTrigger =
  | 'silent'
  | 'stalled'
  | 'error'
  | 'wrong_length'
  | 'wrong_language'
/** The file is not what she asked for, by what it says of itself. */
type WrongFile = 'wrong_length' | 'wrong_language'
const isWrongFile = (trigger: MediaTrigger): trigger is WrongFile =>
  trigger === 'wrong_length' || trigger === 'wrong_language'
const LEFT_BY = { silent: 'unplayable', stalled: 'late' } as const
/** The numbers a `MediaError` has. */
const MEDIA_ERRORS: Partial<Record<number, PlayCode>> = {
  1: 'media_error_1',
  2: 'media_error_2',
  3: 'media_error_3',
  4: 'media_error_4',
}
/** By the number of a `MediaError`. A refused link and a format it does not
 * know are both 4. */
const leftByError = (error?: number): LeftFile =>
  error === 2 ? 'data_stopped' : error === 3 ? 'unplayable' : 'unknown'
type AudioResult =
  | 'pending'
  | 'playable'
  | 'restricted'
  | 'incompatible'
  | 'unconfirmed'
  | 'missing'

class PreviewFailure extends Error {
  constructor(
    readonly result: 'incompatible' | 'unconfirmed',
    /** The connection dropped, or its time was over: it says nothing of the
     * file. */
    readonly lost = false,
  ) {
    super(
      result === 'incompatible'
        ? 'Não foi possível abrir esta fonte.'
        : 'Esta fonte não tem o áudio escolhido.',
    )
  }
}
class NoSource extends Error {
  constructor(
    readonly tried = 0,
    readonly status?: number,
    /** With "Só estes": whether another language may play (#3940). */
    readonly asks?: AskedLanguage,
    /** The Episódio has not aired (#4920). */
    readonly notAired?: NotAired,
    /** Why a pick found none, when it is known here (#4866). */
    readonly ending?: PickEnding,
    /** The files of the title, when only recordings are left (#4331). */
    readonly listing?: Listing,
    /** The server looked for her languages: `asks` is all it had to say of the
     * others (#5287). */
    readonly looked?: boolean,
  ) {
    super('no_source')
  }
}
const endedIn = (ending: PickEnding) =>
  new NoSource(undefined, undefined, undefined, undefined, ending)
/** The resolver's error code, as the server answered it, or the transport
 * failure that stood for it (#2147), with the HTTP status. */
class PlaybackProblem extends Error {
  constructor(
    readonly code: PlayCode,
    readonly tried = 0,
    readonly status?: number,
    /** The file that the debrid downloads (#4669). */
    readonly look?: Preparing,
  ) {
    super(code)
  }
}
/** Nobody can tell how the download that a pick waits for goes: the film stays,
 * and she picks again, or another (#4669). */
class PreparationUnknown extends PlaybackProblem {
  constructor() {
    super('preparing')
  }
}
class TorrentOnly extends Error {
  constructor(
    readonly torrents: Torrent[],
    /** The language asked for, when some of them speak it (#2638). */
    readonly language?: string,
    /** How the Casa's debrid failed, which brought the play to them. */
    readonly debrid?: string,
  ) {
    super('torrent_only')
  }
}
/** The Casa took this browser, or this Conta, out of it (#3373): the server
 * says so. No other failure of a save means it. */
class LeftHousehold extends Error {
  constructor() {
    super('left')
  }
}
/** Who plays has not accepted the Termos de reprodução in force (#2611):
 * the page asks them, and the same play starts once she accepts. */
class TermsRequired extends Error {
  constructor() {
    super('playback_terms')
  }
}

/** She accepts the Termos de reprodução of `version` (#2611), for
 * `person`: her own profile, or one of the Casa browser's. */
export async function acceptPlaybackTerms(
  { household, shared }: Pick<FilmPlayerProps, 'household' | 'shared'>,
  version: number,
  person: string,
) {
  const response = await siteFetch(
    (shared ? '/api/casa/' : '/api/tv/') + 'termos-reproducao',
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        household,
        person,
        version,
      }),
    },
  )
  if (!response.ok) throw new Error('Terms not accepted')
}

/** A failure of the provider or the account, not of one file. */
const notOfAFile = (error: unknown) =>
  error instanceof PlaybackProblem &&
  !['no_source', 'preparing', 'file_restricted'].includes(error.code)

function fileFailure(error: unknown) {
  if (error instanceof PreviewFailure) return error.result
  if (error instanceof NoSource) return 'missing'
  if (error instanceof PlaybackProblem) {
    if (error.code === 'file_restricted') return 'restricted'
    if (error.code === 'preparing') return 'missing'
  }
}

/** Why the file that got ready beside a slow one did not take its place. */
function besideFailure(error: unknown) {
  if (error instanceof PreviewError)
    return MEDIA_ERRORS[error.code] ?? 'media_error'
  if (error instanceof TooSlow) return 'slow'
  if (error instanceof TooLate) return 'late'
  if (error instanceof WrongLength) return 'wrong_length'
  if (error instanceof WrongVoice) return 'wrong_file'
  if (error instanceof PreviewFailure)
    return error.result === 'incompatible' ? 'unplayable' : 'wrong_file'
  if (error instanceof NoSource) return 'unavailable'
  if (error instanceof PlaybackProblem)
    return error.code === 'preparing' ? 'preparing' : 'refused'
  return kindOf(error)
}

/** Fails with the reason of `signal` once it aborts. */
const aborted = (signal: AbortSignal) =>
  new Promise<never>((_, fail) =>
    signal.addEventListener('abort', () => fail(signal.reason as Error), {
      once: true,
    }),
  )

/** Why a resolver request got no answer (#2147): it outlasted
 * RESOLVER_TIMEOUT_MS, as on Android (#2171), the browser is offline, or the
 * connection dropped. */
function transportFailure(error: unknown) {
  if (error instanceof DOMException && error.name === 'TimeoutError')
    return 'network_timeout'
  return navigator.onLine === false ? 'network_offline' : 'network_error'
}

/** A request to the Finder; a resolver request that never got an answer
 * names why (#2147). */
async function send(url: string, action: string, init: RequestInit) {
  if (action !== 'resolver') return siteFetch(url, init)
  try {
    return await siteFetch(url, {
      ...init,
      signal: AbortSignal.any([
        AbortSignal.timeout(RESOLVER_TIMEOUT_MS),
        ...(init.signal ? [init.signal] : []),
      ]),
    })
  } catch (error) {
    throw new PlaybackProblem(transportFailure(error))
  }
}

/** Whether a request to the resolver keeps to her languages, as
 * `acceptedAudio` of the server reads it. */
const looksForHers = (body: { acceptedAudio?: unknown; refresh?: unknown }) =>
  body.acceptedAudio !== undefined && !body.refresh

async function post(
  { household, film, shared, episode, person }: FilmPlayerProps,
  action:
    | 'resolver'
    | 'posicao'
    | 'assistida'
    | 'legendas'
    | 'impressao'
    | 'aparencia'
    | 'audio-anime'
    | 'continuar'
    | 'conferir'
    | 'conversao'
    | 'desfecho',
  data: object,
  trace?: ResolverTrace,
  signal?: AbortSignal,
  remember?: (failures?: Record<string, string>) => void,
) {
  const response = await send(
    (shared ? '/api/casa/' : '/api/tv/') + action,
    action,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        household,
        film,
        episodeId: episode?.episodeId,
        season: episode?.season,
        episode: episode?.episode,
        ...data,
        ...(action === 'posicao' && !shared
          ? { person }
          : {
              session: shared?.session,
              attendees: shared?.viewers.map((v) => v.person) ?? [person],
            }),
      }),
      signal,
      // Both are sent on the way out of the page.
      keepalive: action === 'posicao' || action === 'desfecho',
    },
  ).catch((error: unknown) => {
    trace?.(
      undefined,
      signal?.aborted
        ? 'cancelled'
        : error instanceof PlaybackProblem
          ? error.code
          : 'app_error',
    )
    throw error
  })
  const looked = looksForHers(data)
  if (!response.ok && action === 'resolver') {
    const data = (await response.json().catch(() => null)) as
      | ({
          error?: string
          tried?: number
          failures?: Record<string, string>
          torrents?: Torrent[]
          debrid?: string
          language?: string
          asks?: AskedLanguage
          notAired?: NotAired
          cameraOnly?: boolean
        } & Preparing &
          Listing)
      | null
    const failures = { ...data?.failures }
    // The file that is waited for still has its turn (#4669).
    if (data?.error === 'preparing' && data.fileId) delete failures[data.fileId]
    if (!signal?.aborted) remember?.(failures)
    if (data?.error === 'playback_terms') {
      trace?.(response, data.error, true)
      throw new TermsRequired()
    }
    const tried = typeof data?.tried === 'number' ? data.tried : 0
    const { status } = response
    const code =
      data?.error === 'torrent_only' || isResolverCode(data?.error)
        ? data.error
        : unnamedFailure(status, response.headers.get('X-Finder-Error'))
    trace?.(response, code, data !== null, data?.debrid)
    if (data?.error === 'torrent_only' && Array.isArray(data.torrents))
      throw new TorrentOnly(
        data.torrents,
        typeof data.language === 'string' ? data.language : undefined,
        typeof data.debrid === 'string' ? data.debrid : undefined,
      )
    // With the question, every file of hers may also be blocked.
    if (code === 'no_source' || data?.asks)
      throw new NoSource(
        tried,
        status,
        data?.asks,
        data?.notAired,
        undefined,
        data?.cameraOnly ? data : undefined,
        looked,
      )
    throw new PlaybackProblem(
      code,
      tried,
      status,
      code === 'preparing' ? { ...data } : undefined,
    )
  }
  if (!response.ok) {
    const reason =
      response.status === 401 &&
      ((await response.json().catch(() => null)) as { error?: string } | null)
    if (reason && reason.error === 'left') throw new LeftHousehold()
    throw new Error('Playback request failed', { cause: response.status })
  }
  return response
}

function sendDelivery(
  props: FilmPlayerProps,
  report: ReturnType<typeof deliveryOutcome | typeof deliveryMeasurement>,
) {
  if (!report) return
  void post(props, 'desfecho', report).catch((error: unknown) => {
    reportFailure(
      {
        operation: 'action',
        code: actionCode(error instanceof Error ? kindOf(error) : 'error'),
      },
      props.shared?.viewers.map((v) => v.person) ?? [props.person],
    )
  })
}

function previewCheck(
  candidate: Source,
  wrongLength: (video: HTMLVideoElement) => boolean,
  requestedAudio: string | undefined,
  finish: (failure?: PreviewFailure) => void,
  mismatch: (video: HTMLVideoElement) => void,
  quality?: number,
  verify?: (video: HTMLVideoElement) => PreviewFailure | undefined,
) {
  let stop: (() => void) | undefined
  let done = false
  function complete(failure?: PreviewFailure['result'], lost?: boolean) {
    done = true
    stop?.()
    finish(failure && new PreviewFailure(failure, lost))
  }
  function ready(video: HTMLVideoElement) {
    done = true
    stop?.()
    finish(
      wrongLength(video) ? new PreviewFailure('unconfirmed') : verify?.(video),
    )
  }
  /** `late`: its time was over. */
  function check(video?: HTMLVideoElement, late = false) {
    if (done) return
    if (!video || video.error)
      return complete(
        'incompatible',
        late || lostMedia(`media_error_${video?.error?.code}`),
      )
    if (stop) return
    if (
      quality &&
      !matchesQuality(
        quality,
        pictureHeight(video.videoWidth, video.videoHeight, quality),
      )
    )
      return complete('unconfirmed')
    if (requestedAudio) {
      const audio = (video as { audioTracks?: Tracks }).audioTracks
      if (audio?.length) {
        const tracks = Array.from(audio)
        const choice = preferred(tracks, requestedAudio)
        if (!choice) {
          if (tracks.every((t) => t.language && t.language !== 'und'))
            mismatch(video)
          return complete('unconfirmed')
        }
        for (const track of tracks) track.enabled = track === choice
      } else if (audioHint(candidate) !== language(requestedAudio))
        return complete('unconfirmed')
      // Chrome fires canplay even for an MKV with undecodable audio.
      // Probe it muted before releasing the original video.
      if (candidate.container === 'direct' && decodedAudio(video) === 0) {
        const muted = video.muted
        const progress = () => {
          if (decodedAudio(video)) ready(video)
          else if (silent(video) || video.ended) complete('incompatible')
        }
        stop = () => {
          video.removeEventListener('timeupdate', progress)
          video.pause()
          video.muted = muted
        }
        video.muted = true
        video.addEventListener('timeupdate', progress)
        void video.play().catch(() => check())
        return
      }
    }
    ready(video)
  }
  return check
}

/** Seconds a file may have run by itself by the time its metadata is heard:
 * no seek of hers. */
const MOMENT = 0.5

/** Seconds of play with no audio decoded before a file tried as it is counts
 * as one the browser cannot hear. */
const SILENCE_SECONDS = 2

/** Chrome plays an MKV whose AC3 or DTS it cannot decode with no sound and no
 * error (#1940). Past the first seconds, no decoded audio at all is that.
 * Browsers without the counter never say so. */
function decodedAudio(video: HTMLVideoElement) {
  return (video as HTMLVideoElement & { webkitAudioDecodedByteCount?: number })
    .webkitAudioDecodedByteCount
}

/** Counts what was played, not where: a film resumed at 13:54 is past the
 * first seconds before its sound arrives. */
function playedSeconds({ played }: HTMLVideoElement) {
  let seconds = 0
  for (let index = 0; index < played.length; index++)
    seconds += played.end(index) - played.start(index)
  return seconds
}

/** `jumped` are the seconds `played` had before the file opened: Chrome
 * counts a seek made by then as played from the start (#3223). */
function silent(video: HTMLVideoElement, jumped = 0) {
  return (
    decodedAudio(video) === 0 && playedSeconds(video) - jumped > SILENCE_SECONDS
  )
}

function watched(video: HTMLVideoElement, runtime?: number | null) {
  return pastCredits(video.currentTime, episodeSeconds(video, runtime) ?? 0)
}

async function reportViewing(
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

type Checkpoint = { position: number; revisions: number[]; completed?: boolean }

type Sample = { duration?: number; position: number; completed: boolean }

// A close can race the final keepalive. Only replay a local sample
// against exactly the server revision on which it was taken.
function localPosition(
  props: FilmPlayerProps,
  point: Checkpoint,
  save?: Sample,
) {
  const key = 'finder:checkpoint:' + JSON.stringify(playScope(props))
  const revision = JSON.stringify(point.revisions)
  try {
    const storage = browserStorage()
    if (save)
      storage?.setItem(
        key,
        JSON.stringify({ revision, position: save.position }),
      )
    else {
      const entry = JSON.parse(storage?.getItem(key) ?? '{}') as Record<
        string,
        unknown
      >
      if (
        entry.revision === revision &&
        typeof entry.position === 'number' &&
        Number.isSafeInteger(entry.position) &&
        entry.position >= 0
      )
        return entry.position
    }
  } catch {
    /* The authoritative checkpoint remains on the server. */
  }
  return point.position
}

/** Where this browser last left the title, in ms, before the server says. */
function devicePosition(props: FilmPlayerProps) {
  try {
    const key = 'finder:checkpoint:' + JSON.stringify(playScope(props))
    const { position } = JSON.parse(
      browserStorage()?.getItem(key) ?? '{}',
    ) as Record<string, unknown>
    if (Number.isSafeInteger(position)) return position as number
  } catch {
    /* The page's own position starts it. */
  }
  return props.position
}

function checkpointWriter(
  props: FilmPlayerProps,
  initial: Checkpoint,
  finish: (done: boolean) => void,
  left: () => void,
) {
  let saved = initial
  let pending: (Sample & { checkpoint: string }) | undefined
  let failed: typeof pending
  /** Why the last save did not get there. */
  let why: string | undefined

  async function send(
    sample: Sample,
    exiting: boolean,
  ): Promise<'saved' | 'retry' | 'released'> {
    const previous = exiting ? pending?.checkpoint : undefined
    const checkpoint =
      failed && samePoint(sample, failed)
        ? failed.checkpoint
        : crypto.randomUUID()
    const writing = { ...sample, checkpoint }
    pending = writing
    try {
      const response = await post(props, 'posicao', {
        position: sample.position,
        duration: sample.duration,
        completed: props.episode && sample.completed,
        revisions: saved.revisions,
        checkpoint,
        previous,
      })
      const result = (await response.json()) as Checkpoint
      if (pending !== writing) return 'released'
      saved = { ...result, completed: sample.completed }
      failed = undefined
      if (props.episode) finish(sample.completed)
    } catch (error) {
      if (pending !== writing) return 'released'
      if (error instanceof LeftHousehold) {
        left()
        return 'released'
      }
      failed = writing
      why = kindOf(error)
      if (why === 'http_400') {
        // This refusal retires the writer, including queued and exit saves.
        reportFailure(
          {
            operation: 'playback',
            code: 'http_error',
            status: 400,
            steps: [{ step: 'checkpoint', ago: 0, reason: why }],
          },
          props.shared?.viewers.map((v) => v.person) ?? [props.person],
        )
        return 'released'
      }
    }
    pending = undefined
    return failed ? 'retry' : 'saved'
  }
  const owner = new ProgressOwner<Sample>(send, initial)
  function write(sample: Sample | undefined, exiting: boolean) {
    if (sample && owner.owns) localPosition(props, saved, sample)
    return owner.save(sample, exiting)
  }
  return {
    owner,
    write,
    async keep(sample: Sample) {
      await write(sample, false)
      return owner.owns && samePoint(sample, saved)
        ? undefined
        : (why ?? 'not_saved')
    },
  }
}

type Reason = 'no_handoff' | ReturnType<typeof kindOf>
const isStatus = (reason: Reason): reason is `http_${number}` =>
  reason.startsWith('http_')

/** What a failed action is called, by the `reason` its step has: a refusal by
 * its status, and `error` for one that is no HTTP status or for an answer
 * without the place. */
function actionCode(reason: Reason): FailureCode<'action'> {
  if (reason === 'no_handoff') return 'error'
  if (!isStatus(reason)) return reason
  const status = Number(reason.slice('http_'.length))
  return status >= 100 && status <= 999 ? `refused_${status}` : 'error'
}

/** A wait that is `over` once something calls `end`. */
function openWait() {
  let end = () => {}
  const over = new Promise<void>((done) => (end = done))
  return { over, end: () => end() }
}

function sampleOf(
  video: HTMLVideoElement,
  life: PlaybackLifecycle,
  runtime?: number | null,
): Sample {
  const seconds = episodeSeconds(video, runtime) ?? 0
  const completed = video.ended || life.hasFinished(video.currentTime, seconds)
  const duration = Math.round(seconds * 1000)
  return {
    position: completed ? 0 : Math.round(video.currentTime * 1000),
    completed,
    duration:
      Number.isSafeInteger(duration) && duration > 0 ? duration : undefined,
  }
}

/** Seconds into a play from the kept link after which another device's
 * position no longer moves her. */
const NEAR = 15
/** Between two tries to read where her place is kept, after Ver aqui. */
const SAVES_AGAIN_MS = 10_000

function useCheckpoint(props: FilmPlayerProps, life: PlaybackLifecycle) {
  const [finished, setFinished] = useState(false)
  const position = useRef(props.position / 1000)
  // A deliberate restart still needs the saved revisions. Until the first
  // picture, even a pause or a close at zero must leave the old place intact.
  const restarting = useRef<{ previous: number }>(undefined)
  function restart() {
    if (!restarting.current) restarting.current = { previous: position.current }
    position.current = 0
  }
  const write = useRef<ReturnType<typeof checkpointWriter> | undefined>(
    undefined,
  )
  // Started from the beginning after the saved position could not be read
  // (#2092): this play reads and writes no position, so the saved one stays.
  const unsaved = useRef(false)
  /** The element whose file the player heard open and sent to its place. The
   * browser has the metadata a moment before that, at 0 and paused: neither
   * is hers (#3535). */
  const opened = useRef<HTMLVideoElement>(undefined)
  const isOpen = useCallback(
    (video: HTMLVideoElement | null) =>
      Boolean(video?.readyState && !video.error && opened.current === video),
    [],
  )
  /** The player hears `video` open, or that it changes stream. */
  const setOpened = useCallback((video?: HTMLVideoElement) => {
    opened.current = video
  }, [])
  /** Ver aqui (#3767): the title is on its way from a TV, which has the place
   * until this device shows the picture and it lets go. */
  const coming = useRef<{ shown?: boolean }>(undefined)
  const { fromTv } = props
  function come() {
    const at = fromTv?.take()
    if (at === undefined) return
    coming.current = {}
    write.current?.owner.release()
    write.current = undefined
    position.current = at / 1000
  }
  /** The picture is here: once the TV let go, this play saves. */
  async function arrived(
    left: () => void,
    note: (said: { step: string; reason: string }) => void,
  ) {
    const mine = coming.current
    if (!mine || mine.shown) return
    mine.shown = true
    const step = 'from_tv'
    if (!(await fromTv?.shown())) note({ step, reason: 'no_answer' })
    let told = false
    while (coming.current === mine)
      try {
        const saved = (await (
          await post(props, 'posicao', {})
        ).json()) as Checkpoint
        if (coming.current !== mine) return
        write.current = checkpointWriter(props, saved, setFinished, left)
        coming.current = undefined
      } catch (error) {
        if (error instanceof LeftHousehold) return left()
        if (!told) note({ step, reason: kindOf(error) })
        told = true
        // The film goes on, and the place is kept once the server answers.
        await new Promise((again) => setTimeout(again, SAVES_AGAIN_MS))
      }
  }
  /** The TV has the place still, and the film did not show here. */
  const onItsWay = () => coming.current && !coming.current.shown
  /** The player closed, or its page did. */
  const stay = useCallback(() => {
    const mine = coming.current
    coming.current = undefined
    if (mine && !mine.shown) fromTv?.gaveUp()
  }, [fromTv])
  /** `left`: the Casa took her out, now or at a save of this play. */
  async function restore(
    left: () => void,
    restartRequest?: { previous: number },
    signal?: AbortSignal,
  ) {
    const request = restartRequest ?? restarting.current
    if (write.current || unsaved.current || coming.current) return
    const saved = await post(props, 'posicao', {}, undefined, signal)
    const current = (await saved.json()) as Checkpoint
    // A late body must never install a writer for a discarded play.
    signal?.throwIfAborted()
    const savedAt = localPosition(props, current) / 1000
    if (request) request.previous = savedAt
    else position.current = savedAt
    write.current = checkpointWriter(props, current, setFinished, left)
  }
  /** A play from the kept link starts where this browser stopped (#2889).
   * Gives what reads the server's position meanwhile, and goes to it when
   * another device moved it. */
  function startHere(
    live: () => HTMLVideoElement | undefined,
    left: () => void,
  ) {
    if (coming.current) return () => Promise.resolve()
    // A retry can outlive the first picture. Keep this request's start.
    const request = restarting.current
    const at = request ? 0 : devicePosition(props) / 1000
    position.current = at
    return async () => {
      if (write.current) return
      await restore(left, request)
      const video = live()
      const now = video && isOpen(video) ? video.currentTime : at
      const moved =
        Math.abs(position.current - at) >= 1 && Math.abs(now - at) < NEAR
      if (!moved) position.current = now
      else if (video) {
        movesByItself(video)
        video.currentTime = position.current
      }
    }
  }
  function startOver() {
    unsaved.current = true
    position.current = 0
  }
  const runtime = props.episode?.runtime
  const canSave = useCallback(
    (video: HTMLVideoElement) =>
      isOpen(video) && !episodeLength(video, runtime),
    [isOpen, runtime],
  )
  const save = useCallback(
    (video: HTMLVideoElement, exiting = false) => {
      if (restarting.current) return
      if (canSave(video) && !video.seeking)
        void write.current?.write(sampleOf(video, life, runtime), exiting)
      else if (exiting) void write.current?.write(undefined, true)
    },
    [canSave, life, runtime],
  )
  /** Ver na TV (#3768): saves where `video` stopped and gives it, in ms, or
   * why the server does not have it. */
  async function keep(video: HTMLVideoElement) {
    if (video.seeking)
      await new Promise((ended) =>
        video.addEventListener('seeked', ended, { once: true }),
      )
    if (!canSave(video) || !write.current || restarting.current)
      return 'not_open'
    const lost = await write.current.keep(sampleOf(video, life, runtime))
    return lost ?? Math.round(video.currentTime * 1000)
  }
  /** The place is another player's now: this one saves no more, and reads it
   * again before it plays. */
  function handOver() {
    write.current?.owner.release()
    write.current = undefined
  }
  function rememberPosition(video: HTMLVideoElement) {
    // An open playlist has a real playhead for the next file, even though
    // its moving end cannot support a persistent checkpoint.
    if (isOpen(video) && episodeLength(video, runtime) !== 'short')
      position.current = video.currentTime
  }
  /** Saves the place as she leaves the player, and gives it, in ms. */
  function leave(video: HTMLVideoElement | null) {
    stay()
    if (restarting.current) {
      position.current = restarting.current.previous
      restarting.current = undefined
      setOpened()
    } else if (video && canSave(video)) {
      rememberPosition(video)
      if (video.ended || watched(video, runtime)) position.current = 0
      save(video, true)
    }
    return Math.round(position.current * 1000)
  }
  return {
    leave,
    restart,
    shown: () => {
      restarting.current = undefined
    },
    come,
    onItsWay,
    arrived,
    stay,
    position,
    restore,
    save,
    keep,
    async motorProgress(seconds: number) {
      const writer = write.current
      if (!writer?.owner.owns || restarting.current || opened.current) return
      if (!Number.isFinite(seconds) || seconds <= 0) return
      position.current = seconds
      await writer.write(
        { position: Math.round(seconds * 1000), completed: false },
        false,
      )
    },
    keeps: () => write.current?.owner.owns === true && !restarting.current,
    handOver,
    retrySeek: (at: number) => {
      position.current = at
    },
    rememberPosition,
    setOpened,
    isOpen,
    finished,
    startOver,
    startHere,
  }
}

type Failure = {
  choosingAfterStop?: true
  offerAutomatic?: boolean
  mediaFailed: boolean
  /** Why, for the Relatório de falha (#2924); without it, the last file did
   * not play. */
  code?: PlayCode
  status?: number
  /** How a pick found no source (#4866). */
  ending?: PickEnding
  /** How the play ended, when `code` is not it (#5287). */
  playEnd?: PlayFailure['playEnd']
  /** The server refuses this play on purpose: nothing broke. */
  refused?: boolean
  message?: string
  /** What the screen offers besides (#2092). */
  actions?: RecoveryAction[]
  discoverAgain?: boolean
  /** The source was found, but not where she stopped: "Tentar de novo" or
   * "Começar do início" (#2092). */
  position?: boolean
  resume?: PlaybackResume
  links?: PlayerLink[]
  /** Abrir no Finder with her place (#2571): the link to open once the
   * server holds it, else [plain], the title's own link. */
  continueInApp?: (plain: string) => Promise<string>
  torrents?: Torrent[]
  /** How many of the title's files Real-Debrid blocked (#2762): none of them
   * is offered again. */
  blocked?: number
  /** No engine here: the Motor's installers for this computer. */
  installers?: ReturnType<typeof motorInstallers>
  /** The Termos de reprodução wait for her (#2611): no message, the page
   * asks them. */
  terms?: true
  /** `message` asks whether another language may play (#3940): these. */
  languages?: OfferedLanguage[]
  /** The Episódio has not aired (#4920): the last one that did. */
  last?: LastAired
  unaired?: true
  /** Only recordings are left (#4331): she picks one of these, or none. */
  recordings?: SourceDetail[]
}

/** Nothing to find yet, unless another language of the title may play. */
const notAiredOf = (error: unknown) =>
  error instanceof NoSource && !error.asks ? error.notAired : undefined

/** How a play ended after its last file failed (#5287): on the answer that
 * brought no other, or on a list that ran out here, with nobody asked. */
const endedBy = (error?: unknown): PlayFailure['playEnd'] => ({
  code: error instanceof PlaybackProblem ? error.code : 'no_source',
  status:
    error instanceof PlaybackProblem || error instanceof NoSource
      ? error.status
      : undefined,
})

/** What a failed play says, from what failed. */
function failureOf(
  error: unknown,
  props: FilmPlayerProps,
  { from, mediaFailed, source }: Attempt,
): Failure {
  if (error instanceof TermsRequired) return { mediaFailed, terms: true }
  if (error instanceof TorrentOnly) {
    // A film that goes on needs no install (#4919).
    const installers = source && !mediaFailed ? [] : motorInstallers()
    // The outcome, never the way the file would travel (#2567); with the
    // language asked for, that this browser reaches none in it (#2638). Neither is
    // why nothing plays when the debrid gave no answer (#4669).
    const debrid = RECOVERY_MESSAGES[error.debrid ?? '']
    const why = error.language
      ? 'Este navegador não alcança as fontes com áudio em ' +
        languageName(error.language).toLocaleLowerCase('pt-BR') +
        ' deste título'
      : 'Este título não abre direto neste navegador agora'
    return {
      mediaFailed,
      code: 'torrent_only',
      // The app and the Motor reach the peers; whether they hear the
      // language, they check there.
      message:
        debrid ??
        why +
          (error.language
            ? installers.length > 0
              ? '. Com o Motor do filmes neste computador, elas podem tocar aqui.'
              : '. O app alcança essas fontes.'
            : installers.length > 0
              ? '. Com o Motor do filmes neste computador, ele toca aqui.'
              : '. No app ele toca.'),
      links: [appLink(playbackTarget(props))],
      torrents: error.torrents,
      installers,
    }
  }
  if (error instanceof TorrentUnavailable)
    return {
      mediaFailed,
      code: 'torrent_unavailable',
      message:
        'Nenhum torrent deste título respondeu. Tente de novo em instantes.',
      actions: ['retry'],
    }
  const unaired = notAiredOf(error)
  if (unaired && !source && !mediaFailed)
    return {
      mediaFailed,
      code: 'no_source',
      refused: true,
      message: unaired.message,
      actions: ['retry'],
      last: unaired.last,
      unaired: true,
    }
  // Anything else broke in this page before an answer, as `app_error` does
  // on Android (#2171).
  const code =
    error instanceof PlaybackProblem
      ? error.code
      : error instanceof NoSource
        ? 'no_source'
        : 'app_error'
  const answered = error instanceof PlaybackProblem || error instanceof NoSource
  const status = answered ? error.status : undefined
  const { message, actions, kind } = resolverRecovery(code, {
    episode: Boolean(props.episode),
    from,
    tried: (answered ? error.tried : 0) + (mediaFailed ? 1 : 0),
    others: (source?.sources.length ?? 0) > 1,
    onlyHers: props.profile.onlyAudioLanguages,
  })
  console.warn('Playback failed', code, status)
  // Files this browser could not open may still play in the app (#2577);
  // a refusal, a missing title or a missing audio has nothing to gain there.
  const offer = kind === 'file' ? nativeOffer(props) : {}
  return {
    mediaFailed,
    code,
    status,
    refused: refuses(error),
    message,
    actions,
    ...offer,
  }
}

/** The file of a failed play as its Relatório de falha tells it (#2924):
 * the one she chose, else the one that played. */
function failedFile(
  source: Source | undefined,
  chosen: number | undefined,
  { sourceDetails = [] }: Listing,
  /** The audio codec the page read in each file. */
  heard: ReadonlyMap<string, string>,
): FailureFile | undefined {
  const played = chosen === undefined ? source : undefined
  const detail = sourceDetails.find((d) =>
    played ? d.fileId === played.fileId : d.next === chosen,
  )
  if (!played && !detail) return undefined
  const id = played?.fileId ?? detail?.fileId
  return {
    id,
    name: detail?.release,
    size: detail?.size,
    container: /\.(\w{2,4})$/.exec(detail?.release ?? '')?.[1]?.toLowerCase(),
    codec: detail?.codec?.toLowerCase(),
    audioCodec: (heard.get(id ?? '') ?? detail?.audioCodec)?.toLowerCase(),
    resolution: detail?.resolution,
    audio: played?.audio ?? detail?.audio,
    subtitles: played?.subtitles?.map((s) => s.language),
    provider: detail?.addons?.[0],
    route: played?.linkId ? 'debrid' : played?.local ? 'torrent' : undefined,
  }
}

/** Every file of the title is one Real-Debrid blocked (#2762): no other
 * player opens them either. */
const allBlocked = (blocked: number): Partial<Failure> => ({
  message:
    'O serviço de debrid bloqueou todas as fontes deste título. Você pode buscar outras ou consultar “Onde assistir”.',
  blocked: undefined,
  links: undefined,
  continueInApp: undefined,
  installers: undefined,
  discoverAgain: blocked > 0,
})

/** The browser cannot play the title: an external player (or the app) gets
 * the file itself, and a computer without the Motor is offered it, which
 * plays what the browser cannot (#1940, #2762). */
function handoff(
  props: FilmPlayerProps,
  source: Source,
  place: PlaybackResume,
  {
    audio,
    blocked = 0,
    motor,
  }: { audio?: string; blocked?: number; motor?: boolean },
): Failure {
  if (source.supplied)
    return {
      mediaFailed: true,
      message:
        'O arquivo ou o link escolhido parou de tocar. Escolha outro, ou tente as fontes do Finder.',
      actions: ['retry'],
    }
  // Her explicit pick, else the language the fallback stands in for.
  const wanted = audio ?? source.preferredAudio
  const resume = wanted ? { ...place, audio: wanted } : place
  const file = source.file ?? (source.local ? undefined : source.url)
  const links = file
    ? playbackLinks(playbackTarget(props), file, undefined, undefined, resume)
    : undefined
  // A Motor without ffmpeg does not remux: its newest one does.
  const installers =
    motor && source.container !== 'direct' ? [] : motorInstallers()
  const message = source.sources.length
    ? 'As tentativas automáticas terminaram. Escolha uma fonte para continuar.'
    : 'As tentativas automáticas terminaram. Tente novamente.'
  return {
    mediaFailed: true,
    blocked: blocked || undefined,
    links: links?.length ? links : undefined,
    continueInApp: (plain) => continueInApp(props, resume, plain),
    resume,
    installers,
    message,
  }
}

/** Continuar no app (#2571): the server holds her place for 30 minutes and
 * the app's link names only that; without it, the title's own link. */
async function continueInApp(
  props: FilmPlayerProps,
  resume: PlaybackResume,
  plain: string,
) {
  try {
    const answer = await post(props, 'continuar', continuationPlace(resume))
    const { handoff: held } = (await answer.json()) as { handoff?: unknown }
    if (typeof held === 'string')
      return continuationLink(playbackTarget(props), held)
  } catch {
    /* The title's own link still opens the app. */
  }
  return plain
}

/** Ver na TV by the app of this phone (#4937): the link that carries the title
 * and its place; undefined when the server did not hold it. */
export async function tvInApp(
  props: Pick<
    FilmPlayerProps,
    'household' | 'person' | 'film' | 'episode' | 'shared'
  >,
  position = 0,
) {
  let reason: Reason = 'no_handoff'
  try {
    const place = continuationPlace({ position })
    const answer = await post(props as FilmPlayerProps, 'continuar', place)
    const { handoff } = (await answer.json()) as { handoff?: unknown }
    if (typeof handoff === 'string')
      return tvLinkInApp(playbackTarget(props), handoff)
  } catch (error) {
    // Who asked tells her that it did not go.
    reason = kindOf(error)
  }
  reportFailure(
    {
      operation: 'action',
      code: actionCode(reason),
      steps: [{ step: 'to_app', ago: 0, reason }],
    },
    props.shared?.viewers.map((v) => v.person) ?? [props.person],
  )
}

/** What the browser kept for a card that is gone (#3186). */
function dropHeldPlaces(storage: Storage | undefined) {
  if (!storage) return
  for (const key of Object.keys(storage))
    if (key.startsWith('finder.continuar.')) storage.removeItem(key)
}

/** Abrir no Finder after the browser's options ran out (#2577), on an
 * Android phone: with her place when the browser has one, else the title,
 * which the app opens where she last stopped. */
function nativeOffer(
  props: FilmPlayerProps,
  resume?: PlaybackResume,
): Pick<Failure, 'links' | 'continueInApp'> {
  const links = finderLinks(playbackTarget(props))
  if (!links.length) return {}
  return {
    links,
    ...(resume && {
      continueInApp: (plain: string) => continueInApp(props, resume, plain),
    }),
  }
}

/** Why no more of the film came from the Motor (#6022): the Motor closed, or
 * forgot the play; its source did not give a segment, or not in the time the
 * Motor has for one; the disk of this computer did not take a segment; nothing on
 * it decodes the voice (#6109); the Motor never answered; or it answered something else. */
export type LostReason =
  | 'motor_gone'
  | 'session_gone'
  | 'source_failed'
  | 'segment_timeout'
  | 'not_written'
  | 'no_decoder'
  | 'motor_silent'
  | 'refused'
  | 'unreadable'
const MOTOR_LOST =
  'O Motor do filmes parou de responder. Confira se ele está aberto neste computador e tente novamente.'
const SOURCE_LOST =
  'A fonte parou de mandar o vídeo. Tente novamente em alguns minutos.'
const LOST_MESSAGES: Partial<Record<LostReason, string>> = {
  motor_gone: MOTOR_LOST,
  session_gone: MOTOR_LOST,
  motor_silent: MOTOR_LOST,
  source_failed: SOURCE_LOST,
  segment_timeout: SOURCE_LOST,
  not_written:
    'O Motor do filmes não conseguiu gravar o filme neste computador. Libere espaço em disco e tente de novo.',
}
/** What is said of a file whose voice does not play here (#6109): one she
 * picked, one left for its original voice, and any other. */
const NO_VOICE = {
  picked:
    'Este computador não consegue tocar a voz deste arquivo. Escolha outra fonte.',
  original:
    'Este computador não consegue tocar a voz original deste arquivo, e nenhum outro arquivo com essa voz abriu.',
  other:
    'Este computador não consegue tocar a voz deste arquivo, e nenhum outro abriu.',
}
/** These are of this computer, and say nothing of how the file arrives. */
const OF_THIS_COMPUTER = new Set<LostReason | undefined>([
  'motor_gone',
  'not_written',
])
/** While the only file is asked for the same place again (#6022). */
const SAME_PLACE =
  'A fonte parou de responder. Tentando de novo do mesmo ponto.'
/** The same, while the disk does not take the film (#6047). */
const DISK_REFUSES =
  'O Motor do filmes não conseguiu gravar o filme. Libere espaço em disco. Tentando de novo do mesmo ponto.'
/** The same, while the engine of the Motor starts again (#6093). */
const MOTOR_RETURNS =
  'O Motor do filmes parou de responder. Tentando de novo do mesmo ponto.'
const AGAIN_MESSAGES: Partial<Record<LostReason, string>> = {
  not_written: DISK_REFUSES,
  motor_gone: MOTOR_RETURNS,
  session_gone: MOTOR_RETURNS,
}

/** While the film stands still and the Motor still works on what comes next. */
const SLOW_LINK =
  'A fonte está lenta. O filme continua quando o próximo trecho chegar.'

/** How long the only file has at the place where it stopped, and when it is
 * opened again there: each time throws away what was on its way (#6022). */
const SAME_FILE_MS = 120_000
/** How long a film may take to open, once the Motor gave its playlist. */
const FIRST_SEGMENT_MS = 120_000
const OPENS_AGAIN_MS = [QUIET_MS, 45_000, 105_000]
/** The first time after an error, which leaves nothing on its way. */
const BROKE_AGAIN_MS = 2000
type AwaitedFile = {
  url: string
  /** Where the film was, in seconds. */
  at: number
  video: HTMLVideoElement
  /** When it stopped, by `startClock`. */
  since: number
  broke: boolean
}

/** A file that breaks again and again: with less than this of film, in
 * seconds, after this long of trying, it ends (#6022). */
const TRYING_MS = 600_000
const GAINED_ENOUGH = 60

/** A Fonte she chose that opened and did not play in this browser. */
const NOT_PLAYED = 'Não tocou neste navegador'

/** The voices a play may still go on in, and the one that was heard when that
 * is told as lost. */
type KeptVoices = {
  left: string[]
  lost?: string
  /** A film that had a picture before the stall, until a replacement shows one. */
  film?: { source: Source; at: number }
}
type Attempt = { from: number; mediaFailed: boolean; source?: Source }

/** What the server's answers say of the title while a play looks for a source:
 * its files, and the languages it was made in (#2703). */
type Listing = Pick<Source, 'sourceDetails' | 'originalAudio'>
/** What a file says of the voices it has. */
type Voiced = Listing & Pick<Source, 'next' | 'fileId' | 'audio'>
/** A list with the file that the server answers with, or passes over. */
type ListAnswer = Listing & { fileId?: string; advance?: Advance }

/** The language an automatic play looks for first (#2578): the profile's, or
 * the title's own when it asks for the original (#2703), the one its files
 * speak when there are more. */
function automaticLanguage(
  props: FilmPlayerProps,
  { originalAudio = [], sourceDetails = [] }: Listing,
) {
  const wanted = props.profile.preferredAudioLanguage
  if (wanted !== 'original') return wanted || undefined
  return (
    originalAudio.find((code) =>
      sourceDetails.some((d) => !d.camera && speaks(d.audio, code)),
    ) ?? originalAudio[0]
  )
}
/** The languages an automatic play cannot do without: a file with none of them
 * is left for last. The one it looks for or, when nobody knows the original it
 * asks for, all of hers with "Só estes" on (#4864). */
function neededLanguages(props: FilmPlayerProps, listing: Listing) {
  const wanted = automaticLanguage(props, listing)
  return wanted
    ? [wanted]
    : audioOrder(onlyAudio(props.profile) ?? [], listing.originalAudio)
}
/** Whether the source says its languages, and has none of the `needed` ones. */
const lacksAll = (kept: KeptSource, needed: readonly string[]) =>
  needed.length > 0 &&
  !namesNone(kept) &&
  !guessedAudio(kept) &&
  !needed.some((code) => speaks(kept.audio, code))
/** Whether `file` may start by itself (#3937). */
const mayStart = (
  { profile }: FilmPlayerProps,
  file: Pick<SourceDetail, 'audio' | 'assumedAudio'>,
  original?: readonly string[],
) => acceptsAudio(profile, spokenAudio(file, original), original)

/** Whether the source's language is only the server's guess: English alone,
 * marked ambiguous, for a release that names none. It promises nothing. */
function guessedAudio({
  next,
  audio = [],
  sourceDetails,
}: Pick<Source, 'next' | 'audio' | 'sourceDetails'>) {
  const detail = sourceDetails?.find((item) => item.next === next)
  return Boolean(
    detail?.ambiguousAudio && audio.every((tag) => language(tag) === 'en'),
  )
}

/** Whether nothing says which voice a file has (#6053): what the server only
 * assumed or guessed says nothing. */
const statesNone = (file: Omit<SourceDetail, 'next'>) =>
  namesNone(file) ||
  Boolean(file.assumedAudio) ||
  Boolean(
    file.ambiguousAudio && file.audio?.every((tag) => language(tag) === 'en'),
  )

/** The files in `wanted`, each once, and how many of them were `tried`. */
function languageProgress(
  { sourceDetails = [] }: Listing,
  wanted: string,
  tried: (id: string) => boolean,
) {
  const files = new Set(
    sourceDetails.flatMap((d) =>
      d.fileId && !d.camera && speaks(d.audio, wanted) ? [d.fileId] : [],
    ),
  )
  return { total: files.size, tried: [...files].filter(tried).length }
}

/** The one language a file has, when it says just one. */
function onlyLanguage(audio: readonly string[] = []) {
  return new Set(audio.map(language)).size === 1 ? audio[0] : undefined
}

function measuredStarts(
  shared: boolean,
  trace: ReturnType<typeof playbackTrace>,
) {
  let proxyPath: string | undefined
  let attempts = 0
  const start = webStarts(shared, (event, result) => {
    trace.observe(event, result, proxyPath)
    if (event.type === 'started' || event.type === 'retry') {
      attempts++
      proxyPath = undefined
    }
  })
  // Once the start verdict is final the gatherer stops emitting events.
  // Later recoveries still need their own delivery measurements.
  function follow(change: () => void) {
    const before = attempts
    change()
    if (attempts !== before) return
    trace.retry(proxyPath)
    proxyPath = undefined
  }
  return {
    ...start,
    selected(path?: string) {
      proxyPath = path
    },
    retry: () => follow(start.retry),
    replace: () => follow(start.replace),
  }
}

function useSource(
  props: FilmPlayerProps,
  playbackResume: (source: Source, nativeOnly?: boolean) => PlaybackResume,
  checkpoint: Pick<
    ReturnType<typeof useCheckpoint>,
    | 'restore'
    | 'startOver'
    | 'startHere'
    | 'retrySeek'
    | 'come'
    | 'arrived'
    | 'onItsWay'
    | 'stay'
    | 'position'
  >,
  remember: (language?: string, switching?: boolean) => void,
  key: string,
  live: () => HTMLVideoElement | undefined,
  elementError: () => number | undefined,
  /** The viewing ended: what she picked for it goes. */
  viewed: () => void,
  /** The next play starts from nothing of the last one. */
  forget: () => void,
  /** The film on the screen: the language it speaks, when it is known, and
   * the next play starts from it again. */
  film: {
    delay: (source: Source) => number
    speaks: () => string | undefined
    keep: () => void
    /** The film stays here: until then a TV may take it (#3768). */
    stays: () => Promise<void> | undefined
    /** She paused it. The element does not say: a new load, and a search for
     * another file, leave it paused too. */
    rests: () => boolean
  },
) {
  const { position, restore, startOver, startHere } = checkpoint
  const [source, setSource] = useState<Source>()
  const sourceNow = useRef(source)
  useEffect(() => {
    sourceNow.current = source
  }, [source])
  /** Why the Motor gives no more of the film at `url`. */
  const lostFilm = useRef<{
    url?: string
    reason: LostReason
    /** Asks the Motor for the same place again. */
    goOn?: () => void
    /** It is only slow to open, and may still do it (#6055). */
    opening?: boolean
  }>(undefined)
  const lostWhy = () =>
    lostFilm.current && lostFilm.current.url === source?.url
      ? lostFilm.current.reason
      : undefined
  /** What the Motor did not bring broke on the way: it says nothing of the
   * file. */
  const mediaError = () => {
    const why = lostWhy()
    const ofTheFile = why === 'unreadable' || why === 'no_decoder'
    return elementError() ?? (why && !ofTheFile ? 2 : undefined)
  }
  // Each showing owns its media callbacks, even when a later play reuses
  // the URL. Retire it synchronously, before React detaches the old video.
  const generation = useRef(0)
  const [shownGeneration, setShownGeneration] = useState(0)
  const ownsPlayback = () => shownGeneration === generation.current
  const [failure, setFailure] = useState<Failure>()
  const [torrents, setTorrents] = useState<TorrentChoice>()
  /** A failed play, and what it says of the Fonte she chose from the
   * torrents' list (#2639). */
  function fail(failed: Failure, chosen?: number, error?: string) {
    if (props.episode && exact.current && !chosen && !failed.terms)
      failed.offerAutomatic = true
    setTorrents((now) => {
      const list = failed.torrents
        ? { ...failed, torrents: failed.torrents }
        : now?.failure
      if (!list) return undefined
      if (chosen === undefined) return { failure: list }
      const reason = failed.torrents?.find((t) => t.next === chosen)?.reason
      return {
        failure: list,
        chosen,
        error: reason ? TORRENT_REASONS[reason] : (error ?? failed.message),
      }
    })
    setFailure(failed)
    reportFailed(failed, chosen)
  }
  /** Each failed file's link, read once in this play (#2926). */
  const tested = useRef(
    new Map<string, { url: string; link: ReturnType<typeof testLink> }>(),
  )
  function testFile(failed?: Source) {
    if (!failed || failed.supplied) return
    const { url } = failed
    const file = failed.fileId ?? url
    if (tested.current.get(file)?.url === url) return
    const link = testLink(url, reportsLeave(watchers()), readAddress(failed))
    tested.current.set(file, { url, link })
    void link.then((read) => {
      if (read)
        trace.note({
          step: 'link_test',
          reason: read.readable ? 'readable' : 'unreadable',
          status: read.status,
          format: read.type,
        })
    })
  }
  const watchers = () =>
    props.shared?.viewers.map((v) => v.person) ?? [props.person]
  /** Why the last file did not play. */
  const lastMedia = useRef<PlayCode>('media_error')
  /** The Relatório de falha of a play that ended without a film (#2924).
   * Nothing about a file or link of her own ever leaves. */
  function reportFailed(failed: Failure, chosen?: number) {
    // A pick that failed over a film that goes on ends no start.
    const goesOn = source && !failed.mediaFailed
    // Nor does one that asks her, or that has not aired: nothing broke.
    if (failed.languages || failed.unaired) starts.asks()
    else if (failed.terms || failed.refused || !goesOn)
      starts.fails(whyFailed(failed))
    if (failed.terms || failed.refused) return timer.drop()
    endPlay('failed')
    const { status, ending, playEnd } = failed
    tell(failed.code ?? lastMedia.current, { status, ending, playEnd }, chosen)
  }
  /** This play as it is now, `code` being what went wrong. */
  function described(
    code: PlayCode,
    said: SaidOfFailure = {},
    chosen?: number,
  ) {
    const { film, episode } = props
    const place = source && playbackResume(source)
    const subtitles = place?.subtitles
    return {
      operation: 'playback' as const,
      code,
      film,
      episodeId: episode?.episodeId,
      season: episode?.season,
      episode: episode?.episode,
      position: place && place.position / 1000,
      audio: wantedAudio(),
      subtitle: subtitles === null ? 'off' : subtitles,
      file: failedFile(
        source,
        chosen,
        source ?? listed.current,
        audioCodecs.current,
      ),
      playbackStart: trace.playbackStart(subtitles, source?.proxy),
      steps: trace.steps(),
      ...said,
    }
  }
  /** What this play already reported of each file. */
  const told = useRef(new Set<string>())
  function isFirst(code: string, file?: string) {
    const once = `${code} ${file}`
    if (told.current.has(once)) return false
    told.current.add(once)
    return true
  }
  /** This play as it is now, to be told later as `code`, with what is known
   * by then (#4057). */
  function hold(code: PlayCode) {
    const failure = source?.supplied ? undefined : described(code)
    const who = watchers()
    return (said: Pick<PlayFailure, 'stutter' | 'missed'>) => {
      if (failure && isFirst(code, failure.file?.id))
        reportFailure({ ...failure, ...said }, who)
    }
  }
  /** Reports `code`, once for each file of a play. Only the report waits for
   * the link's test: the play goes on. */
  function tell(code: PlayCode, said: SaidOfFailure = {}, chosen?: number) {
    if (source?.supplied) return
    const failure = described(code, said, chosen)
    const { file } = failure
    const id = file?.id ?? (chosen === undefined ? source?.url : undefined)
    if (!isFirst(code, id)) return
    const test = id && tested.current.get(id)
    if (!test) return reportFailure(failure, watchers())
    void test.link.then((link) =>
      reportFailure({ ...failure, file: { ...file, link } }, watchers()),
    )
  }
  const wantedAudio = () => selectedLanguage ?? languageNow()
  const [pending, setPending] = useState(false)
  /** Her last pick that needs another file, and what is said of it (#3914). */
  const [picked, setPicked] = useState<PickNow>()
  /** The one under way: the film goes on meanwhile. */
  const changing = pending && picked?.told.changing ? picked : undefined
  /** What stopped the film in play while another file opens: the player goes
   * on from it if that one does not. */
  const stopped = useRef<MediaTrigger>(undefined)
  /** Where the film was when it stopped, if the Motor was to take it over: its
   * failure is told only once the Motor does not come. */
  const waitedAt = useRef<number>(undefined)
  const [replacement, setReplacement] = useState<{
    source: Source
    check: (video?: HTMLVideoElement) => void
    /** Hears its element once it is at the film's place. */
    placed?: (video: HTMLVideoElement) => void
    /** The converter gave nothing of it: whether it comes to the screen for
     * her to say what happens (#3319). */
    unconverted?: () => boolean
  }>()
  const [audioResults, setAudioResults] = useState<Record<number, AudioResult>>(
    {},
  )
  const [vlc, setVlc] = useState<{
    files: SourceDetail[]
    language: string
    resume: () => PlaybackResume
    verify: (
      file: SourceDetail,
      signal: AbortSignal,
      resume: PlaybackResume,
    ) => Promise<{ href?: string; message?: string }>
  }>()
  const [endSearch, setEndSearch] = useState<() => void>()
  const mismatches = useRef(new Set<string>())
  /** Files that reached this browser and did not play in it: a media
   * failure, or a preview that could not open them. */
  const unplayableHere = useRef(new Set<string>())
  /** Her chosen language ran out here while files in it did not play in this
   * browser: the app is offered for it, VLC after it. */
  const [languageInApp, setLanguageInApp] = useState<string>()
  const [selectedLanguage, setSelectedLanguage] = useState<string>()
  const [selectedSource, setSelectedSource] = useState<number>()
  const { maxResolution } = props.profile
  /** The quality she picked for the title (#3652); none is Automática. */
  const exact = useRef<ExactQuality>(undefined)
  /** What plays is of a row marked "só em". */
  const marked = useRef(false)
  const [qualityPick, setQualityPick] = useState<ExactQuality>()
  const pickedQuality = qualityPick?.height
  const [offerChoice, setOfferChoice] = useState<{ height: number }>()
  const activeOffer = useRef<{ height: number }>(undefined)
  function offerAutomatic(height?: number) {
    const offer = height ? { height } : undefined
    activeOffer.current = offer
    setOfferChoice(offer)
  }
  function answerQuality(accept: boolean) {
    if (!offerChoice || activeOffer.current !== offerChoice) return
    offerAutomatic()
    dropSlow()
    stopSeeking()
    endAttempt()
    if (accept) void chooseQuality()
  }
  /** The height the player said it plays instead of that one. */
  const toldQuality = useRef<number>(undefined)
  function askFor(quality?: ExactQuality) {
    offerAutomatic()
    exact.current = quality
    marked.current = quality?.marked !== undefined
    toldQuality.current = undefined
    setQualityPick(quality)
  }
  /** The voice she picked by hand: a quality she picks keeps it (#4669). */
  const [voice, setVoice] = useState<string>()
  /** She picked `language` by hand, or a source, which says what is heard too:
   * no other plays in the quality she picked, or picks next. */
  function holdVoice(language?: string) {
    setVoice(language)
    const { current } = exact
    if (current)
      exact.current = { ...current, voice: language, marked: undefined }
    marked.current = false
  }
  /** The language this play looks for first: the one of a row marked "só em",
   * the voice she picked, else hers. */
  const languageNow = () =>
    exact.current?.marked ??
    exact.current?.voice ??
    automaticLanguage(props, listed.current)
  /** The quality she picked, while a stop has the play below it (#6253). */
  const reduced = useRef<number>(undefined)
  /** The height this play may not leave without asking: the one she picked in
   * it. Without the quality remembered from another play, the nearest one that
   * `mayFallBack` plays, with a notice (#5985). */
  const pinnedHeight = () =>
    exact.current?.anyAudio && reduced.current !== exact.current.height
      ? exact.current.height
      : undefined
  /** The file she picked, until she picks a quality or a voice. Another one
   * plays after a stop, and this one comes back (#6253). */
  const [recalled] = useState(() => handPicked(props))
  const pickedFile = useRef(recalled)
  /** None once it was refused for good, or while the list does not have it: a
   * passing failure is no refusal. */
  function herFile(listing?: readonly SourceDetail[]) {
    const files = listing ?? source?.sourceDetails
    const id = pickedFile.current
    const out = [failedFiles, blocked, passedOver]
    if (!id || out.some((gone) => gone.current.has(id))) return undefined
    return !files?.length || files.some(({ fileId }) => fileId === id)
      ? id
      : undefined
  }
  /** Whether it is what she picked: the very file, else the quality. */
  function isHerPick({
    fileId,
    resolution,
  }: Pick<SourceDetail, 'fileId' | 'resolution'>) {
    const file = herFile()
    return file
      ? fileId === file
      : resolution !== undefined && resolution === exact.current?.height
  }
  const playsHerPick = (file: Source) =>
    isHerPick({ fileId: file.fileId, resolution: heightOf(file) })
  /** What nothing that takes the place of `from` by itself goes above. A film
   * may play above a quality remembered from another play (#5985). */
  function ceilingBeside(from: Source) {
    const { height, anyAudio } = exact.current ?? {}
    return height && (anyAudio || (heightOf(from) ?? 0) <= height)
      ? height
      : undefined
  }
  /** Whether `file` may play in the place of `from`. A picture larger than the
   * screen is only for who picked it. */
  function mayTakeOver(from: Source, file: SourceDetail) {
    const most = ceilingBeside(from)
    return (
      eligibleChallenger(
        file,
        capOf(maxResolution),
        isHerPick(file) ? file.resolution : undefined,
        output(),
      ) &&
      (!most ||
        file.fileId === herFile() ||
        (file.resolution ?? Infinity) <= most)
    )
  }
  /** What a play of `files` tries, tier by tier. */
  function tiersOf(files: readonly SourceDetail[], wanted?: string) {
    const height = pinnedHeight()
    return fallbackTiers(
      height ? files.filter((file) => file.resolution === height) : files,
      qualityAsked(wanted),
    )
  }
  const qualityAsked = (wanted?: string) => ({
    picked: exact.current?.height,
    languages: wanted ? [wanted] : [],
  })
  /** A quality she picked is not left for another file's sake. */
  const keepsQuality = (file: Source, shown = source) =>
    !exact.current || heightOf(file) === (shown && heightOf(shown))
  const [trace] = useState(playbackTrace)
  /** This play from the tap to its first frame, its failure or her leaving
   * (#3236). */
  const [timer] = useState(playTimer)
  /** The same wait, for the goal of its mode (#4326): on to ten steady seconds
   * of film. */
  const [starts] = useState(() => measuredStarts(Boolean(props.shared), trace))
  const attached = useRef<HTMLVideoElement>(undefined)
  /** What the file on its way still has to go through. */
  const opens = useRef<{ player: () => void; buffering: () => void }>(undefined)
  function endPlay(stage: PlayEnd) {
    if (stage === 'left') {
      leftFile('closed')
      starts.left()
    }
    const play = timer.end(stage)
    if (!play) return
    const took = slowStartMs(stage, play.stages)
    if (took !== undefined) tell('slow_start', { took })
    const context = browserContext()
    if (!context) return
    const report = { client: 'site', context, ...play }
    void post(props, 'desfecho', report).catch(() => undefined)
  }
  /** The network of the title in play (#5448). */
  const ofTitle = useRef<{ title: string; network: PlayNetwork }>(undefined)
  function network() {
    const title = titleOf(props)
    if (ofTitle.current?.title !== title)
      ofTitle.current = {
        title,
        network: new PlayNetwork(browserStorage(), MOVES_KEEPS_MS),
      }
    return ofTitle.current.network
  }
  const output = () => outputResolution(attached.current)
  const engine = useLocalEngine(props, trace.note, timer.mark, network, output)
  /** When this play began, and the file shown for it until it plays or
   * fails: reported once to the anonymous aggregates (#2576). */
  const began = useRef(0)
  const attempt = useRef<OutcomeAttempt & { began: number }>(undefined)
  function report(played: boolean) {
    const shown = attempt.current
    attempt.current = undefined
    const context = browserContext()
    if (!shown || !context) return
    const { provider, route } = shown
    const firstFrame = played
      ? Math.round(performance.now() - shown.began)
      : undefined
    const outcome = { provider, route, context, played, firstFrame }
    void post(props, 'desfecho', outcome).catch(() => undefined)
  }
  /** Sources of this play that did not open in the browser (#2092). */
  const failedFiles = useRef(new Set<string>())
  /** What this play learned of its files, for Qualidade (#4672): the panel
   * hears of it as a file starts being prepared, and once a pick is over. */
  const learned = useRef(new TriedCopies())
  const [copies, setCopies] = useState(NO_COPIES)
  const tellCopies = () => setCopies(learned.current.known())
  function failFile(fileId: string) {
    // The server said that it was only slow, beside that none opened.
    if (setAside.current.has(fileId)) return
    failedFiles.current.add(fileId)
    learned.current.failed({ fileId })
  }
  /** Files that may well open later: the debrid was slow with them, or the
   * connection dropped. The search goes on without them, and her next play or
   * pick may have them again. */
  const setAside = useRef(new Set<string>())
  /** Those, and the slow ones, before "Tentar de novo": with no other file left
   * they have their turn, once, until another one shows a picture. */
  const comeBack = useRef<ReadonlySet<string>>(new Set())
  /** Where the search after a file that stopped is, until a picture comes. */
  const keptVoices = useRef<KeptVoices>(undefined)
  /** The voice she looked for as the film stopped, when no file opened in it. */
  const pickLost = useRef<string>(undefined)
  const playedTitle = props.episode?.episodeId ?? props.film
  /** The title or episode whose picture came in one of its originals. */
  const originalPlayed = useRef<string>(undefined)
  /** Every file this play does not go back to by itself. */
  const leftOut = () => [
    ...failedFiles.current,
    ...preparing.current,
    ...setAside.current,
    ...slow.current.files,
  ]
  /** Whether the file failed, or is set aside. */
  const isOut = (fileId: string) =>
    failedFiles.current.has(fileId) || setAside.current.has(fileId)
  /** The debrid prepares it: the search leaves it for later. */
  function awaitCopy(fileId: string) {
    preparing.current.add(fileId)
    learned.current.failed({ fileId }, 'preparing')
    tellCopies()
  }
  /** In an automatic play (#2578): files in the profile's language that
   * opened and did not play in this browser (the app may play them), and
   * whether the list was refreshed once for that language. */
  const preferredUnplayable = useRef(0)
  const preferredRefreshed = useRef(false)
  /** What the server last said of the title's files (#2703). */
  const listed = useRef<Listing>({})
  /** The language she stopped waiting for in this play. */
  const avoided = useRef<string>(undefined)
  /** The language an automatic play still looks for. */
  const [looking, setLooking] = useState<string>()
  const tried = useRef(0)
  /** What the play says of its switches, and the last file with a picture. */
  const change = useRef(NO_CHANGE)
  const pictured = useRef('')
  /** The file on the screen since it began to open, until it is told why it
   * was left before its picture (#5013). */
  const begun = useRef<{ url: string; at: number }>(undefined)
  const revision = useRef(0)
  const controller = useRef<AbortController | null>(null)
  const beside = useRef<Beside>(undefined)
  const rescue = useRef<ReturnType<typeof startPlayback>>(undefined)
  const rescueCount = useRef(0)
  const episodeTap = useRef<number>(undefined)
  const retained = useRef<GoingLink>(undefined)
  const episodeFiles = useRef(new Set<string>())
  const startup = useRef<ReturnType<typeof startPlayback>>(undefined)
  const slow = useRef(new SlowFiles())
  const slowChange = useRef<SlowChanging>(undefined)
  /** What was on its way for a slow film that is gone, until a search takes it. */
  const goingLinks = useRef(new GoingLinks())
  /** A file that was not looked at beside the slow film, which was `length`
   * ms long. */
  const afterSlow = useRef<{ fileIds: string[]; length?: number }>(undefined)
  /** When this play began, for what is told of a film that had started. */
  const filmBegan = useRef(0)
  const asking = useAskFirst()
  /** Files in her language that did not play by themselves in this play, nor
   * through the server's converter. */
  const unconverted = useRef(new Set<string>())
  /** Files whose server video proxy fallback was refused (e.g. 409) or
   * unreadable after a converter failure (#4050). */
  const proxyUnread = useRef(new Set<string>())
  const readerPath = useRef<{ attempt: string; path: DeliveryPath }>(undefined)
  function pathOf(attempt: string) {
    return readerPath.current?.attempt === attempt
      ? readerPath.current.path
      : 'direct'
  }
  const measuredAttempt = useRef<string>(undefined)
  function tellDelivery(shown: Source | undefined, result: DeliveryResult) {
    // An episode can end without a motion sample. Its countdown is not
    // time spent waiting for a picture, and completion proves no first frame.
    if (result === 'completed') timer.drop()
    const attempt = shown?.deliveryAttempt
    if (!attempt) return
    sendDelivery(props, deliveryOutcome(attempt, result, pathOf(attempt)))
  }
  /** What the converter or the proxy last failed with, by file (#5287). */
  const readerFailures = useRef(new Map<string, ReaderFailure>())
  /** The audio codec of each file whose tracks were read (#5287). */
  const audioCodecs = useRef(new Map<string, string>())
  /** Asks the converter again for the last film it did not give (#3391). */
  const givesAgain = useRef<ConversionProbe>(undefined)
  /** She chose the file that plays, not only its language. */
  const onlyThis = useRef(false)
  /** What was prepared beside the source on the screen and would not play in
   * her language: not prepared again when late files join the list. */
  const passedOver = useRef(new Set<string>())
  /** This play took back the files left out for lacking her language, with no
   * other left. */
  const takenBack = useRef(false)
  /** The files this play left for their voices, in order: whether each has none
   * that may play, and whether it has one of her other languages. */
  const leftVoices = useRef(
    new Map<string, { refused: boolean; hers: boolean }>(),
  )
  /** The search in her first language ended: it goes back to one of those. */
  const goesBack = useRef(false)
  // A later play may retry an unknown file, but never a known dub of an
  // original she asked for. A manual choice overrides the profile.
  const needsOriginal = (original?: readonly string[]) =>
    props.profile.preferredAudioLanguage === 'original' &&
    Boolean((original ?? listed.current.originalAudio)?.length) &&
    !selectedLanguage &&
    !avoided.current &&
    !exact.current?.anyAudio
  const backTo = () => {
    // Those are dubs, and only the original is looked for (#6109).
    if (!goesBack.current || mustSpeak.current || needsOriginal())
      return undefined
    const out = leftOut()
    const mayPlay = (id: string) =>
      !out.includes(id) && !blocked.current.has(id)
    return (
      [...leftVoices.current].find(
        ([id, { hers }]) => hers && mayPlay(id),
      )?.[0] ?? leftBefore().find(mayPlay)
    )
  }
  /** Every language of her list, in order. */
  const herLanguages = () =>
    audioOrder(audioList(props.profile), listed.current.originalAudio)
  /** The files that an earlier play read without the language it looked for, and
   * with another of hers (#6165). Not for a film that stopped: its
   * voices have their own turns. */
  function leftBefore() {
    if (keptVoices.current) return []
    const having = setAsideWith(browserStorage(), herLanguages())
    return filesOf(titleOf(props)).flatMap(({ fileId }) =>
      having.has(fileId) ? [fileId] : [],
    )
  }
  /** The files of the title known since an earlier play to lack the languages
   * this one needs (#4891). One she picked is hers, and so is what plays
   * once she asked for any language. */
  function asideFiles(): string[] {
    // A row marked "só em" is a pick of a quality too.
    if (takenBack.current || avoided.current || exact.current?.anyAudio)
      return []
    const back = backTo()
    const needed = neededLanguages(props, listed.current)
    const aside = setAsideForAll(browserStorage(), needed)
    return filesOf(titleOf(props)).flatMap(({ fileId }) =>
      (back ? fileId !== back : aside.has(fileId)) &&
      !failedFiles.current.has(fileId) &&
      !blocked.current.has(fileId) &&
      !isPicked(fileId)
        ? [fileId]
        : [],
    )
  }
  const othersListed = (but?: string) =>
    filesOf(titleOf(props)).some(({ fileId }) => fileId !== but)
  /** Whether a file of the title, `but` this one, may have a voice of `needed`:
   * one that says so or says nothing, or one that an addon has still to list. */
  function mayComeInHers(needed: readonly string[], but?: string) {
    if (mayHaveMore(titleOf(props))) return true
    const aside = setAsideForAll(browserStorage(), needed)
    const cap = capOf(maxResolution)
    return filesOf(titleOf(props)).some(
      (file) =>
        file.fileId !== but &&
        !aside.has(file.fileId) &&
        !isOut(file.fileId) &&
        !blocked.current.has(file.fileId) &&
        eligibleChallenger(file, cap) &&
        (needed.some((code) => speaks(file.audio, code)) || namesNone(file)),
    )
  }
  /** Whether a play that looks for her language leaves the kept link's file for
   * another that may have it: any, while nobody listed the title's files. */
  function leavesKept(kept: KeptSource) {
    if (takenBack.current || isPicked(kept.fileId)) return false
    const needed = neededLanguages(props, kept)
    const aside = setAsideForAll(browserStorage(), needed)
    // One that played by itself in another language waits for hers too (#2705).
    if (!aside.has(kept.fileId!) && !lacksAll(kept, needed)) return false
    // What is kept with the link names no other file: only what this page
    // listed, all of it, shows that none has hers.
    if (
      !needsOriginal(kept.originalAudio) &&
      othersListed(kept.fileId) &&
      !mayComeInHers(needed, kept.fileId)
    )
      return false
    listFiles(titleOf(props), [{ fileId: kept.fileId, audio: kept.audio }])
    return true
  }
  /** The languages of `asked` that `shown` was to have, and that its tracks
   * lack, are kept for the next plays, and all of `hers` when it has none of
   * them, as in the app (#4864). With one kept, so are
   * those of her list that it has: a later play knows which file to go back to
   * (#6165). A video of another length says nothing of the film's. */
  function keepAside(
    { fileId, audio, supplied }: Source,
    { tracks, duration }: FileTracks,
    asked: string | undefined,
    hers: readonly string[],
  ) {
    if (!fileId || supplied) return
    if (!props.episode && otherLength(props.details?.duration, duration)) return
    const lacks = (code: string) => lacksAudio(tracks, code)
    const lacked = [asked, ...hers].filter(
      (code): code is string =>
        code !== undefined &&
        (speaks(audio, code) || namesNone({ audio })) &&
        lacks(code),
    )
    if (lacked.length && hers.every(lacks)) lacked.push(...hers)
    const has = herLanguages().filter((code) =>
      dialogueOf(tracks).some(({ language }) => speaks([language ?? ''], code)),
    )
    keepLacking(browserStorage(), fileId, lacked, has)
  }
  /** Whether `shown`, whose voices are all of other languages, gives its place
   * to another file before its picture (#6130). One she picked is hers, and one
   * that came back with no other left plays, and says its language (#2703). */
  function givesWay(shown: Source, { tracks }: FileTracks) {
    const { fileId } = shown
    if (
      shown !== source ||
      !fileId ||
      shown.supplied ||
      shown.manual ||
      selectedLanguage ||
      (voice &&
        dialogueOf(tracks).some(({ language }) =>
          speaks([language ?? ''], voice),
        )) ||
      exact.current?.anyAudio ||
      pictured.current === shown.url ||
      isPicked(fileId)
    )
      return false
    const { profile } = props
    const original = shown.originalAudio ?? listed.current.originalAudio
    const lacks = (codes: readonly string[]) =>
      codes.length > 0 && codes.every((code) => lacksAudio(tracks, code))
    const refused =
      lacks(audioOrder(onlyAudio(profile) ?? [], original)) ||
      (needsOriginal(original) && lacks(original ?? []))
    const hers = !lacks(audioOrder(audioList(profile), original))
    const needed = neededLanguages(props, {
      ...listed.current,
      originalAudio: original,
    })
    // The original of another file did not play here: none goes on in a dub.
    const turns = keptVoices.current
    const bound = lacks(
      mustSpeak.current ??
        (turns && (turns.film || avoided.current) ? turns.left : []),
    )
    if (avoided.current && !bound) return false
    if (
      !refused &&
      !bound &&
      (takenBack.current ||
        goesBack.current ||
        !lacks(audioOrder([profile.preferredAudioLanguage], original)))
    )
      return false
    if (bound) {
      leftVoices.current.set(fileId, { refused: true, hers: false })
      void play(0, true, 'wrong_language')
      return true
    }
    if (
      leftVoices.current.size >= VOICE_LEAVES ||
      // A dub that says so comes after every file that may have hers.
      !setAsideForAll(browserStorage(), needed).has(fileId) ||
      !mayComeInHers(needed, fileId)
    ) {
      // Her next language, here or in a file it left (#2703).
      goesBack.current = !hers
      if (!refused && !backTo()) {
        goesBack.current = false
        return false
      }
    }
    leftVoices.current.set(fileId, { refused, hers })
    void play(0, true, 'wrong_language')
    return true
  }
  /** Somebody read the tracks of `file`, on the screen or prepared beside it.
   * Whether another file takes its place. */
  function tracksRead(file: string | undefined, read: FileTracks) {
    // The first is the one a browser plays by itself.
    const codec = read.tracks[0]?.codec
    if (file && codec) audioCodecs.current.set(file, codec)
    const shown = [replacement?.source, source].find(
      (each) => each && each.fileId === file,
    )
    if (!shown) return false
    keepAside(
      shown,
      read,
      selectedLanguage ?? automaticLanguage(props, listed.current),
      audioOrder(onlyAudio(props.profile) ?? [], listed.current.originalAudio),
    )
    return givesWay(shown, read)
  }
  /** Looks for the wanted language while another plays (#2704). */
  const seeking = useRef<LanguageSearch<string>>(undefined)
  const links = useRef<string[]>([])
  const blocked = useRef(new RestrictedFiles())
  function restrictions(listing?: Source) {
    const results: Record<number, AudioResult> = {}
    if (!listing) return results
    const available = new Set(listing.sources)
    for (const file of listing.sourceDetails ?? [])
      if (
        file.fileId
          ? blocked.current.has(file.fileId)
          : !available.has(file.next)
      )
        results[file.next] = 'restricted'
    return results
  }
  function restrict(listing: Source, next: number, id?: string) {
    if (id) blocked.current.add(id)
    const refused = restrictions(listing)
    refused[next] = 'restricted'
    setAudioResults((results) => ({ ...results, ...refused }))
    setSource(
      (now) =>
        now && {
          ...now,
          sources: now.sources.filter((n) => !refused[n]),
        },
    )
  }
  /** The question before another language than hers plays (#3940), once a
   * play that looks only for hers has no more to try. The server writes it
   * when it has no file left, and is asked when they ended here: `answered`
   * is its own answer to a play that looked for hers, which has it (#5287). */
  async function askedLanguage(
    answered?: unknown,
  ): Promise<AskedLanguage | undefined> {
    if (answered instanceof NoSource && answered.looked) return answered.asks
    const { profile } = props
    const acceptedAudio = onlyAudio(profile)
    const { marked, voice } = exact.current ?? {}
    if (!acceptedAudio || avoided.current || marked || voice) return
    try {
      await post(props, 'resolver', {
        audio: profile.preferredAudioLanguage,
        acceptedAudio,
        maxResolution: capOf(profile.maxResolution),
        capabilities: browserCapabilities(),
        browser: true,
        pickedQuality: false,
        failedFiles: leftOut(),
        blocked: [...blocked.current],
      })
    } catch (error) {
      if (error instanceof NoSource) return error.asks
      // The play already says why it ended; this only had more to offer.
      console.warn(
        'The languages of the title did not come',
        error instanceof PlaybackProblem ? error.code : kindOf(error),
      )
    }
    return undefined
  }
  /** Any language plays, for this viewing. */
  function acceptAnyLanguage() {
    const wanted =
      automaticLanguage(props, listed.current) ??
      props.profile.preferredAudioLanguage
    void requestPlay({ from: 0, avoid: wanted })
  }
  /** With only recordings left, the failure says so and offers them (#4331):
   * nothing else to say of it holds then. */
  function offeringRecordings(
    failed: Failure,
    { sourceDetails = [] }: Listing,
    tried = 0,
  ): Failure {
    const out = [failedFiles.current, preparing.current, blocked.current]
    const recordings = recordingsLeft(
      sourceDetails.filter(
        ({ fileId = '' }) => !out.some((s) => s.has(fileId)),
      ),
    )
    if (!recordings.length || failed.languages || failed.last) return failed
    const tries = failedFiles.current.size || tried
    const { message, actions } = resolverRecovery('camera_only', {
      episode: Boolean(props.episode),
      tried: tries,
    })
    const { mediaFailed, code, status, playEnd, resume } = failed
    // Her own limit: with nothing tried, nothing broke.
    const refused = !tries
    return {
      mediaFailed,
      code,
      status,
      playEnd,
      resume,
      refused,
      message,
      actions,
      recordings,
    }
  }
  /** The automatic attempts ended on `shown`: what else plays it, and the
   * files Real-Debrid did not block (#2762). `last` is what the search for
   * another file ended with. */
  async function ranOut(
    shown: Source,
    chosen?: number,
    error?: string,
    last?: unknown,
  ) {
    const turns = keptVoices.current
    const back = turns?.film
    if (
      back &&
      (shown.url !== back.source.url || turns?.lost) &&
      !mustSpeak.current &&
      !chosen &&
      !failure &&
      (!last || (last instanceof NoSource && !refuses(last))) &&
      !searched(back.source)
    ) {
      keptVoices.current = undefined
      setPending(false)
      setRecovering('')
      if (shown.url !== back.source.url) {
        show({
          ...back.source,
          missed: lostNote(turns, back.source) ?? back.source.missed,
        })
        checkpoint.retrySeek(back.at)
      }
      goesOnWith(back.source, shown.url === back.source.url)
      return
    }
    if (!shown.manual && !chosen) offerAutomatic(exact.current?.height)
    const refused = restrictions(shown)
    const left = {
      ...shown,
      sources: shown.sources.filter((n) => !refused[n]),
    }
    setSource(left)
    const failed = handoff(props, left, playbackResume(shown), {
      audio: selectedLanguage,
      blocked: Object.keys(refused).length,
      motor: engine.hasMotor(),
    })
    // With only the file she chose, that one is all there is to say.
    if (last || !shown.manual) failed.playEnd = endedBy(last)
    const why = lostWhy()
    if (!why && engine.motorSilent.current)
      return fail({ ...failed, message: MOTOR_LOST }, chosen, error)
    const lost = why && LOST_MESSAGES[why]
    failed.message = lost ?? failed.message
    if (why === 'no_decoder' || mustSpeak.current) {
      if (!lost)
        failed.message = shown.manual
          ? NO_VOICE.picked
          : NO_VOICE[mustSpeak.current ? 'original' : 'other']
      return fail(failed, chosen, error)
    }
    // Nor does a file of another kind or voice go past the disk.
    if (why === 'not_written') return fail(failed, chosen, error)
    if (
      exact.current &&
      (lastMedia.current === 'media_stalled' ||
        lastMedia.current === 'media_first_frame')
    )
      failed.offerAutomatic = true
    const offered = shown.supplied ? failed : offeringRecordings(failed, shown)
    if (offered.recordings) return fail(offered, chosen, error)
    if (shown.manual || shown.supplied || chosen || !onlyAudio(props.profile))
      return fail(failed, chosen, error)
    const version = revision.current
    setPending(true)
    const asked = await askedLanguage(last)
    if (version !== revision.current) return
    setPending(false)
    fail({ ...failed, ...asked }, chosen, error)
  }
  const preparing = useRef(new Set<string>())
  const scope = JSON.stringify(playScope(props))
  /** A source found while where she stopped could not be read (#2092). */
  const held = useRef<Source>(undefined)
  const listingScope = useRef(scope)
  const leaveListing = useEffectEvent(() => {
    generation.current++
    revision.current++
    controller.current?.abort()
    seeking.current?.stop()
    startup.current?.cancel()
    slowChange.current?.change.cancel()
    goingLinks.current.drop()
  })
  useEffect(() => {
    if (listingScope.current === scope) return
    listingScope.current = scope
    leaveListing()
    // The discarded read can no longer finish the old play or its retry.
    held.current = undefined
    setPending(false)
    setFailure((old) => (old?.position ? undefined : old))
  }, [scope])
  // Off Wi-Fi, a search that runs by itself stops (#2704).
  useEffect(
    () =>
      watchConnection(() => {
        if (!onWifi()) seeking.current?.stop()
      }),
    [],
  )
  /** Where she is, with the language a fallback stands in for (#2578). */
  function intended(shown: Source): PlaybackResume {
    const place = playbackResume(shown)
    return shown.preferredAudio
      ? { ...place, audio: shown.preferredAudio }
      : place
  }
  const stalled = useRef(0)
  /** The file whose search for another found none: it is all there is. */
  const onlyOne = useRef<string>(undefined)
  const searched = (shown: Source) => onlyOne.current === shown.url
  /** Whether no file is left in the voice of `shown`. */
  const isOnly = (shown: Source) => shown.remaining === 0 || searched(shown)
  /** How long the file at `url` has been tried since it first failed, and how
   * much of the film it gave meanwhile. */
  const trying = useRef<{ url: string; ms: number; gained: number }>(undefined)
  const [troubled, setTroubled] = useState<string>()
  function failsAgain(url?: string) {
    if (!url) return
    if (trying.current?.url !== url) trying.current = { url, ms: 0, gained: 0 }
    setTroubled(url)
  }
  const hadItsTime = (url?: string) =>
    trying.current !== undefined &&
    trying.current.url === url &&
    trying.current.ms >= TRYING_MS
  /** The wait for the only file, once it stopped at a place. */
  const [awaited, setAwaited] = useState<AwaitedFile>()
  /** The only file stopped, or broke on its way: it is waited for at the same
   * place (#6022). */
  function awaitsFile(shown: Source, video: HTMLVideoElement, broke: boolean) {
    // Not the element's own time, which a new load takes to the start.
    const at = checkpoint.position.current
    if (awaited?.url === shown.url && Math.abs(awaited.at - at) < 1) return
    if (hadItsTime(shown.url)) return ranOutOfTime(shown)
    failsAgain(shown.url)
    // It is told as stopped only after `QUIET_MS`.
    const since = startClock() - (broke ? 0 : QUIET_MS)
    setAwaited({ url: shown.url, at, video, since, broke })
    setRecovering(SAME_PLACE)
    recover('same_file')
    starts.retry()
  }
  /** Counts the time from `last`, and gives whether the file is well again. */
  const tryGoesOn = useEffectEvent((url: string, ms: number, from?: number) => {
    const now = trying.current
    if (now?.url !== url || source?.url !== url) return true
    const video = live()
    // A film she paused is not being tried.
    if (film.rests()) return false
    now.ms += ms
    const gained = (video?.currentTime ?? 0) - (from ?? Infinity)
    // More than that is a jump.
    if (gained > 0 && gained < (ms / 1000) * (video?.playbackRate ?? 1) + 1)
      now.gained += gained
    if (now.gained < GAINED_ENOUGH) return false
    trying.current = undefined
    // It may be looked beyond again, when it stops the next time.
    onlyOne.current = undefined
    return true
  })
  const placeNow = useEffectEvent(() => live()?.currentTime)
  useEffect(() => {
    if (!troubled) return
    let at = startClock()
    let place = placeNow()
    const timer = window.setInterval(() => {
      const now = startClock()
      if (tryGoesOn(troubled, now - at, place)) setTroubled(undefined)
      at = now
      place = placeNow()
    }, 1000)
    return () => window.clearInterval(timer)
  }, [troubled])
  /** The way of `shown` did not come back: the play ends, and says so. */
  function ranOutOfTime(shown: Source) {
    lostFilm.current = { url: shown.url, reason: 'source_failed' }
    mediaFailure('error')
    void ranOut(shown, torrents?.chosen, NOT_PLAYED)
  }
  /** The element whose film stopped or broke. */
  const stoppedOn = useRef<HTMLVideoElement>(undefined)
  /** Whether what broke is the way of a file that had played, and not the
   * file: its link, or the source of the Motor. */
  function brokeOnItsWay(shown: Source, trigger: MediaTrigger) {
    if (lostWhy() && lostFilm.current?.opening) return true
    if (pictured.current !== shown.url || changing) return false
    if (shown.container === 'remux')
      return Boolean(lostWhy() && lostFilm.current?.goOn)
    if (!stoppedOn.current) return false
    return (
      trigger === 'stalled' ||
      elementError() === 2 ||
      awaited?.url === shown.url
    )
  }
  /** Goes on with `shown` from the same place: there is no other. */
  function goesOnWith(shown: Source, attached = true) {
    onlyOne.current = shown.url
    if (shown.fileId) {
      setAside.current.delete(shown.fileId)
      unplayableHere.current.delete(shown.fileId)
    }
    links.current = links.current.filter((link) => link !== shown.linkId)
    if (shown.container === 'remux') {
      const goOn = lostFilm.current?.goOn
      lostFilm.current = undefined
      return goOn?.()
    }
    if (attached && stoppedOn.current)
      awaitsFile(shown, stoppedOn.current, Boolean(elementError()))
  }
  const retriedOpening = useRef(false)
  /** The film that another file was looked for beside, as it opened. */
  const slowOpening = useRef<string>(undefined)
  const [recovering, setRecovering] = useState('')
  /** What the loading screen says of the file that the debrid downloads. */
  const opensNote = () => preparingNote('opens', Boolean(props.episode))
  /** The question once nobody can tell how a download goes (#4669). */
  const [preparation, setPreparation] = useState<{
    choose: (choice: AfterLook) => void
  }>()
  /** Her answer; the question goes with it, or with `signal`. */
  async function choosesAfter(signal: AbortSignal) {
    setRecovering(UNKNOWN_PREPARATION)
    const answer = new Promise<AfterLook>((choose) =>
      setPreparation({ choose }),
    )
    const over = () => setPreparation(undefined)
    return Promise.race([answer, aborted(signal)]).finally(over)
  }
  /** "Assistir em outro idioma" (#2703): the files in her language stop, and
   * the best one in any other plays. */
  function watchAnotherLanguage() {
    if (looking) void requestPlay({ from: 0, avoid: looking })
  }
  function stopRecovery(choose: boolean) {
    dropBeside()
    asking.leave()
    setLooking(undefined)
    if (source && changing) return cancelPick(source)
    controller.current?.abort()
    if (source && pending && selectedSource) {
      revision.current++
      setSelectedSource(undefined)
      setPending(false)
      setRecovering('')
      return
    }
    if (!choose) return close()
    endPlay('left')
    revision.current++
    setPending(false)
    setRecovering('')
    setFailure({
      choosingAfterStop: true,
      mediaFailed: true,
      message: 'Escolha uma fonte para continuar.',
      actions: ['sources'],
      ...nativeOffer(props, source && intended(source)),
    })
  }
  /** She keeps what plays: the file on its way changes nothing, nor the
   * quality, unless she picked the one that plays. */
  function cancelPick(playing: Source, picksPlaying = false) {
    controller.current?.abort()
    revision.current++
    engine.activate(playing.url)
    setSelectedSource(undefined)
    setPending(false)
    setRecovering('')
    if (changing && !picksPlaying) endChoice('cancelled', changing.before)
    keepsFilm('cancelled')
  }
  /** The pick ended with the film as it was; `why` goes before what it says. */
  function keepsFilm(stage: 'failed' | 'cancelled', why = '') {
    setPicked((now) => {
      if (!now) return now
      const told = pickTold(now.pick, stage)
      const notice = [why, told.notice].filter(Boolean).join(' ')
      return { ...now, told: { ...told, notice } }
    })
    tellCopies()
    film.keep()
  }
  /** The player leaves the page, whatever it was doing. */
  function close() {
    offerAutomatic()
    generation.current++
    endPlay('left')
    stopSeeking()
    endAttempt()
    setLooking(undefined)
    setSelectedSource(undefined)
    engine.newAttempt()
    failedFiles.current.clear()
    learned.current.clear()
    tellCopies()
    links.current = []
    blocked.current.clear()
    preparing.current.clear()
    slow.current.cancelCheck()
    slow.current = new SlowFiles()
    setAside.current.clear()
    setFailure(undefined)
    setPicked(undefined)
    setSource(undefined)
    engine.activate('')
    asksAnew.current = false
    askFor()
    setVoice(undefined)
    viewed()
  }
  function show(chosen: Source, fromStart = false, language?: string) {
    setShownGeneration(++generation.current)
    // What the last play lost, and what it was tried for, says nothing of this.
    lostFilm.current = undefined
    onlyOne.current = undefined
    trying.current = undefined
    remember(language, true)
    setPicked(undefined)
    stopped.current = undefined
    starts.selected(chosen.proxy)
    trace.mute(Boolean(chosen.supplied))
    trace.note({
      step: 'source',
      reason: chosen.manual
        ? 'manual'
        : replaying.current
          ? 'kept'
          : chosen.replaced
            ? 'replacement'
            : 'automatic',
      format: chosen.container,
    })
    const { speed } = network()
    if (speed && !chosen.supplied && !replaying.current)
      trace.note({
        ...networkStep(speed, detailOf(chosen)),
        route: outcomeAttempt(chosen)?.route,
      })
    if (chosen.supplied) timer.drop()
    timer.via(
      replaying.current
        ? 'kept'
        : chosen.linkId
          ? 'debrid'
          : chosen.local
            ? 'torrent'
            : 'none',
    )
    if (attempt.current?.fileId !== chosen.fileId) {
      const next = outcomeAttempt(chosen)
      attempt.current = next && { ...next, began: began.current }
    }
    opens.current = {
      player: starts.stage('player'),
      buffering: starts.stage('buffering'),
    }
    // The same file tried again goes on with its time.
    if (begun.current?.url !== chosen.url) begun.current = beginning(chosen.url)
    engine.activate(chosen.url, retained.current?.fileId)
    // The play says what it switched on its own (#2052, #2092).
    const note = fromStart
      ? POSITION_FAILURE.fromStart
      : switchedNote(change.current)
    const refused = restrictions(chosen)
    setAudioResults((results) => ({ ...results, ...refused }))
    tellCopies()
    const height = heightOf(chosen)
    if (height && height >= (reduced.current ?? Infinity))
      reduced.current = undefined
    if (chosen.byHand) pickedFile.current = chosen.fileId
    const hers = herFile(chosen.sourceDetails)
    setSource({
      ...chosen,
      restoredHeight: reduced.current ? height : chosen.restoredHeight,
      standsFor: hers === chosen.fileId ? undefined : hers,
      sources: chosen.sources.filter((n) => !refused[n]),
      previous: chosen.previous ?? leftSource(change.current),
      note,
      otherQuality: qualityTold(chosen),
    })
  }
  /** Whether the title has the quality she picked. */
  function hasPicked({ sourceDetails = [], originalAudio }: Listing) {
    const { marked, voice } = exact.current ?? {}
    const wanted =
      marked ??
      voice ??
      automaticLanguage(props, { sourceDetails, originalAudio })
    return qualityHas(sourceDetails, {
      picked: exact.current?.height,
      languages: wanted ? [wanted] : [],
    })
  }
  /** What the player says of a file of another quality than the one she
   * picked, once for each quality it goes on to. */
  function qualityTold(chosen: Source) {
    const picked = exact.current?.height
    const detail = detailOf(chosen)
    if (picked === undefined || !detail || chosen.manual) return undefined
    const { resolution = 0 } = detail
    if (toldQuality.current === resolution) return undefined
    toldQuality.current = resolution
    return qualityNotice(picked, detail.resolution, hasPicked(chosen))
  }
  /** The list, fetched again while `shown` plays: a file keeps what was
   * found out about it, and the playing one its place. None when it came
   * empty. */
  function relist(
    shown: Source,
    previous: SourceDetail[],
    fresh: Pick<Source, 'sources' | 'sourceDetails'>,
    playing: string | undefined,
  ) {
    const files =
      fresh.sourceDetails?.filter(
        (d) => d.fileId && fresh.sources.includes(d.next),
      ) ?? []
    if (!files.length) return undefined
    slow.current.cancelCheck()
    const blockedIds = new Set(blocked.current)
    const sources = files
      .filter((d) => !blockedIds.has(d.fileId!))
      .map((d) => d.next)
    // Preserve results even when the provider omits a refused file.
    // Only fresh ranks belong to the selectable source list.
    let rank = Math.max(...fresh.sources)
    const kept = new Set(files.map((d) => d.fileId))
    for (const file of previous) {
      if (!file.fileId || kept.has(file.fileId)) continue
      kept.add(file.fileId)
      files.push({ ...file, next: ++rank })
    }
    const next = files.find((d) => d.fileId === playing)?.next ?? rank + 1
    setAudioResults((results) => {
      const byFile = new Map<string, AudioResult>()
      for (const { fileId, next } of previous)
        if (fileId && results[next]) byFile.set(fileId, results[next])
      const mapped: Record<number, AudioResult> = {}
      for (const file of files) {
        const old = byFile.get(file.fileId!)
        if (blockedIds.has(file.fileId!)) mapped[file.next] = 'restricted'
        else if (old) mapped[file.next] = old
      }
      return mapped
    })
    const listing = { next, sources, sourceDetails: files }
    setSource((now) => now && { ...now, ...listing })
    return { ...shown, ...listing }
  }
  /** The rest of an unfinished list, once every addon answered (#3239):
   * `shown` plays on, and without it the list stays as it was. */
  async function restOfList(
    shown: Source,
    version: number,
    recovery: Omit<RecoveryOptions, 'trace'>,
  ) {
    if (!shown.more) return
    const cap = capOf(maxResolution)
    const asking = {
      ...recovery,
      manual: undefined,
      failedFiles: [...recovery.failedFiles],
      skipped: () => undefined,
      trace: trace.begin('selection'),
    }
    const whole = await engine
      .confirm(cap, shown.fileId, asking, { list: true })
      .catch(() => undefined)
    if (whole && version === revision.current)
      relist(shown, shown.sourceDetails ?? [], whole, shown.fileId)
  }
  const [offer, setOffer] = useState<{
    language: string
    offer: LanguageOffer<string>
  }>()
  /** The file the search was started for, and whether she declined one. */
  const soughtFor = useRef<string>(undefined)
  const declined = useRef(false)
  function stopSeeking() {
    seeking.current?.stop()
    seeking.current = undefined
    setOffer(undefined)
  }
  function seekBeside(shown: Source, wanted: string) {
    if (declined.current || !shown.fileId) return
    stopSeeking()
    soughtFor.current = shown.fileId
    seeking.current = searchLanguage<string>({
      automatic: onWifi(),
      round: (signal) => languageRound(shown, wanted, signal),
      // The question's time is the line's: Voz still asks it (#3186).
      show: (next) =>
        setOffer((now) =>
          next
            ? { language: wanted, offer: next }
            : now?.offer.status === 'ask'
              ? now
              : undefined,
        ),
      // The round let go of it already: a switch opens it again.
      close: () => undefined,
      timers: browserTimers,
    })
  }
  /** The other language's first frame: it may not be the one she wanted. */
  function seekPreferred() {
    if (!source || source.manual || source.fileId === soughtFor.current) return
    // A quality she picked was looked for in all of hers already.
    if (exact.current?.anyAudio) return
    const last = previousPlay(props)
    const wanted = automaticLanguage(props, listed.current)
    if (
      !wanted ||
      !source.audio?.length ||
      speaks(source.audio, wanted) ||
      (last.picked && last.fileId === source.fileId)
    )
      return
    seekBeside(source, wanted)
  }
  /** What a request for one file beside the one that plays says of itself. */
  const besideRecovery = (signal: AbortSignal): RecoveryOptions => ({
    signal,
    manual: true,
    // The server numbers the list by these too (#3359).
    avoidAudio: avoided.current,
    exact: exact.current,
    requestedAudio: exact.current?.voice,
    links: [],
    failedFiles: [],
    blocked: blocked.current,
    preparingOnly: () => false,
    progress: () => undefined,
    skipped: () => undefined,
    listed: () => undefined,
    exclude(id, reason) {
      if (reason === 'file_stalled') setAside.current.add(id)
      if (reason !== 'file_restricted') return
      blocked.current.add(id)
      learned.current.failed({ fileId: id }, reason)
    },
    trace: trace.begin('replacement'),
  })
  /** One round: the list again, and its files in `wanted` that are new, had
   * no peers or were still being prepared, four at once. Gives the id of one
   * that opened. */
  async function languageRound(
    shown: Source,
    wanted: string,
    signal: AbortSignal,
  ) {
    const cap = capOf(maxResolution)
    const recovery = {
      ...besideRecovery(signal),
      avoidAudio: undefined,
      requestedAudio: wanted,
    }
    const fresh = await engine.refresh(cap, {
      ...recovery,
      trace: trace.begin('selection'),
    })
    signal.throwIfAborted()
    const seen = new Set([shown.fileId])
    const aside = setAsideFor(browserStorage(), wanted)
    const candidates = (fresh.sourceDetails ?? []).filter((d) => {
      const id = d.fileId
      if (!id || seen.has(id) || !fresh.sources.includes(d.next)) return false
      seen.add(id)
      return (
        speaks(d.audio, wanted) &&
        !d.toFetch &&
        eligibleChallenger(d, cap, pinnedHeight()) &&
        !blocked.current.has(id) &&
        !slow.current.passes(d) &&
        !setAside.current.has(id) &&
        !aside.has(id) &&
        (!failedFiles.current.has(id) || engine.peerless(id))
      )
    })
    if (!candidates.length) return undefined
    const won = await raceSources({
      candidates,
      height: (d) => d.resolution,
      needed: neededHeight(pinnedHeight(), cap),
      hers: () => true,
      atOnce: CHECKED_BESIDE,
      signal,
      prepare: async (d, stop) => {
        const found = await engine.resolve(d.next - 1, cap, {
          ...recovery,
          signal: AbortSignal.any([stop, signal]),
          expectedFile: d.fileId,
          trace: trace.begin('replacement'),
        })
        if (found.fileId !== d.fileId) throw new NoSource()
        return found
      },
      fatal: notOfAFile,
      failed: (d) => {
        if (!engine.peerless(d.fileId!)) failFile(d.fileId!)
      },
    }).catch(() => undefined)
    signal.throwIfAborted()
    // A switch opens it again: nothing is held while she decides.
    engine.activate(shown.url)
    if (!won) return undefined
    relist(shown, shown.sourceDetails ?? [], fresh, shown.fileId)
    failedFiles.current.delete(won.candidate.fileId!)
    return won.candidate.fileId
  }
  /** "Trocar para alemão", or "Tentar em alemão". */
  function acceptLanguage() {
    if (!offer) return
    if (offer.offer.status === 'ask') return seeking.current?.ask()
    const id = seeking.current?.take()
    const file = source?.sourceDetails?.find((d) => d.fileId === id)
    if (file)
      void requestPlay({
        from: file.next - 1,
        manual: true,
        requestedAudio: offer.language,
      })
  }
  function declineLanguage() {
    declined.current = true
    stopSeeking()
  }
  /** Closing the line ends the search, and no other starts here (#2704); what
   * it found, or its question, stays in Voz (#3186). */
  function closeOffer() {
    if (offer?.offer.status === 'searching') declineLanguage()
    else declined.current = true
  }
  /** The Casa took her out: the film ends, and says why. */
  function leftCasa() {
    dropSlow()
    replaying.current = false
    held.current = undefined
    controller.current?.abort()
    stopSeeking()
    revision.current++
    forgetLink(browserStorage(), key)
    forgetFiles(browserStorage())
    setPending(false)
    setRecovering('')
    setSource(undefined)
    fail({
      mediaFailed: false,
      refused: true,
      ...(props.shared ? LEFT_HOUSEHOLD.browser : LEFT_HOUSEHOLD.account),
    })
  }
  /** Where she stopped, then the source; a failed read keeps the source
   * and waits for her choice, and nothing saved is touched. */
  async function resume(chosen: Source, version: number) {
    const play = controller.current?.signal
    if (!play || play.aborted || version !== revision.current) return
    const read = starts.stage('progress')
    const limit = new AbortController()
    const signal = AbortSignal.any([play, limit.signal])
    const deadline = window.setTimeout(
      () => limit.abort(new DOMException('late', 'TimeoutError')),
      LINK_WAIT_MS,
    )
    try {
      await Promise.race([
        restore(leftCasa, undefined, signal),
        aborted(signal),
      ]).finally(() => window.clearTimeout(deadline))
      read()
    } catch (error) {
      if (play.aborted || version !== revision.current) return
      if (error instanceof LeftHousehold) return leftCasa()
      trace.note({
        step: 'progress',
        reason: limit.signal.aborted ? 'network_timeout' : kindOf(error),
      })
      held.current = chosen
      // From here the wait is hers.
      timer.drop()
      starts.asks()
      setFailure({
        mediaFailed: false,
        position: true,
        message: POSITION_FAILURE.message,
      })
      return
    }
    if (version === revision.current) show(chosen)
  }
  /** The file whose film the server's converter has yet to give, and since
   * when. */
  const [converting, setConverting] = useState<string>()
  /** `first` stays on the screen, and what was prepared beside it goes. */
  function leaveBeside(left: Beside) {
    beside.current = undefined
    setReplacement(undefined)
    engine.activate(left.first.url)
    left.settle()
  }
  function cancelRescue() {
    dropSlow()
    stopRescue()
  }
  /** She paused or jumped: what is on its way is looked for anew, and a file that
   * is ready stays. */
  function holdRescue() {
    if (!slowChange.current?.change.holds) interruptSlow()
    stopRescue()
  }
  /** The film stopped, or went on, by itself: what is on its way goes, and is
   * not taken for something she did. */
  function dropRescue() {
    if (!slowChange.current?.change.holds) dropSlow()
    stopRescue()
  }
  function stopRescue() {
    if (!rescue.current) return
    rescue.current.cancel()
    rescue.current = undefined
    if (beside.current) leaveBeside(beside.current)
  }
  function dropBeside() {
    cancelRescue()
    startup.current?.cancel()
    startup.current = undefined
    if (beside.current) leaveBeside(beside.current)
  }
  /** Whether `file` may play here by itself: any may once she asked for
   * another language than hers, and the one of a row marked "só em". With a
   * voice she picked, no other, unless it is the `turn` of another one now. */
  function accepts(file: SourceDetail, turn?: string) {
    const { marked, voice } = exact.current ?? {}
    if (turn && speaks(file.audio, turn)) return true
    if (voice) return speaks(file.audio, voice) || namesNone(file)
    return (
      Boolean(avoided.current) ||
      Boolean(marked && speaks(file.audio, marked)) ||
      mayStart(props, file, listed.current.originalAudio)
    )
  }
  /** Those of `files` that may be prepared beside `first`: in the same language, and
   * not tried yet. */
  function besideFiles(
    first: Source,
    files: Source['sourceDetails'],
    wanted?: string,
  ) {
    const cap = capOf(maxResolution)
    const exactHeight =
      props.episode &&
      episodeTap.current !== undefined &&
      !exact.current?.anyAudio
        ? undefined
        : exact.current?.height
    const visible = output()
    const seen = new Set([first.fileId, ...asideFiles()])
    const out = [failedFiles, preparing, setAside, blocked, passedOver]
    const refused = (id: string) => out.some((ids) => ids.current.has(id))
    const left = tiersOf(files ?? [], wanted)
      .flat()
      .filter((d) => {
        if (
          !opensBeside(d, refused, cap, exactHeight, visible) ||
          !d.fileId ||
          seen.has(d.fileId)
        )
          return false
        seen.add(d.fileId)
        return (
          first.sources.includes(d.next) &&
          !slow.current.passes(d) &&
          keepsLanguage(d.audio, first.audio, wanted) &&
          accepts(d)
        )
      })
    // Nobody reads one prepared here: what names no language waits for hers.
    const hers = left.some((d) => wanted && speaks(d.audio, wanted))
    return hers ? left.filter((d) => !namesNone(d)) : left
  }
  /** `silent`: beside a film that needs no conversion, where nothing came. */
  function nextBeside(silent = false) {
    if (
      !source ||
      source.manual ||
      source.supplied ||
      pending ||
      failure ||
      (!props.episode && !silent && live()?.buffered.length)
    )
      return
    // A picture is no silence, and the player may be waiting for her answer.
    if (silent && (asking.on() || (live()?.readyState ?? 0) > 1)) return
    const first = source
    const last = previousPlay(props)
    if (last.picked && last.fileId === first.fileId) return
    const wanted = avoided.current ? undefined : languageNow()
    const enough = neededHeight(undefined, capOf(maxResolution))
    const needed = neededHeight(exact.current?.height, capOf(maxResolution))
    const files = besideFiles(first, first.sourceDetails, wanted)
      .filter((detail) => !episodeFiles.current.has(detail.fileId!))
      .filter((d) => mayOpenBeside(d.resolution, heightOf(first), enough))
      .filter(({ resolution }) => !silent || isEnough(resolution, needed))
      .map((detail) => ({ first, detail, wanted, silent }))
    if (retained.current) {
      const open = files.find(
        ({ detail }) => detail.fileId === retained.current?.fileId,
      )
      if (open) return [open]
      retained.current.drop()
      retained.current = undefined
    }
    return files
  }

  /** The language `playing` is heard in, by its tracks or its only voice. */
  function heardIn(playing: Source | undefined) {
    const tracks = (live() as { audioTracks?: Tracks } | null)?.audioTracks
    return (
      (tracks && Array.from(tracks).find((track) => track.enabled)?.language) ||
      (audioHint(playing)
        ? (playing?.audio?.[0] ?? audioHint(playing) ?? undefined)
        : undefined)
    )
  }
  /** The voices that may take over from `playing` when it stops, in their turn,
   * with a quality remembered from another play. Every way of going on asks
   * here. For a profile that asks for the original, the originals and then what
   * it heard; for any other, what was heard and then the originals. Never one
   * she left. A file that showed no picture keeps the turns of the one before. */
  function voicesAfter(playing: Source): KeptVoices | undefined {
    const { current } = exact
    if (current?.anyAudio) return undefined
    if (keptVoices.current && pictured.current !== playing.url)
      return keptVoices.current
    if (!current) return undefined
    const { profile } = props
    const known = playing.originalAudio ?? listed.current.originalAudio ?? []
    const picked = current.voice ?? voice
    const asksOriginal =
      !picked &&
      (profile.preferredAudioLanguage === 'original' ||
        onlyOriginal(onlyAudio(profile)))
    // What its reader said or she turned to tells the voices of one file apart.
    const said = film.speaks()
    const heard =
      (said && namesLanguage(said) ? said : heardIn(playing)) ?? picked
    if (!heard && props.episode && !asksOriginal) return undefined
    // After "Assistir em outro idioma" she accepted the replacement.
    // Keep that voice on a stall, even with an original-first profile.
    const mine =
      (!asksOriginal || avoided.current) && heard && heard !== picked
        ? [heard]
        : []
    const hers = [...known, ...mine].filter(
      (code) => avoided.current || acceptsAudio(profile, [code], known),
    )
    const order = asksOriginal || !heard ? hers : [heard, ...hers]
    const turns = new Map(order.map((code) => [language(code), code] as const))
    if (avoided.current) turns.delete(language(avoided.current))
    if (!turns.size) return undefined
    return { left: [...turns.values()], lost: asksOriginal ? undefined : heard }
  }
  /** The same for a film that stalls with no quality remembered (#6160), as in
   * the app: the voice she picked, the original and the profile's, but never one
   * she left. One that only played may be a dub of the last resort. The same order applies before the first picture. */
  function voicesOfStall(playing: Source): KeptVoices | undefined {
    const [original] =
      playing.originalAudio ?? listed.current.originalAudio ?? []
    if (props.episode || !original) return undefined
    const profiles = automaticLanguage(props, listed.current)
    // After consent, keep the replacement she was hearing.
    const accepted = avoided.current ? heardIn(playing) : undefined
    const turns = [voice, original, profiles, accepted].flatMap((code) =>
      code ? [[language(code), code] as const] : [],
    )
    const left = new Map(turns)
    if (avoided.current) left.delete(language(avoided.current))
    if (!left.size) return
    return {
      left: [...left.values()],
      film:
        pictured.current === playing.url && !searched(playing) && !exact.current
          ? { source: playing, at: playbackResume(playing).position / 1000 }
          : undefined,
    }
  }
  /** The listed files that may still take the place of `playing`. */
  const othersLeft = (playing: Source) =>
    (playing.sourceDetails ?? []).filter(
      (file) =>
        file.fileId &&
        file.fileId !== playing.fileId &&
        !leftOut().includes(file.fileId) &&
        !blocked.current.has(file.fileId) &&
        !file.camera &&
        !file.unplayable,
    )
  /** The first of those voices that a listed file still has. */
  const voiceLeft = (playing: Source, { left }: KeptVoices) =>
    left.find((code) =>
      othersLeft(playing).some(
        (file) => !file.assumedAudio && speaks(file.audio, code),
      ),
    )
  /** Whether a listed file that says no voice may still take over: a search can
   * leave one aside for a file in the voice it looks for (#6053). Not one that
   * this browser read, and that has none of them (#4891). */
  function silentLeft(playing: Source) {
    if (props.profile.onlyAudioLanguages) return false
    const height = exact.current?.height
    const needed = voicesAfter(playing)?.left ?? neededLanguages(props, playing)
    const lacking = setAsideForAll(browserStorage(), needed)
    return othersLeft(playing).some(
      (file) =>
        statesNone(file) &&
        (!height || file.resolution === height) &&
        !lacking.has(file.fileId!),
    )
  }
  /** What is said when `found` speaks another voice than the one that was lost. */
  const lostNote = (kept: KeptVoices | undefined, found: Source) =>
    kept?.lost && found.audio?.length && !speaks(found.audio, kept.lost)
      ? missedNote(kept.lost, onlyLanguage(found.audio))
      : undefined

  /** Whether `file` is the one she chose, and no other takes its place. One
   * that only came with a voice she picked leaves its turn to the others. */
  const isHers = (file: Source) =>
    Boolean(file.manual && (file.byHand || !voicesAfter(file)))
  /** Whether nothing may take the place of `shown`, not even a file that states
   * no voice (#6053) or one in another that may take its turn (#5985). */
  function noOther(shown: Source) {
    if (searched(shown)) return true
    if (shown.remaining !== 0 || silentLeft(shown)) return false
    const kept = voicesAfter(shown)
    return !(kept && voiceLeft(shown, kept) !== undefined)
  }
  /** Whether the film waits for `shown`, and no other file is looked for. */
  const waitsFor = (shown: Source) => isHers(shown) || noOther(shown)
  const waitsNow = useRef(false)

  /** Whether another file began to open beside the one that stops. */
  function rescueVideo(file: string | undefined) {
    if (
      !source ||
      !file ||
      source.fileId !== file ||
      source.supplied ||
      (props.episode &&
        source.container === 'remux' &&
        (source.manual || retriedOpening.current)) ||
      pending ||
      failure ||
      beside.current ||
      slowChange.current ||
      !slow.current.mayLeave(source) ||
      rescue.current ||
      rescueCount.current >= CHANGES
    )
      return false
    // A picture that stands still with the film there is the browser's doing:
    // the Motor plays this same file first (#6033). A link that is slow would
    // be as slow through it, so there another file gets ready.
    const video = live()
    if (
      source.throughMotor &&
      leftAlone.current !== source.throughMotor &&
      video &&
      !starves(video)
    )
      return false
    const kept = voicesAfter(source)
    const wanted = kept
      ? voiceLeft(source, kept)
      : props.episode
        ? (voice ??
          exact.current?.marked ??
          exact.current?.voice ??
          audioHint(source) ??
          languageNow())
        : (source.originalAudio?.[0] ?? listed.current.originalAudio?.[0])
    if (!wanted) return false
    const choices = besidesSlow(
      source,
      wanted,
      undefined,
      kept && wanted,
    ).filter((detail) => speaks(detail.audio, wanted))
    const height = heightOf(source)
    const same = ofQuality(choices, height, wanted)
    const lower = ofQuality(choices, nextDown(choices, height, wanted), wanted)
    // Reserve the last probe for the next quality before the budget runs out.
    const ordered =
      height === undefined
        ? choices
        : [...(lower.length ? same.slice(0, PROBE_LIMIT - 1) : same), ...lower]
    const files = ordered.map((detail) => ({
      first: source,
      detail,
      wanted,
      silent: false,
    }))
    if (!files.length) return false
    if (offer?.offer.status === 'searching') stopSeeking()
    rescueCount.current++
    const attempt = startPlayback(() => files, wanted, kept)
    rescue.current = attempt
    void attempt.probe()
    return true
  }

  function startPlayback(
    next: () => ReturnType<typeof nextBeside>,
    original?: string,
    kept?: KeptVoices,
    silent?: () => ReturnType<typeof nextBeside>,
  ) {
    const tap = episodeTap.current
    const automatic = Boolean(
      !original &&
      props.episode &&
      source &&
      !source.manual &&
      !source.supplied &&
      !exact.current?.anyAudio &&
      tap !== undefined,
    )
    return playbackAttempt<
      NonNullable<ReturnType<typeof nextBeside>>[number],
      Source,
      MediaTrigger
    >({
      next,
      silent,
      episode:
        automatic && tap !== undefined && source
          ? {
              elapsed: () => startClock() - tap,
              foreground: heightOf(source),
              height: ({ detail }) => detail.resolution,
              hers: ({ detail, wanted }) =>
                !wanted || speaks(detail.audio, wanted),
              needed: neededHeight(undefined, capOf(maxResolution)),
            }
          : undefined,
      key: ({ detail }) => detail.fileId!,
      prepare: ({ first, detail, wanted, silent }, signal) => {
        if (automatic) {
          if (first.fileId) episodeFiles.current.add(first.fileId)
          episodeFiles.current.add(detail.fileId!)
        }
        if (!beside.current) {
          let settle = () => {}
          const stays = new Promise<void>((resolve) => (settle = resolve))
          beside.current = { first, began: performance.now(), stays, settle }
          if (!original) trace.note({ step: 'conversion', reason: 'slow' })
        }
        return openBeside(
          beside.current,
          detail,
          wanted,
          signal,
          undefined,
          (automatic || silent) &&
            onlyOriginal(onlyAudio(props.profile)) &&
            !avoided.current
            ? wanted
            : original,
        )
      },
      rejected: ({ detail, first }, error) =>
        rejectBeside(first, detail, error),
      idle: () => {
        if (original) {
          rescue.current = undefined
          if (beside.current) void recheckPreparing(beside.current.first)
        }
        if (beside.current) leaveBeside(beside.current)
      },
      refusal: (found) => {
        const loading = beside.current?.loading
        if (loading && loading.file === found.fileId && loading.wrongLength?.())
          return new PreviewFailure('unconfirmed')
      },
      discard: (found) => found.converted?.leave(),
      won: (found, failed) => {
        if (original) {
          rescue.current = undefined
          const first = beside.current!.first
          const height = heightOf(found)
          slow.current.left(
            first.fileId,
            height && height < (heightOf(first) ?? 0) ? height : undefined,
          )
          reduces(height)
        }
        playBeside(
          beside.current!,
          kept ? { ...found, missed: lostNote(kept, found) } : found,
          original ? 'stalled' : failed,
          original,
        )
      },
      playing: () => {
        if (beside.current) leaveBeside(beside.current)
      },
    })
  }
  /** `detail`, prepared beside `first`, does not play. False when no other
   * file would. */
  function rejectBeside(
    first: Source,
    detail: SourceDetail,
    error: unknown,
    early = false,
    restoring = false,
  ) {
    if (notOfAFile(error)) return false
    // The one that gets ready then is another.
    if (!early) {
      setReplacement(undefined)
      engine.activate(first.url)
    }
    const id = detail.fileId!
    // Neither says anything of the file: it did not fail (#4669).
    if (error instanceof TooSlow || error instanceof TooLate) {
      // An upgrade that missed its deadline may recover after backoff.
      // Keep it out of ordinary fallback searches until then.
      if (restoring || error instanceof TooSlow) slow.current.files.add(id)
      else setAside.current.add(id)
      return true
    }
    const result = fileFailure(error)
    if (result === 'restricted') restrict(first, detail.next, id)
    if (result === 'incompatible') unplayableHere.current.add(id)
    if (result === 'unconfirmed' || error instanceof WrongVoice)
      passedOver.current.add(id)
    else if (error instanceof PlaybackProblem && error.code === 'preparing')
      awaitCopy(id)
    else if (error instanceof PreviewFailure && error.lost)
      setAside.current.add(id)
    else if (error instanceof PreviewError && error.isExpired) {
      if (!slow.current.renews(id)) setAside.current.add(id)
    } else if (restoring && error instanceof PreviewError && error.code === 2)
      // The connection dropped: it is tried again later.
      setAside.current.add(id)
    else {
      // The stop that set it aside said less than this.
      if (restoring) setAside.current.delete(id)
      failFile(id)
    }
    return true
  }
  /** The server gets a file ready. */
  function prepares<T>(answer: Promise<T>) {
    return answer.finally(starts.stage('preparation'))
  }
  /** Asks for the link of a file that gets ready beside the film. */
  const linkBeside = (
    { next, fileId, resolution }: SourceDetail,
    signal: AbortSignal,
    original?: string,
    alignmentPreview = false,
  ): GoingLink =>
    new GoingLink(
      fileId!,
      (going) =>
        prepares(
          engine.resolve(next - 1, maxResolution, {
            ...besideRecovery(going),
            alignmentPreview,
            ...(resolution &&
              exact.current?.anyAudio && {
                exact: { ...exact.current, height: resolution },
              }),
            ...(original && { requestedAudio: original }),
            failedFiles: [...failedFiles.current],
            expectedFile: fileId,
          }),
        ),
      signal,
    )
  /** The file, once its hidden player has a picture. */
  async function openBeside(
    mine: Pick<Beside, 'loading' | 'link'> &
      Partial<Pick<SlowChanging, 'links'>>,
    detail: SourceDetail,
    wanted: string | undefined,
    signal: AbortSignal,
    placed?: (video: HTMLVideoElement) => void,
    original?: string,
  ) {
    const { fileId, resolution } = detail
    const ready = retained.current
    retained.current = undefined
    const own = mine.links?.get(fileId!)
    if (ready && (own || ready.fileId !== fileId)) ready.drop()
    const taken = ready?.fileId === fileId ? ready : undefined
    const link = own ?? taken ?? linkBeside(detail, signal, original)
    mine.link = link
    if (link === ready) void link.takes(signal)
    const answer = await link.found
    signal.throwIfAborted()
    // Its player says why it came as soon as it is the one on the screen.
    const found: Source = placed ? { ...answer, previous: 'slow' } : answer
    if (
      found.fileId !== fileId ||
      (original &&
        (guessedAudio(found) ||
          !speaks(found.audio ?? detailOf(found)?.audio, original)))
    ) {
      found.converted?.leave()
      throw new NoSource()
    }
    const failed = await loadBeside(mine, found, wanted, signal, {
      placed,
      quality: placed
        ? resolution
        : props.episode &&
            episodeTap.current !== undefined &&
            !exact.current?.anyAudio
          ? undefined
          : (source ? ceilingBeside(source) : pinnedHeight()) && resolution,
      original,
    })
    if (!failed && !signal.aborted) return found
    if (link === ready) link.drop()
    else if (!link.isFree) found.converted?.leave()
    signal.throwIfAborted()
    throw failed!
  }
  function wrongLength(video: HTMLVideoElement, compare = false) {
    const runtime = props.episode?.runtime
    const film = compare && live()
    if (
      episodeLength(video, runtime) !== 'short' &&
      !(
        film &&
        lastsOther(
          episodeSeconds(video, runtime),
          episodeSeconds(film, runtime),
          film.currentTime,
        )
      )
    )
      return false
    trace.note({ step: 'slow', reason: 'wrong_length', route: 'link' })
    return true
  }
  /** Why the hidden player of `found` shows no picture, if it does not. */
  async function loadBeside(
    mine: Pick<Beside, 'loading'>,
    found: Source,
    wanted: string | undefined,
    signal: AbortSignal,
    {
      placed,
      quality,
      original,
    }: {
      original?: string
      placed?: (video: HTMLVideoElement) => void
      quality?: number
    } = {},
  ) {
    const { converted, fileId, selfSufficient } = found
    // Without its converted version the browser plays the first track, whose
    // language nobody knows.
    if (wanted && converted && !converted.oneLanguage && !selfSufficient) {
      if (!(await converted.ask())) return new PreviewFailure('unconfirmed')
      if (signal.aborted) return undefined
    }
    return new Promise<PreviewFailure | undefined>((finish) => {
      const check = previewCheck(
        found,
        (video) => wrongLength(video, Boolean(original)),
        placed ? wanted : original,
        finish,
        () => {},
        quality,
        original && !placed
          ? (video) => handoffFailure(found, video, original, [original])
          : undefined,
      )
      const over = AbortSignal.any([
        signal,
        AbortSignal.timeout(RESOLVER_TIMEOUT_MS),
      ])
      over.addEventListener('abort', () => check(undefined, true), {
        once: true,
      })
      mine.loading = {
        file: fileId!,
        refuse: () => finish(new PreviewFailure('unconfirmed')),
      }
      setReplacement({
        source: found,
        placed,
        check(video) {
          if (video && mine.loading && mine.loading.file === fileId)
            mine.loading.wrongLength = () =>
              wrongLength(video, Boolean(original))
          check(video)
        },
      })
    })
  }
  /** Each look at the film: a file that arrives slower than it plays gives way
   * before the film stops (#5001). `goes`: it is to play, and she did not
   * jump just now. */
  function followSlow(
    now: number,
    film: FilmLook,
    {
      goes,
      reads,
      stands,
      paused,
    }: { goes: boolean; reads: boolean; stands: boolean; paused: boolean },
  ) {
    if (isNotTheFilm(film)) return
    slow.current.sees(film)
    // It filled again: a later fall has a search of its own.
    if (source && playsHerPick(source) && film.held >= PLENTY_MS * film.speed) {
      slow.current.recovers()
      rescueCount.current = 0
    }
    const { current } = slowChange
    if (current) {
      // She paused, jumped or turned to another voice: it is looked at anew. A
      // file that is ready stays, but for another voice.
      if (current.voice !== spokenNow()) return dropSlow()
      const { change } = current
      if (!goes && !change.holds) return paused ? interruptSlow() : dropSlow()
      change.look(now, film, stands && !paused, paused)
      // With the film well again, only a better file takes the place of the
      // ready one.
      if (!change.parked) return slow.current.watch.again()
    }
    // An upgrade that could not be proved has another chance once the network
    // that allows none is left.
    if (!comparisonsAllowed()) slow.current.forgetRises()
    const free =
      goes &&
      !beside.current &&
      !rescue.current &&
      source !== undefined &&
      !source.supplied &&
      // A file that came with a voice she picked stays. The one she picked
      // itself leaves only as it stops.
      (!source.manual || source.byHand === true) &&
      !pending &&
      !failure &&
      // A slow start has its own rule (#3242).
      pictured.current === source.url &&
      converting !== source.fileId
    const counts = free && reads
    const measuring = network().almost(now, film)
    if (
      slow.current.watch.slow(
        now,
        film,
        counts,
        measuring ||
          !source ||
          Boolean(current) ||
          !slow.current.mayLeave(source) ||
          slow.current.waits(now, film),
      )
    )
      return leaveSlow(source!, now)
    // A player that holds all it may reads no more.
    const full = free && film.held >= PLENTY_MS * film.speed
    if (measuring || !(counts || full) || !source) return
    const height = heightOf(source)
    const ceiling = exact.current?.height
    if (!height || playsHerPick(source)) return
    const hers = source.sourceDetails?.find((d) => d.fileId === herFile())
    if (!hers && ceiling && height >= ceiling) return
    const voice = spokenNow() ?? wantedAudio()
    if (
      !voice ||
      !speaks(source.originalAudio ?? listed.current.originalAudio, voice)
    )
      return
    // One that proves nothing itself opens no other.
    if (!slow.current.mayRise(source.fileId)) return
    const comparable = comparableFilm(source, voice)
    if (
      !comparable ||
      comparable.read.allowed?.(comparable.film, film.at) === false
    )
      return
    const restore = slow.current.restore(
      now,
      film,
      true,
      height,
      besidesSlow(source, voice, hers ? 'hers' : 'higher').filter((file) =>
        speaks(file.audio, voice),
      ),
      hers?.resolution ?? (ceiling && 'higher'),
    )
    if (!restore) return
    dropSlow()
    leaveSlow(source!, now, restore)
  }
  /** What the network brings, by a film that the browser reads by itself from
   * the debrid, with nothing else on its way (#5448). */
  function measureNetwork(
    now: number,
    film: FilmLook,
    video: HTMLVideoElement,
    counts: boolean,
  ) {
    const alone =
      source?.linkId !== undefined &&
      readsAlone(video, source.url) &&
      !beside.current &&
      !rescue.current &&
      converting !== source.fileId &&
      (!slowChange.current || slowChange.current.change.parked) &&
      !pending &&
      !failure
    measure(() => {
      const sample = deliveryOf(video)
      network().delivery = sample
      const attempt = source?.deliveryAttempt
      if (
        !attempt ||
        measuredAttempt.current === attempt ||
        source.supplied ||
        pending ||
        failure
      )
        return
      if (readsAlone(video, source.url))
        readerPath.current = { attempt, path: 'direct' }
      const report = deliveryMeasurement(attempt, sample, pathOf(attempt))
      if (!report) return
      measuredAttempt.current = attempt
      sendDelivery(props, report)
    })
    network().look(now, film, alone ? detailOf(source) : undefined, counts)
  }
  /** The file that came after a slow one that broke is another film, by its
   * length: the next one plays. */
  function isNotTheFilm({ at, left }: FilmLook) {
    const { current } = afterSlow
    if (!source || !current || left === undefined) return false
    const { fileId } = source
    if (!fileId || !current.fileIds.includes(fileId)) return false
    afterSlow.current = undefined
    if (!lastsOther(at + left, current.length, at)) return false
    trace.note({ step: 'slow', reason: 'wrong_length', route: 'link' })
    failFile(fileId)
    // It did not break: nothing is told of it.
    stopped.current = 'error'
    void play(source.next, true)
    stopped.current = undefined
    return true
  }
  const spokenNow = () => film.speaks()
  function handoffFailure(
    found: Source,
    video: HTMLVideoElement,
    wanted: string | undefined,
    originals?: readonly string[],
    restore?: number,
  ) {
    const most = source && ceilingBeside(source)
    const height = heightOf(found)
    // What takes the place for a while is verified against the decoded picture
    // as well.
    if (
      most &&
      (!height ||
        (restore && height !== restore) ||
        (height > most && found.fileId !== herFile()) ||
        !matchesQuality(
          height,
          pictureHeight(video.videoWidth, video.videoHeight, height),
        ))
    )
      return new PreviewFailure('unconfirmed')
    const heard =
      detailOf(found)?.audioEvidence === 'confirmed' ? audioHint(found) : null
    if (!handoffVoice(video, wanted, originals, heard))
      return new PreviewFailure('incompatible')
    return undefined
  }

  /** The film in play and its reader, if it may be compared with another file:
   * in its original voice, with lines that can be read. */
  function comparableFilm(from: Source, wanted: string | undefined) {
    const film = live()
    const read = props.readAlignment
    const originals = from.originalAudio ?? listed.current.originalAudio
    if (
      !film ||
      !read ||
      !wanted ||
      !speaks(originals, wanted) ||
      film.dataset.styledLanguage ||
      !handoffVoice(film, wanted, originals, audioHint(from))
    )
      return undefined
    return { film, read, original: language(wanted) }
  }

  /** The files that may take the place of `from`, in the server's order. */
  function besidesSlow(
    from: Source,
    voice: string | undefined,
    restore?: number | 'higher' | 'hers',
    turn?: string,
  ) {
    const aside = voice ? setAsideFor(browserStorage(), voice) : new Set()
    const out = [failedFiles, preparing, setAside, blocked, passedOver]
    const files = (from.sourceDetails ?? [])
      .filter(
        (d) =>
          mayTakeOver(from, d) &&
          (!restore ||
            !exact.current ||
            d.fileId === herFile() ||
            (d.resolution ?? 0) <= exact.current.height) &&
          // Nothing is downloaded beside the film (#4669).
          !d.toFetch &&
          !d.assumedAudio &&
          d.fileId !== undefined &&
          d.fileId !== from.fileId &&
          from.sources.includes(d.next) &&
          // The stop that left the file she picked says nothing of it later.
          !out.some(
            (files) =>
              files.current.has(d.fileId!) &&
              !(
                restore &&
                files === setAside &&
                (d.fileId === herFile() || d.resolution === reduced.current)
              ),
          ) &&
          (!restore || !herFile() || d.fileId === herFile()) &&
          (restore === 'higher' ||
            restore === 'hers' ||
            (restore ? d.resolution === restore : !slow.current.passes(d))) &&
          (!restore || slow.current.mayProve(from.fileId, d.fileId)) &&
          !aside.has(d.fileId) &&
          accepts(d, turn),
      )
      .sort(
        (a, b) =>
          Number(slow.current.isRenewed(a.fileId)) -
            Number(slow.current.isRenewed(b.fileId)) || a.next - b.next,
      )
    return slow.current.openable(files)
  }
  /** `from` does not keep up: others get ready beside it. */
  function leaveSlow(from: Source, now: number, restore?: number) {
    // The search for her language opens files too.
    if (offer?.offer.status === 'searching') stopSeeking()
    const voice = spokenNow()
    // With nobody knowing what she hears, it is what she asked for.
    const wanted = voice && namesLanguage(voice) ? voice : wantedAudio()
    // The film is in its original voice: another file has to confirm it.
    const original =
      wanted && from.originalAudio?.includes(wanted) ? wanted : undefined
    const delayFor = film.delay
    const route = outcomeAttempt(from)?.route
    const tells = (reason: string) =>
      trace.note({ step: 'slow', reason, route: route ?? 'link' })
    const change = new SlowChange<SourceDetail, Source>(
      {
        length: props.episode ? undefined : props.details?.duration,
        runtime: props.episode?.runtime,
        restoring: !!restore,
        hers: !!restore && !!(herFile() ?? exact.current),
        picked: !restore && playsHerPick(from),
        lastTrial: slow.current.lastTrial,
        height: restore ?? heightOf(from),
        voice: wanted,
        files: () => besidesSlow(from, wanted, restore),
        ask(file, signal, early) {
          const link = linkBeside(file, signal, original, true)
          mine.links.set(file.fileId!, link)
          if (early) tells('next_asked')
          return link.found
        },
        open(file, signal, placed) {
          slow.current.opens(file.fileId!)
          // One that lost its turn reads no more while the next one's link comes.
          signal.addEventListener('abort', () => {
            if (slowChange.current !== mine) return
            setReplacement(undefined)
            engine.activate(from.url)
          })
          let preview: HTMLVideoElement | undefined
          return openBeside(
            mine,
            file,
            wanted,
            signal,
            (video) => {
              preview = video
              placed(video)
            },
            original,
          ).then(async (found) => {
            const current = live()
            const active =
              current && showing(subtitleTracks(current.textTracks))
            if (!current || !active || !preview || signal.aborted) return found
            const video = preview
            if (fileOf(current, active)) {
              if (!onWifi() || isMetered()) return found
              if (!found.subtitles) {
                // They are only for the comparison, which another network ends.
                const leaves = new AbortController()
                const stop = watchConnection(() => {
                  if (!comparisonsAllowed()) leaves.abort()
                })
                const listed = await externalSubtitles(
                  props,
                  found,
                  () => tells('subtitle_unread'),
                  AbortSignal.any([signal, leaves.signal]),
                )
                  .catch((error: unknown) => {
                    // Without them the file is as ready as it was.
                    if (signal.aborted || !leaves.signal.aborted) throw error
                    return undefined
                  })
                  .finally(stop)
                signal.throwIfAborted()
                if (!listed || leaves.signal.aborted) return found
                found = { ...found, ...listed }
              }
              const remove = addSubtitles(
                video,
                found.subtitles ?? [],
                undoneIn(browserStorage(), found.fileId),
              )
              previewTracks.set(video, remove)
              signal.addEventListener(
                'abort',
                () => {
                  if (previewTracks.delete(video)) remove()
                },
                { once: true },
              )
            }
            const same = subtitleTracks(video.textTracks).filter(
              (track) =>
                track.language === active.language &&
                track.kind === active.kind,
            )
            if (same.length === 1) same[0]!.mode = 'showing'
            return found
          })
        },
        failed(file, error, early) {
          tells(besideFailure(error))
          return rejectBeside(from, file, error, early, !!restore)
        },
        refused(found, video) {
          return handoffFailure(
            found,
            video,
            wanted,
            from.originalAudio ?? listed.current.originalAudio,
            restore,
          )
        },
        alignment(found, video) {
          const detail = detailOf(found)
          if (
            !detail ||
            (restore && detail.resolution !== restore) ||
            !mayTakeOver(from, detail)
          )
            return
          if (
            video.videoHeight &&
            detail.resolution &&
            !matchesQuality(
              detail.resolution,
              pictureHeight(
                video.videoWidth,
                video.videoHeight,
                detail.resolution,
              ),
            )
          ) {
            if (restore && detail.fileId)
              slow.current.unproved(from.fileId, detail.fileId)
            return
          }
          // What she picked stays until it stops, whatever is proved.
          if (playsHerPick(from) && !isHerPick(detail)) return 'unprovable'
          const comparable = comparableFilm(from, wanted)
          if (!comparable) return 'unprovable'
          applyDelay(video.textTracks, delayFor(found))
          return { ...comparable, continuousAudio: true }
        },
        unproved({ fileId }) {
          if (fileId) slow.current.unproved(from.fileId, fileId)
        },
        stalled() {
          if (slowChange.current === mine) void play(from.next, true, 'stalled')
        },
        won(found, since) {
          slow.current.watch.prepared(performance.now() - now)
          tells('changed')
          if (!restore) {
            tellDelivery(from, 'stalled')
            tellSlow(route)
          }
          slowChange.current = undefined
          takeSlow(from, { ...found, restoredHeight: restore }, since)
        },
        interrupted(reason) {
          slow.current.watch.again(reason === 'alignment')
          slow.current.searched(performance.now())
          dropSlow()
        },
        over() {
          tells('kept')
          if (restore) slow.current.restoreFailed(performance.now())
          else slow.current.keeps(from)
          dropSlow()
          if (!restore) void recheckPreparing(from)
        },
      },
      slow.current.watch.rate,
      now,
    )
    const mine: SlowChanging = { change, from, voice, links: new Map() }
    slowChange.current = mine
    if (restore) slow.current.rising(from.fileId)
    tells('found')
  }
  /** Counts the change, by the kind of the source it left and no more. */
  function tellSlow(route: OutcomeAttempt['route'] | undefined) {
    const context = browserContext()
    if (!context) return
    void post(props, 'desfecho', {
      client: 'site',
      context,
      route: route ?? 'none',
      stages: { slow: Math.round(performance.now() - filmBegan.current) },
      // A count of what already went well: one that does not arrive is one less.
    }).catch(() => undefined)
  }
  async function recheckPreparing(from: Source) {
    const version = revision.current
    const sourceDetails = await slow.current.recheck(
      from,
      preparing.current,
      async ({ signal }) => {
        const fresh = await engine
          .confirm(
            capOf(maxResolution),
            from.fileId,
            { ...besideRecovery(signal), manual: undefined },
            { list: true },
          )
          .catch((error: unknown) => {
            if (!signal.aborted)
              trace.note({ step: 'slow', reason: besideFailure(error) })
            return undefined
          })
        return version === revision.current ? fresh : undefined
      },
    )
    if (sourceDetails)
      setSource((now) =>
        now && now.sourceDetails === from.sourceDetails
          ? { ...now, sourceDetails }
          : now,
      )
  }

  /** She paused or jumped before the file beside the film was ready. */
  function interruptSlow() {
    const file = slowChange.current?.change.opening?.fileId
    if (file) slow.current.interrupts(file)
    dropSlow()
  }
  /** What she does comes before a change of the player's own. */
  function dropSlow() {
    slow.current.cancelCheck()
    const { current } = slowChange
    if (!current) return
    slowChange.current = undefined
    current.change.cancel()
    setReplacement(undefined)
    engine.activate(current.from.url)
  }
  /** The film of the change under way is gone (#4998): the change is over, and
   * the next file is looked for as after any other film. True when the one
   * beside it has its picture, and plays. */
  function loseSlow(trigger: MediaTrigger) {
    const mine = slowChange.current
    if (!mine) return false
    const kept = voicesAfter(mine.from)
    // It got ready in the voice of a slow film. One that stopped may ask for
    // another.
    if (kept && mine.voice && !speaks(kept.left.slice(0, 1), mine.voice)) {
      dropSlow()
      return false
    }
    const links = [...mine.links.values()].filter(({ isGone }) => !isGone)
    // Before the change lets go of them.
    for (const link of links) link.outlives()
    const {
      file,
      opened,
      length,
      began: since,
      another,
      discarded,
    } = mine.change.lose(checkpoint.position.current * 1000)
    const drops = (left: SourceDetail | undefined, others: boolean) => {
      for (const link of links)
        if ((link.fileId === left?.fileId) !== others) link.drop()
    }
    if (another) {
      trace.note({ step: 'slow', reason: 'wrong_length', route: 'link' })
      failFile(another.fileId!)
    }
    if (opened) {
      mediaFailure(trigger)
      slowChange.current = undefined
      drops(file, true)
      takeSlow(mine.from, opened, since!)
      return true
    }
    if (discarded?.fileId) setAside.current.add(discarded.fileId)
    drops(discarded ?? another, false)
    const going = links.filter(({ isGone }) => !isGone)
    if (going.length) {
      goingLinks.current = new GoingLinks(going)
      afterSlow.current = { fileIds: going.map(({ fileId }) => fileId), length }
    }
    dropSlow()
    return false
  }
  /** The play goes on in `height` after a stop: below what she picked, that
   * stays what it goes back to. */
  function reduces(height?: number) {
    const picked = exact.current?.height
    if (picked && height && height < picked) reduced.current = picked
  }
  /** `found` plays in the place of the slow `from`, which did not fail. */
  function takeSlow(from: Source, found: Source, since: number) {
    const before = heightOf(from)
    const height = heightOf(found)
    const lower =
      before !== undefined && height !== undefined && height < before
        ? height
        : undefined
    const back = playsHerPick(found) && !playsHerPick(from)
    const hers = back && found.fileId === herFile()
    if (back || (before && height && height > before))
      slow.current.restored(found.fileId, height, undefined, back)
    else {
      slow.current.left(from.fileId!, lower, before)
      reduces(height)
    }
    if (hers) {
      setAside.current.delete(found.fileId!)
      unplayableHere.current.delete(found.fileId!)
    }
    stopped.current = undefined
    change.current = NO_CHANGE
    // It is told here, and not again by the next file of this quality.
    toldQuality.current = height
    onlyThis.current = hers
    setSelectedSource(hers ? found.next : undefined)
    starts.replace()
    putInPlace(from, since, {
      ...found,
      ...(hers && { manual: true, byHand: true }),
      previous: 'slow',
      ...(lower !== undefined && {
        told: switchNotice({ kind: 'slow-quality', from: before!, to: lower }),
      }),
    })
  }
  /** The source prepared beside `first` takes its place: `first` ends without
   * a word, unless it had failed by itself. */
  function playBeside(
    { first, began: since, link }: Beside,
    found: Source,
    failed?: MediaTrigger,
    original?: string,
  ) {
    link?.wins()
    beside.current = undefined
    goingLinks.current.drop()
    goingLinks.current = new GoingLinks()
    if (failed) {
      // A prepared rescue and a fresh resolve share the same stall recovery.
      if (failed === 'stalled' && props.episode && first.container === 'remux')
        retriedOpening.current = true
      mediaFailure(failed)
      recover('next_file')
      tried.current += 1 + (first.skipped ?? 0)
      change.current = leaving(change.current, false)
    } else starts.retry()
    putInPlace(
      first,
      since,
      {
        ...found,
        // A rescue knows which voice was lost, and that none was.
        missed:
          'missed' in found || speaksFor(first, found)
            ? found.missed
            : first.missed,
        ...(failed
          ? { replaced: true }
          : // `first` is still there to try.
            { remaining: (found.remaining ?? 0) + 1 }),
      },
      original,
    )
  }
  /** `found` has the language another stood in for. */
  const speaksFor = ({ preferredAudio }: Source, found: Source) =>
    preferredAudio !== undefined && speaks(found.audio, preferredAudio)
  /** `found`, ready since `since`, takes the place of `first`. */
  function putInPlace(
    first: Source,
    since: number,
    found: Source,
    original?: string,
  ) {
    controller.current?.abort()
    const work = new AbortController()
    controller.current = work
    const version = ++revision.current
    replaying.current = false
    began.current = since
    setReplacement(undefined)
    setRecovering('')
    const { preferredAudio, motorless } = first
    show(
      {
        ...found,
        ...(!speaksFor(first, found) && { preferredAudio, motorless }),
      },
      false,
      original,
    )
    first.converted?.leave()
    // The wait for the late files of `first` ended with it.
    void restOfList(found, version, {
      ...besideRecovery(work.signal),
      failedFiles: [...failedFiles.current],
      expectedFile: found.fileId,
    })
  }
  /** What the play on the screen was doing ends. */
  function endAttempt() {
    dropBeside()
    stopped.current = undefined
    asking.leave()
    controller.current?.abort()
    revision.current++
    replaying.current = false
    setPending(false)
    setRecovering('')
  }
  const hidePage = useEffectEvent(() => {
    // A cached page keeps its video and its event handlers. Only the
    // outstanding work expires, including peer discovery beside that video.
    endPlay('left')
    endAttempt()
    stopSeeking()
    goingLinks.current.drop()
  })
  const leavePlay = useEffectEvent(() => endPlay('left'))
  useEffect(() => {
    const hide = () => hidePage()
    window.addEventListener('pagehide', hide)
    return () => {
      window.removeEventListener('pagehide', hide)
      leavePlay()
      leaveListing()
    }
  }, [])
  /** Looks for the title from the start: a late answer is dropped, and the
   * files only the converter failed may play. */
  function searchAnew() {
    endAttempt()
    attempt.current = undefined
    for (const id of unconverted.current) {
      failedFiles.current.delete(id)
      unplayableHere.current.delete(id)
    }
    proxyUnread.current.clear()
    links.current = []
    setSource(undefined)
    setAgain('hers')
  }
  /** She picked another voice or quality while the title opened (#3466), so
   * the kept link does not answer it. What is known of the files stays. */
  const asksAnew = useRef(false)
  function searchWith(audio?: string) {
    if (audio) pickedFile.current = undefined
    const turns = keptVoices.current
    if (
      audio &&
      source &&
      turns &&
      !mustSpeak.current &&
      (turns.film || (audio === 'original' && !props.episode && !exact.current))
    ) {
      // An explicit Original replaces the old list, including the profile dub.
      const originals =
        (turns.film?.source ?? source).originalAudio ??
        listed.current.originalAudio
      const left =
        audio === 'original'
          ? [...(originals ?? [])]
          : [audio, ...turns.left.filter((code) => !speaks([code], audio))]
      const picked = left[0]
      if (picked) {
        void resolvePlay({
          from: source.next,
          mediaFailed: true,
          trigger: 'stalled',
          retarget: { ...turns, left, lost: picked },
        })
        return
      }
    }
    starts.begin({ trigger: 'play', at: tapTime() })
    asksAnew.current = true
    held.current = undefined
    stopSeeking()
    setFailure(undefined)
    source?.converted?.leave()
    searchAnew()
  }
  /** The quality she picks from now on, in this title and its other episodes;
   * `marked`, the language the list told her it is only in, is for this
   * playback alone (#4669). */
  function pickExact(height?: number, marked?: string) {
    keepQuality(browserStorage(), props, height)
    const kept = marked ? undefined : voice
    reduced.current = undefined
    askFor(height ? { height, anyAudio: true, marked, voice: kept } : undefined)
  }
  /** The quality of the title now. */
  const choice = (): QualityChoice => ({
    exact: exact.current,
    kept: keptQuality(browserStorage(), props),
  })
  /** Cancelling an unfinished pick restores the prior choice. A file never picks a height. */
  function endChoice(stage: PickStage, before: QualityChoice) {
    const asked = choice()
    const left = choiceAfter(stage, asked, before)
    if (left === asked) return
    keepQuality(browserStorage(), props, left.kept)
    askFor(left.exact)
    if (source) reduces(heightOf(source))
  }
  /** The one kept from another play, up to what Ajustes allows now. */
  function recallQuality() {
    const height = keptQuality(browserStorage(), props)
    if (height && height <= capOf(maxResolution)) askFor({ height })
  }
  /** Whether the kept link is of the quality she picked, in her language: a
   * play that ended in another one starts from it no more. */
  function answersQuality(kept: KeptSource) {
    if (!exact.current) return true
    const wanted = automaticLanguage(props, kept)
    return (
      heightOf(kept) === exact.current.height &&
      (!wanted || speaks(kept.audio, wanted))
    )
  }
  /** Whether a pick of `height` is what `playing` plays already. */
  function playsQuality(playing: Source, height?: number) {
    // A tap on what plays, while another file is on its way.
    if (changing)
      return height
        ? heightOf(playing) === height
        : !changing.before.exact && !playing.manual
    const wanted = languageNow()
    return (
      height !== undefined &&
      !pending &&
      !failure &&
      !playing.manual &&
      heightOf(playing) === height &&
      (!wanted || speaks(playing.audio, wanted))
    )
  }
  /** Qualidade, in the player: the best source of `height` from the same
   * point; without one, Automática. */
  async function chooseQuality(height?: number, marked?: string) {
    const before = height === undefined ? {} : (changing?.before ?? choice())
    // Picking the current height keeps the player, so no new play will
    // cancel the automatic alternative for this episode.
    if (props.episode && episodeTap.current !== undefined && height)
      dropBeside()
    else cancelRescue()
    slow.current.picked()
    pickExact(height, marked)
    if (source && !failure?.mediaFailed && playsQuality(source, height)) {
      pickedFile.current = undefined
      if (changing) cancelPick(source, true)
      // The film ended while a slow one's other file was on its way.
      else if (stopped.current) return goOnFromStop()
      // It plays already: only its list takes the new order.
      return restOfList({ ...source, more: true }, revision.current, {
        ...besideRecovery(new AbortController().signal),
        expectedFile: source.fileId,
      })
    }
    forget()
    return requestPlay({ from: 0, newQuality: { before } })
  }
  /** Voz or Fonte: the file `next`, or the one that plays, which ends the
   * change under way. */
  async function chooseSource(next: number, language?: string) {
    if (source && changing && !language && next === source.next)
      return cancelPick(source)
    const file = (source ?? listed.current).sourceDetails?.find(
      (d) => d.next === next,
    )
    if (!language && file && blocked.current.excludes(file)) return
    slow.current.picked()
    return requestPlay({
      from: next - 1,
      manual: true,
      requestedAudio: language,
    })
  }
  /** Her pick, when it takes the place of a film that plays. */
  function pickOver(
    playing: Source,
    next: number,
    { manual, language }: { manual: boolean; language?: string },
  ): PlayerPick {
    if (language)
      return {
        kind: 'voice',
        asked: { language },
        playing: { language: film.speaks() },
      }
    const quality = heightOf(playing)
    if (!manual)
      return {
        kind: 'quality',
        asked: { quality: exact.current?.height },
        playing: { quality },
      }
    const detail = playing.sourceDetails?.find((d) => d.next === next)
    return {
      kind: 'source',
      asked: {
        source: next,
        quality: detail?.resolution,
        label: detail && sourceLabel(detail),
      },
      // Her own file or link has no number.
      playing: { source: playing.supplied ? undefined : playing.next, quality },
    }
  }
  /** Qualidade, while the title opens (#3466): searched for at once. */
  function searchQuality(height?: number, marked?: string) {
    slow.current.lowered = undefined
    pickedFile.current = undefined
    pickExact(height, marked)
    forget()
    searchWith()
  }
  function takeOver(found: Source) {
    const left = source
    starts.retry()
    endAttempt()
    show(found)
    left?.converted?.leave()
  }
  /** A file that plays by itself, known or found now, takes the place of the
   * one the converter gives nothing of (#3319). */
  async function playAlone(signal: AbortSignal) {
    const only = selectedLanguage ?? exact.current?.voice
    const check = checkOf(props, only, () => [
      ...failedFiles.current,
      ...setAside.current,
    ])
    async function opens(id?: string) {
      if (!id || signal.aborted || isOut(id)) return false
      const found = await engine
        .resolve(0, maxResolution, {
          ...besideRecovery(signal),
          failedFiles: [...failedFiles.current],
          expectedFile: id,
        })
        .catch(() => undefined)
      if (signal.aborted || !found?.selfSufficient) return false
      if (!keepsQuality(found)) return false
      takeOver(found)
      return true
    }
    return (
      (await opens(checkedFile(check))) || opens((await checkNow(check)).fileId)
    )
  }
  /** When both the converter and the server video proxy fail (e.g. HTTP 409
   * or unreadable), advance automatically to the next eligible candidate
   * before reporting `converter_failed` (#4050). */
  async function advanceAfterProxyFailure(
    shown: Source,
    wanted: string,
    signal: AbortSignal,
  ) {
    if (shown.manual || shown.supplied) return false
    if (shown.fileId) {
      failFile(shown.fileId)
      unconverted.current.add(shown.fileId)
    }
    if (shown.linkId && !links.current.includes(shown.linkId))
      links.current.push(shown.linkId)
    const found = await engine
      .resolve(shown.next, maxResolution, {
        ...besideRecovery(signal),
        manual: undefined,
        links: links.current,
        failedFiles: leftOut(),
        blocked: blocked.current,
        requestedAudio: selectedLanguage ?? exact.current?.voice,
        remaining: shown.remaining,
      })
      .catch((error: unknown) => {
        trace.note({
          step: 'recovery',
          reason: 'proxy_advance_failed',
          origin: error instanceof PlaybackProblem ? error.code : kindOf(error),
        })
        return lookOf(error) ? ('waits' as const) : undefined
      })
    // The next of hers has to be downloaded: a new search waits for it (#4669).
    if (found === 'waits' && !signal.aborted) {
      leaveReplay()
      return true
    }
    if (
      signal.aborted ||
      !found ||
      found === 'waits' ||
      found.fileId === shown.fileId ||
      !keepsQuality(found, shown) ||
      (!found.selfSufficient && !speaks(found.audio, wanted))
    )
      return false
    takeOver(found)
    return true
  }
  /** Asks her before another language than `wanted` plays, once no file that
   * plays by itself is found. */
  async function askFirst(
    wanted: string,
    picked = false,
    proxyFailed?: Source,
  ) {
    const next = await asking.ask({
      language: language(wanted),
      picked,
      find: async (signal) =>
        (proxyFailed
          ? await advanceAfterProxyFailure(proxyFailed, wanted, signal)
          : false) || playAlone(signal),
      waits: () => {
        timer.drop()
        starts.asks()
        // The play has no film of hers to show: why goes in its steps.
        tell('converter_failed')
      },
      gives: () => givesAgain.current,
    })
    if (next === 'another') {
      avoided.current = wanted
      // The wait was hers.
      const { current } = attempt
      if (current) attempt.current = fromNow(current)
    }
    if (next) {
      // Her answer: the file on the screen may be the one that plays.
      starts.begin({ trigger: 'play' })
      if (attached.current) starts.watch(attached.current)
      restartReplay.current?.()
    }
    if (next !== 'again') return next
    engine.newAttempt()
    converterWorked()
    if (picked) return next
    forgetLink(browserStorage(), key)
    searchAnew()
    return undefined
  }
  const asksFirst = async () =>
    !avoided.current &&
    extensionVersion() === undefined &&
    !(await knownLocalService(browserStorage()))
  /** `itself`: the file, and not only its language. */
  const isPicked = (file?: string, itself = false) => {
    const last = previousPlay(props)
    if (last.fileId !== file) return false
    if (itself) return Boolean(last.byHand)
    // A dub she picked by hand is not left for the original (#6130).
    const { hers } = last
    return Boolean(
      last.picked ||
      (hers &&
        acceptsAudio(props.profile, [hers], listed.current.originalAudio)),
    )
  }
  /** The converter gave nothing of `file`, which plays in another language
   * than `own`, or in one nobody could read. */
  async function another(
    file: string | undefined,
    own: string | undefined,
    languages: readonly string[],
  ): Promise<LanguageChoice | undefined> {
    const preview =
      replacement?.source.fileId === file ? replacement : undefined
    const shown = preview?.source ?? source
    const wanted = own ?? languages.find((code) => speaks(shown?.audio, code))
    if (!wanted) return 'another'
    if (refuseBeside(file)) return undefined
    if (!(await asksFirst())) return 'another'
    if (preview?.unconverted && !preview.unconverted()) return undefined
    // The server may still read the file for the page: it is asked for one
    // before she is (#3620).
    if (replaying.current && !preview && proxied.current) {
      leaveReplay()
      return undefined
    }
    const picked = onlyThis.current || isPicked(file)
    const proxyFailed =
      !preview &&
      !picked &&
      file &&
      source?.fileId === file &&
      proxyUnread.current.has(file)
        ? source
        : undefined
    return askFirst(wanted, picked, proxyFailed)
  }
  /** Gives the kept link its whole time to show the film, from now on. */
  const restartReplay = useRef<() => void>(undefined)
  /** Playing from the kept link (#2889), and no frame showed yet. */
  const replaying = useRef(false)
  /** The kept link's file had the server's own path too (#3620). */
  const proxied = useRef(false)
  /** Between a kept link that did not play and the search that follows. */
  const [again, setAgain] = useState<'hers' | 'itself'>()
  /** The kept link does not play: the title is searched for as if it had
   * never been kept, its file included. */
  function leaveReplay(failed?: Source) {
    dropBeside()
    testFile(failed)
    starts.retry()
    recover('new_search')
    replaying.current = false
    forgetLink(browserStorage(), key)
    controller.current?.abort()
    revision.current++
    attempt.current = undefined
    setSource(undefined)
    setAgain('itself')
  }
  /** The server knows a file that plays by itself here, and `shown` is not
   * known to (#3317): it takes its place while nothing is on the screen, else
   * it waits for the next resume. Gives whether it plays now. */
  function moveTo(shown: Source, answer: Source) {
    if (shown.selfSufficient || !mayMove(previousPlay(props), answer.fileId))
      return false
    if (!keepsQuality(answer, shown)) return false
    const better = engine.linked(answer)
    if (!replaying.current || live()) {
      keepBetter(browserStorage(), key, better)
      return false
    }
    dropBeside()
    asking.leave()
    replaying.current = false
    starts.retry()
    show(better)
    shown.converted?.leave()
    return true
  }
  function replay(
    kept: KeptSource,
    version: number,
    recovery: Omit<RecoveryOptions, 'trace'>,
  ) {
    const { fileId } = kept
    const current = () => version === revision.current
    replaying.current = true
    proxied.current = kept.proxied === true
    listed.current = kept
    const shown = engine.reopen(kept)
    const readPosition = startHere(live, leftCasa)
    show(shown)
    let deadline: number | undefined
    restartReplay.current = () => {
      window.clearTimeout(deadline)
      deadline = window.setTimeout(
        () => {
          if (current() && replaying.current && !live() && !asking.on())
            leaveReplay(shown)
        },
        kept.download && !kept.selfSufficient
          ? CONVERTED_WAIT_MS
          : LINK_WAIT_MS,
      )
    }
    restartReplay.current()
    function stop(error: unknown) {
      const reason =
        error instanceof AdvanceSource
          ? error.step.fileId === fileId && error.step.reason
          : error instanceof PlaybackProblem && error.code
      if (reason === 'file_restricted') blocked.current.add(fileId!)
      if (blocked.current.has(fileId!)) return leaveReplay()
      if (!refuses(error)) return
      dropBeside()
      forgetLink(browserStorage(), key)
      replaying.current = false
      revision.current++
      setSource(undefined)
      fail(failureOf(error, props, { from: 0, mediaFailed: false }))
    }
    async function confirm() {
      const answer = await engine.confirm(
        capOf(maxResolution),
        fileId,
        {
          ...recovery,
          skipped: () => undefined,
          trace: trace.begin('start'),
        },
        { keptRef: kept.debridRef },
      )
      if (!current()) return
      if (answer.selfSufficient && moveTo(shown, answer))
        return void restOfList(answer, version, recovery)
      const now = relist(shown, shown.sourceDetails ?? [], answer, fileId)
      setSource((now) => now && { ...now, ...around(answer, fileId) })
      const listing = { ...(now ?? shown), more: answer.more }
      void restOfList(listing, version, recovery)
    }
    void untilAnswered(
      readPosition,
      current,
      (error) => !(error instanceof LeftHousehold),
    ).catch(() => {
      if (current()) leftCasa()
    })
    void untilAnswered(confirm, current, serverAway).catch((error: unknown) => {
      if (current()) stop(error)
    })
  }
  /** The play the disk does not take, until a segment of it comes (#6047). */
  const refusedByDisk = useRef<string>(undefined)
  /** The original voices one of which the next file has to have: the one of a
   * file that stopped does not play here (#6109). */
  const mustSpeak = useRef<string[]>(undefined)
  function voiceFound() {
    mustSpeak.current = undefined
  }
  /** The film leaves the file of `playing` for the voice it was `heard` in. An
   * original one is looked for in the others, and never a dub. */
  function leavesVoice(playing: Source | undefined, heard = '') {
    const { profile } = props
    const originals =
      playing?.originalAudio ?? listed.current.originalAudio ?? []
    const said = namesLanguage(heard) ? heard : audioHint(playing)
    // The server and the files are asked by the code the title has.
    const code = said
      ? (originals.find((tag) => speaks([tag], said)) ?? language(said))
      : undefined
    const original =
      code && originals.length
        ? originals.includes(code)
        : profile.preferredAudioLanguage === 'original' ||
          onlyOriginal(onlyAudio(profile))
    const others = originals.filter((tag) =>
      acceptsAudio(profile, [tag], originals),
    )
    const codes = [...new Set([...(code ? [code] : []), ...others])]
    mustSpeak.current = original && codes.length ? codes : undefined
    return { code, original }
  }
  /** `first`, the voice `file` would start in, does not play here (#6109), and
   * `next` is what it may start in instead. Whether the file is left. */
  function leavesUnheard(file: string | undefined, first: Voice, next?: Voice) {
    // The film goes on: only the file beside it is passed by.
    if (file !== source?.fileId) return true
    const { code, original } = leavesVoice(source, first.language)
    const elsewhere =
      code && source
        ? othersLeft(source).some((other) => speaks(other.audio, code))
        : false
    if (!original && next && !elsewhere) {
      if (code && namesLanguage(next.language))
        setSource(
          (now) => now && { ...now, missed: missedNote(code, next.language) },
        )
      return false
    }
    lostFilm.current = { url: source?.url, reason: 'no_decoder' }
    trace.note({ step: 'episode_remux', reason: 'no_decoder' })
    return true
  }
  const leavesNow = useRef(leavesVoice)
  /** What the reader of the Motor's playlist asks and tells (#6022). */
  const [segments] = useState(() => ({
    // The search may have found nothing since the last render.
    only: () => waitsNow.current || onlyOne.current === sourceNow.current?.url,
    hadItsTime: () => hadItsTime(sourceNow.current?.url),
    again: (on: boolean, reason?: LostReason) => {
      const { url } = sourceNow.current ?? {}
      refusedByDisk.current = on && reason === 'not_written' ? url : undefined
      if (on) {
        trace.note({ step: 'recovery', reason: 'same_file', origin: reason })
        failsAgain(url)
        return setRecovering((reason && AGAIN_MESSAGES[reason]) ?? SAME_PLACE)
      }
      setRecovering((now) =>
        [SAME_PLACE, DISK_REFUSES, MOTOR_RETURNS, SLOW_LINK].includes(now)
          ? ''
          : now,
      )
    },
    /** The film stands still, and the Motor still owes what comes next. */
    slow: (video: HTMLVideoElement) => {
      setRecovering((now) => now || SLOW_LINK)
      video.addEventListener(
        'playing',
        () => setRecovering((now) => (now === SLOW_LINK ? '' : now)),
        { once: true },
      )
    },
    /** The file, on the screen or beside it, begins where the film is, so the
     * Motor makes nothing before that place (#6132). */
    startsAt: () => position.current,
    lost: (reason: LostReason, status?: number, goOn?: () => void) => {
      if (reason === 'no_decoder')
        leavesNow.current(sourceNow.current, heardIn(sourceNow.current))
      lostFilm.current = { url: sourceNow.current?.url, reason, goOn }
      trace.note({ step: 'episode_remux', reason, status })
    },
  }))
  /** The player goes on after a failure, until a file plays. */
  const recoveringFrom = useRef(false)
  function recover(how: string) {
    recoveringFrom.current = true
    trace.note({ step: 'recovery', reason: how })
  }
  /** The file on the screen is left. One that showed its picture, or that was
   * told already, says nothing. */
  function leftFile(reason: LeftFile, origin?: string, status?: number) {
    const file = begun.current
    if (!file || !source || source.supplied || file.url !== source.url) return
    begun.current = undefined
    if (pictured.current === source.url) return
    trace.note({
      step: 'left_file',
      reason,
      ...(origin && { origin }),
      ...(status && { status }),
      duration: Math.round(performance.now() - file.at),
      route: source.linkId ? 'debrid' : source.local ? 'torrent' : 'link',
    })
  }
  /** Why the converter or the proxy gave nothing of the file on the screen. */
  function readerFailed(): ReaderFailure | undefined {
    const { fileId = '', converted } = source ?? {}
    const status = converted?.failures?.restricted(converted.download)
    return (
      readerFailures.current.get(fileId) ??
      (status
        ? { reason: 'refused', origin: 'converter/refused', status }
        : undefined)
    )
  }
  function leftByFailure(trigger: MediaTrigger) {
    if (isWrongFile(trigger)) return leftFile('unplayable', trigger)
    if (trigger !== 'error') return leftFile(LEFT_BY[trigger])
    const error = mediaError()
    if (error) return leftFile(leftByError(error), `media_error_${error}`)
    const { reason = 'unknown', origin, status } = readerFailed() ?? {}
    leftFile(reason, origin, status)
  }
  /** The code of a `MediaError`. A number no browser should give goes in a
   * step, and the code says only that the file broke. */
  function mediaCode(error: number): PlayCode {
    const code = MEDIA_ERRORS[error]
    if (code) return code
    trace.note({
      step: 'media',
      reason: 'error',
      origin: `media_error_${error}`,
    })
    return 'media_error'
  }
  /** The file names its voices and lacks hers. It opened, so only this title's
   * search leaves it for last; with "Só estes" on, one that has none of hers
   * does not come back. */
  function leftForVoice() {
    leftByFailure('wrong_language')
    lastMedia.current = 'media_wrong_language'
    tell('media_wrong_language')
    if (source?.fileId && leftVoices.current.get(source.fileId)?.refused)
      failFile(source.fileId)
  }
  function mediaFailure(trigger: MediaTrigger, firstFrame = false) {
    if (trigger === 'wrong_language') return leftForVoice()
    const error = mediaError()
    if (trigger === 'error' && error === 2 && !OF_THIS_COMPUTER.has(lostWhy()))
      tellDelivery(source, 'failed')
    starts.retry()
    leftByFailure(trigger)
    const reason: PlayCode =
      trigger === 'error' && error ? mediaCode(error) : `media_${trigger}`
    lastMedia.current = firstFrame ? 'media_first_frame' : reason
    if (trigger === 'wrong_length')
      trace.note({ step: 'slow', reason: trigger, route: 'link' })
    else if (!source?.supplied) trace.media(trigger)
    // Its link is fine.
    if (lostWhy() !== 'no_decoder') testFile(source)
    // Another file may play: these are failures all the same.
    if (trigger !== 'error') tell(lastMedia.current)
    if (attempt.current && attempt.current.fileId === source?.fileId)
      report(false)
    if (source?.fileId) {
      if (lostMedia(reason)) setAside.current.add(source.fileId)
      else failFile(source.fileId)
      unplayableHere.current.add(source.fileId)
    }
    const wanted = languageNow()
    if (wanted && !source?.manual && speaks(source?.audio, wanted)) {
      preferredUnplayable.current++
      if (source?.fileId && source.converted && !source.selfSufficient)
        unconverted.current.add(source.fileId)
    }
    if (source?.linkId && !links.current.includes(source.linkId))
      links.current.push(source.linkId)
  }
  type PlayRequest = {
    retarget?: KeptVoices
    from: number
    mediaFailed?: boolean
    trigger?: MediaTrigger
    /** Uses stall recovery, with its own failure report. */
    firstFrame?: boolean
    manual?: boolean
    requestedAudio?: string
    avoid?: string
    /** The quality pick replaces the current search. Keep the previous choice for rollback. */
    newQuality?: { before: QualityChoice }
    /** It starts by itself: she pressed for none of its files. */
    byItself?: boolean
    /** What she did for it, when it was not a tap of now. `unknown`: nobody
     * knows when. `goes-on`: the player itself, within her play. */
    intent?: Partial<Intent> | 'unknown' | 'goes-on'
  }
  /** The start of this play (#4326). A film that plays goes on: another file,
   * voice or quality is no start. */
  function begins({ intent = {}, manual }: PlayRequest) {
    if (intent === 'goes-on') return
    if (source && !failure?.mediaFailed) return starts.change()
    episodeFiles.current.clear()
    if (intent === 'unknown') {
      episodeTap.current = startClock()
      return starts.unknown()
    }
    const resumes = checkpoint.position.current > 0
    const trigger = manual ? 'file-confirmed' : resumes ? 'resume' : 'play'
    const { at = tapTime(), trigger: told = trigger } = intent
    episodeTap.current = manual ? undefined : at
    starts.begin({ trigger: told, at })
    if (failure?.choosingAfterStop) trace.afterStop()
    // The page of the player opened for it.
    if (intent.at !== undefined) starts.stage('player', at)()
  }

  /** The file the browser was left to play alone, once it was given up. */
  const leftAlone = useRef<Source['throughMotor']>(undefined)
  /** The file the Motor was asked for because of a subtitle: each read of a
   * broken one fails again, and asks no more. */
  const askedForSubtitle = useRef<Source['throughMotor']>(undefined)
  /** The file the Motor is taking over, why, and where the film was, until it
   * did. */
  const takingOver = useRef<{
    file: Source['throughMotor']
    why: GoesWhy
    frozen?: () => boolean
    voices?: KeptVoices
    at: number
  }>(undefined)
  /** Beside the Motor, a file the browser does not play as it is, or whose
   * subtitle only the Motor gives, goes on through the Motor from the same
   * place, once (#6014). A slow or broken download is no reason. A subtitle
   * asks once too, or once more when she `insists`, and leaves the file its own
   * chance. Gives whether it does. */
  function goesToMotor(why: GoesWhy, insists = false, frozen?: () => boolean) {
    const alone = source
    const file = alone?.throughMotor
    if (!alone || !file || pending || failure) return false
    const recoveryVoices = () =>
      voicesAfter(alone) ??
      (why === 'stalled' ? voicesOfStall(alone) : undefined)
    const going = takingOver.current
    if (going?.file === file) {
      // It fails again while the Motor is asked: the Motor still comes.
      if (why !== 'subtitle') going.at = live()?.currentTime ?? 0
      if (frozen) going.frozen = frozen
      if (going.why === 'subtitle' && why !== 'subtitle') {
        going.why = why
        going.voices = recoveryVoices()
      }
      return true
    }
    const asked = why === 'subtitle' ? askedForSubtitle : leftAlone
    if (asked.current === file && !insists) return false
    const video = live()
    // The Motor would read the same bytes over the same link.
    if (why === 'stalled' && video && starves(video)) return false
    if (why === 'error' && mediaError() === 2) return false
    asked.current = file
    const mine = {
      file,
      why,
      frozen,
      voices: recoveryVoices(),
      at: video?.currentTime ?? 0,
    }
    takingOver.current = mine
    dropBeside()
    const code = why === 'error' ? mediaError() : undefined
    trace.note({
      step: 'link',
      reason: 'alone_' + why,
      origin: code ? mediaCode(code) : undefined,
    })
    if (why !== 'subtitle') {
      trace.media(why)
      starts.retry()
    }
    recover('same_file')
    const version = revision.current
    const play = controller.current?.signal
    const signal = play?.aborted === false ? play : new AbortController().signal
    void askMotor(file, signal)
      .then(
        (found) => (found.container === 'remux' ? found : undefined),
        (error: unknown) => {
          trace.note({
            step: 'link',
            reason: 'motor_gone',
            origin: kindOf(error),
          })
          return undefined
        },
      )
      .then((found) => {
        // Another file may be on its way to the Motor by now.
        if (takingOver.current === mine) takingOver.current = undefined
        if (version !== revision.current) return
        engine.motorSilent.current = !found
        // The picture went on by itself meanwhile.
        if (
          mine.why === 'stalled' &&
          (mine.frozen ? !mine.frozen() : movedFrom(live(), mine.at))
        )
          return
        if (!found) {
          // A subtitle that is missing is no reason to leave the film.
          if (mine.why !== 'subtitle') {
            leftAlone.current = file
            void requestPlay({
              from: alone.next,
              mediaFailed: true,
              trigger: mine.why,
            })
          }
          return
        }
        setRecovering(THROUGH_MOTOR)
        // It is the same file, which may fail before its picture there.
        keptVoices.current = mine.voices
        show({ ...found, inspected: alone.inspected, note: THROUGH_MOTOR })
      })
    return true
  }
  function play(
    from: number,
    mediaFailed = false,
    trigger: MediaTrigger = 'error',
    manual = false,
  ) {
    return requestPlay({ from, mediaFailed, trigger, manual })
  }

  const playAs = (intent: PlayRequest['intent']) =>
    requestPlay({ from: 0, intent })

  async function requestPlay(request: PlayRequest) {
    const {
      mediaFailed,
      trigger = 'error',
      manual,
      avoid,
      newQuality,
    } = request
    if (mediaFailed && !ownsPlayback()) return
    // What was only slow to open broke: the search that finds nothing ends it.
    if (mediaFailed && trigger === 'error' && lostFilm.current?.opening)
      lostFilm.current = undefined
    if (mediaFailed && changing) {
      if (!stopped.current) mediaFailure(trigger, request.firstFrame)
      stopped.current = trigger
      return
    }
    if (mediaFailed && loseSlow(trigger)) return
    // Another file through the same Motor meets the same disk (#6047).
    if (
      mediaFailed &&
      source &&
      !pending &&
      !failure &&
      lostWhy() === 'not_written'
    ) {
      mediaFailure(trigger, request.firstFrame)
      return ranOut(source, torrents?.chosen, NOT_PLAYED)
    }
    if (
      trigger === 'error' &&
      mediaFailed &&
      source &&
      source.container !== 'remux' &&
      !pending &&
      !failure &&
      stoppedOn.current &&
      waitsFor(source) &&
      brokeOnItsWay(source, trigger)
    )
      return awaitsFile(source, stoppedOn.current, true)
    if (mediaFailed && !isWrongFile(trigger) && goesToMotor(trigger)) return
    if (
      (pending &&
        !avoid &&
        !newQuality &&
        !(manual && (selectedSource || changing))) ||
      (mediaFailed && failure?.mediaFailed)
    )
      return
    // What she asks for now is not the search of a slow opening.
    if (!mediaFailed) lostFilm.current = undefined
    offerAutomatic()
    asking.leave()
    const resume = () => resolvePlay(request)
    // What opens beside it was not chosen for its voice.
    if (!mediaFailed || !startup.current || lostWhy() === 'no_decoder')
      return resume()
    if (beside.current) setRecovering(attemptNote(tried.current + 2))
    return startup.current.failed(trigger, resume)
  }

  async function resolvePlay(request: PlayRequest): Promise<void> {
    const {
      from,
      mediaFailed = false,
      trigger = 'error',
      manual = false,
      requestedAudio,
      avoid,
      newQuality,
      byItself = mediaFailed,
    } = request
    dropBeside()
    /** What was on its way as a slow film broke: this search has it. */
    const going = goingLinks.current
    goingLinks.current = new GoingLinks()
    if (mediaFailed && replaying.current) return leaveReplay(source)
    replaying.current = false
    stopSeeking()
    if (!source && !exact.current) recallQuality()
    setVlc(undefined)
    setLanguageInApp(undefined)
    setEndSearch(undefined)
    began.current = performance.now()
    // A switch from one that plays is no wait for a first frame.
    if (failure && !mediaFailed) engine.newAttempt()
    if ((!source || failure) && !mediaFailed) {
      timer.start()
      filmBegan.current = began.current
    }
    if (!mediaFailed) begins(request)
    setAudioResults(restrictions(source))
    setSelectedLanguage(requestedAudio)
    setSelectedSource(manual ? from + 1 : undefined)
    if (!mediaFailed)
      setTorrents((now) =>
        manual && now ? { failure: now.failure, chosen: from + 1 } : undefined,
      )
    // One that broke during a pick was told as it broke.
    if (mediaFailed && !stopped.current && !request.retarget)
      mediaFailure(trigger, request.firstFrame)
    /** The film that goes on until the file she picked is ready. */
    const filmInPlay =
      source && (manual || newQuality) && !mediaFailed && !failure?.mediaFailed
        ? source
        : undefined
    const pick =
      filmInPlay &&
      pickOver(filmInPlay, from + 1, { manual, language: requestedAudio })
    const before = (newQuality ?? changing)?.before ?? choice()
    setPicked(pick && { pick, told: pickTold(pick, 'asked'), before })
    // It failed, and the Motor was still to come: without her pick, it does.
    const waiting = takingOver.current
    takingOver.current = undefined
    waitedAt.current = undefined
    if (filmInPlay && waiting && waiting.why !== 'subtitle') {
      leftAlone.current = undefined
      stopped.current = waiting.why
      waitedAt.current = waiting.at
    }
    /** What the loading screen says of the search: nothing covers a film that
     * goes on. Voz has a line of its own for it. */
    const showStep = (step: () => string) => {
      if (!filmInPlay || manual) setRecovering(step())
    }
    /** "Tentar de novo" after a film that stopped looks for another file first,
     * and with none left goes back to that one. */
    const triesAgain =
      failure?.mediaFailed && !mediaFailed && !manual && !newQuality && !avoid
    if (!mediaFailed)
      comeBack.current = new Set(
        triesAgain ? [...setAside.current, ...slow.current.files] : [],
      )
    const version = ++revision.current
    if (!mediaFailed) {
      recoveringFrom.current = false
      told.current.clear()
      passedOver.current.clear()
      readerFailures.current.clear()
      tested.current.clear()
      preparing.current.clear()
      if (!triesAgain) setAside.current.clear()
      stalled.current = 0
      retriedOpening.current = false
      rescueCount.current = 0
      setRecovering('')
      preferredUnplayable.current = 0
      preferredRefreshed.current = false
      takenBack.current = false
      leftVoices.current.clear()
      goesBack.current = false
      avoided.current = avoid
      voiceFound()
      pickLost.current = undefined
      unconverted.current.clear()
      proxyUnread.current.clear()
      givesAgain.current = undefined
      onlyThis.current = manual && !requestedAudio
    }
    // Preparation is temporary. Keep confirmed failures across explicit retries.
    const work = new AbortController()
    controller.current?.abort()
    retained.current = undefined
    controller.current = work
    /** The file getting ready beside the film. */
    const previewing: { file?: Source } = {}
    /** Whatever a pick waits for, it ends (#3916): nothing it asked for goes
     * on, and the film does. */
    const clock =
      pick &&
      pickClock(PICK_LIMIT_MS, () => {
        testFile(previewing.file)
        work.abort(
          previewing.file
            ? new PreviewFailure('incompatible', true)
            : new PlaybackProblem('network_timeout'),
        )
      })
    const retry = pick && new PickRecovery(work.signal, blocked.current)
    const attempted = new Set<number>()
    const automatic = !manual && !requestedAudio
    if (avoid) holdVoice()
    // A film that stopped goes on below the quality that she picked, when
    // nothing of it is left.
    const falls =
      mediaFailed && automatic && filmInPlay && exact.current?.anyAudio
    if (falls) reduced.current = exact.current?.height
    const most = falls
      ? Math.min(capOf(maxResolution), exact.current!.height)
      : maxResolution
    const fixed =
      !falls &&
      exact.current?.anyAudio &&
      ((props.episode && !filmInPlay && !manual) ||
        (mediaFailed && trigger === 'stalled')) &&
      exact.current?.height
    /** The one language whose files may play: the one she asks for now, or the
     * voice she had picked before she picked the quality (#4669). */
    const originals = source?.originalAudio ?? listed.current.originalAudio
    const switching =
      props.episode &&
      !manual &&
      // What was heard is the language she leaves.
      !avoid &&
      (newQuality || mediaFailed || exact.current?.height)
    const selected =
      requestedAudio ??
      exact.current?.marked ??
      exact.current?.voice ??
      (avoid ? undefined : voice)
    const heard = heardIn(source)
    /** Whether the play asks for a quality remembered from another. */
    const inherits =
      !manual && exact.current !== undefined && !exact.current.anyAudio
    /** Those that may take over, when the file that stopped was playing. */
    const turns: KeptVoices | undefined =
      request.retarget ??
      (mediaFailed && mustSpeak.current
        ? { left: [...mustSpeak.current] }
        : mediaFailed &&
            source &&
            (props.episode ||
              trigger === 'stalled' ||
              keptVoices.current ||
              pictured.current === source.url)
          ? (voicesAfter(source) ??
            (trigger === 'stalled' ? voicesOfStall(source) : undefined))
          : undefined)

    keptVoices.current = turns
    const original =
      turns?.left[0] ??
      (switching
        ? (selected ??
          (filmInPlay || mediaFailed || originals?.length
            ? heard
            : undefined) ??
          (originals?.length === 1 &&
          !avoided.current &&
          (props.profile.preferredAudioLanguage === 'original' ||
            onlyOriginal(onlyAudio(props.profile)))
            ? originals[0]
            : undefined))
        : (mediaFailed && trigger === 'stalled') ||
            (!props.episode && (newQuality || (automatic && pinnedHeight())))
          ? originals?.find(
              (code) =>
                !avoided.current ||
                language(code) !== language(avoided.current),
            )
          : undefined)
    /** The next of `turns` takes its place once no file opens in it. */
    const takesOver = { voice: original }
    const only = () =>
      takesOver.voice ??
      requestedAudio ??
      (automatic ? exact.current?.voice : undefined)
    /** The language an automatic play looks for first (#2578), until she
     * asks for another (#2703). */
    const preferredLanguage = () =>
      takesOver.voice ??
      (automatic && !avoided.current ? languageNow() : undefined)
    /** What a pick found and passed by, when nothing else came (#4866). */
    const passedBy: { ending?: PickEnding } = {}
    /** Files this play tried and will not go back to. */
    const gone = new Set<string>()
    /** The files left out of this play's requests for lacking her language. */
    const lackingOut = new Set<string>()
    /** Those above the quality a slow file took the play down to. */
    const above = new Set<string>()
    /** The slow ones she asks for again. */
    const askedAgain = new Set<string>()
    const known = () =>
      listed.current.sourceDetails ?? source?.sourceDetails ?? []
    /** The files of a quality she did not ask for now. */
    const higher = () =>
      newQuality
        ? []
        : known().flatMap((d) =>
            d.fileId &&
            slow.current.isHigher(d) &&
            !failedFiles.current.has(d.fileId)
              ? [d.fileId]
              : [],
          )
    function leaveOut() {
      const slowOnes = [...slow.current.files].filter(
        (id) => !askedAgain.has(id),
      )
      for (const [ids, out] of [
        [slowOnes, undefined],
        [higher(), above],
        [asideFiles(), lackingOut],
        [otherVoices, undefined],
      ] as const)
        for (const id of ids) {
          if (recovery.failedFiles.includes(id)) continue
          out?.add(id)
          recovery.failedFiles.push(id)
        }
    }
    const bringBack = (files: ReadonlySet<string>) => {
      recovery.failedFiles = recovery.failedFiles.filter((id) => !files.has(id))
      recovery.remaining = undefined
      return true
    }
    /** Nothing plays in the quality it went down to, nor below: the ones above
     * are better than another language, or no film. */
    function rise() {
      if (!above.size || slow.current.lowered === undefined) return false
      slow.current.lowered = undefined
      return bringBack(above)
    }
    /** The slow files of the quality she asks for have their turn, once. */
    function slowAgain() {
      const height = exact.current?.height
      if (!newQuality || height === undefined || askedAgain.size) return false
      for (const { fileId, resolution } of known())
        if (fileId && resolution === height && slow.current.files.has(fileId))
          askedAgain.add(fileId)
      return askedAgain.size > 0 && bringBack(askedAgain)
    }
    /** With no other file left, those have their turn: alone, the first that
     * has one of her other languages (#2703), and then all of them. Whether
     * there were any. */
    function takeBack() {
      const originals = mustSpeak.current
      if (originals && !takenBack.current) {
        // Those known to lack the original too would only be left again (#6109).
        const lacking = setAsideForAll(browserStorage(), originals)
        const back = [...lackingOut].filter((id) => !lacking.has(id))
        takenBack.current = back.length > 0
        return back.length > 0 && bringBack(new Set(back))
      }
      if (!lackingOut.size || takenBack.current || needsOriginal()) return false
      goesBack.current = true
      const back = backTo()
      // One that is not left out had its turn already.
      takenBack.current = !back || !recovery.failedFiles.includes(back)
      // The next request leaves out again all but that one.
      return bringBack(lackingOut)
    }
    function lookingNote() {
      const wanted = requestedAudio ?? preferredLanguage()
      setLooking(requestedAudio ? undefined : wanted)
      if (wanted) {
        const { total, tried: past } = languageProgress(
          listed.current,
          wanted,
          (id) =>
            [
              gone,
              failedFiles.current,
              preparing.current,
              setAside.current,
              blocked.current,
            ].some((files) => files.has(id)),
        )
        if (total > past) return languageNote(wanted, past, total)
      }
      if (requestedAudio)
        return 'Procurando áudio em ' + languageName(requestedAudio)
      return tried.current === 0 && !source
        ? 'Procurando fonte'
        : attemptNote(tried.current + 1)
    }
    const press: Press = { covers: byItself ? undefined : true }
    /** What a pick says of the file it waits for, and whether its time stands
     * still: only while the debrid says that it downloads it (#4669). */
    function pickWaits({ unknown, unsure }: Preparing) {
      if (unknown) throw new PreparationUnknown()
      if (unsure) clock?.go()
      else clock?.hold()
      const notice = preparingNote(
        live()?.paused ? 'paused' : 'playing',
        Boolean(props.episode),
      )
      setPicked((now) => now && { ...now, told: { ...now.told, notice } })
    }
    /** Lets a moment pass before the next look at a download, and asks her once
     * nobody can tell how it goes. */
    async function waitFor(look: Preparing): Promise<AfterLook> {
      // From here the wait is the debrid's.
      timer.drop()
      if (look.fileId) {
        learned.current.failed({ fileId: look.fileId }, 'preparing')
        tellCopies()
      }
      if (pick) pickWaits(look)
      else if (look.unknown) {
        const choice = await choosesAfter(work.signal)
        press.covers = true
        if (choice === 'again') setRecovering(opensNote())
        return choice
      } else setRecovering(opensNote())
      await pause(LOOK_MS, work.signal)
      work.signal.throwIfAborted()
      began.current = performance.now()
      return 'again'
    }
    /** The files left out for their voice, and those of them that play with
     * nothing else left. */
    const otherVoices = new Set<string>()
    const forLast = new Set<string>()
    /** Those of `forLast` that say no voice: they are no dub (#6053). */
    const silent = new Set<string>()
    const voices = { lastTurn: false }
    const recovery: Omit<RecoveryOptions, 'trace'> = {
      press,
      episodeTap: props.episode && automatic ? episodeTap.current : undefined,
      retainTorrent: (link) => {
        retained.current?.drop()
        retained.current = link
      },
      requestedAudio: only(),
      avoidAudio: avoided.current,
      aside: automatic
        ? () => [...asideFiles(), ...higher(), ...otherVoices]
        : undefined,
      exact: falls ? { ...exact.current!, lowers: true } : exact.current,
      listed: (found: ListAnswer) => {
        timer.mark('list')
        listed.current = {
          sourceDetails: found.sourceDetails ?? listed.current.sourceDetails,
          originalAudio: found.originalAudio ?? listed.current.originalAudio,
        }
        leaveListed(found)
      },
      failedFiles: manual ? [] : leftOut(),
      preparingOnly: () =>
        !failedFiles.current.size &&
        !setAside.current.size &&
        !slow.current.files.size &&
        preparing.current.size > 0,
      blocked: blocked.current,
      manual: manual || undefined,
      pickedOver: pick !== undefined,
      // One prepared out of sight has nothing to go on from.
      opensAlone: pick === undefined,
      remaining: mediaFailed ? source?.remaining : undefined,
      signal: work.signal,
      links: manual ? [] : links.current,
      progress: () => {
        clock?.go()
        showStep(lookingNote)
      },
      exclude: (id: string, reason: string) => {
        gone.add(id)
        if (reason === 'preparing') awaitCopy(id)
        else if (reason === 'file_stalled' || lostMedia(reason))
          setAside.current.add(id)
        else failFile(id)
        if (reason === 'file_restricted') blocked.current.add(id)
      },
      skipped: () => {
        tried.current++
        starts.retry()
      },
    }
    // Her own play starts the count again; a failed file adds to it.
    tried.current = mediaFailed ? tried.current + 1 + (source?.skipped ?? 0) : 0
    change.current = mediaFailed
      ? leaving(change.current, pictured.current === source?.url)
      : NO_CHANGE
    const over = mediaFailed && source && isOnly(source)
    const goesOn =
      over &&
      ((automatic && backTo() !== undefined) ||
        (turns && voiceLeft(source, turns) !== undefined) ||
        silentLeft(source))
    if (goesOn) recovery.remaining = undefined
    // Only the files left out for her language may still play.
    if (over && automatic && !source.manual) {
      leaveOut()
      if (!rise() && !backTo()) takeBack()
    }
    // A file that she picked and the network stopped gives way to another, and
    // comes back (#6253). One that broke is hers to replace.
    const last =
      (source?.manual && (source.byHand ? trigger !== 'stalled' : !turns)) ||
      (over && !goesOn && !(automatic && lackingOut.size + above.size))
    if (mediaFailed && source && last && !going.any && !comeBack.current.size) {
      await ranOut(source, torrents?.chosen, NOT_PLAYED)
      return
    }
    if (mediaFailed) recover('next_file')
    const kept =
      automatic && !from && !avoid && !source && !failure && !asksAnew.current
        ? resumeLink(
            browserStorage(),
            key,
            previousPlay(props),
            engine.alone(),
            // The check knows nothing of a quality she picked.
            exact.current ? undefined : checkedFile(checkOf(props)),
          )
        : undefined
    const opens =
      kept?.fileId &&
      (!detailOf(kept)?.camera || isPicked(kept.fileId, true)) &&
      !blocked.current.has(kept.fileId) &&
      mayStart(props, detailOf(kept) ?? kept, kept.originalAudio) &&
      answersQuality(kept)
        ? kept
        : undefined
    const replayKept = (link: KeptSource) =>
      replay(link, version, { ...recovery, aside: undefined })
    if (opens && !leavesKept(opens)) return replayKept(opens)
    setPending(true)
    setAgain(undefined)
    setFailure(undefined)
    held.current = undefined
    if (failure?.mediaFailed) setSource(undefined)
    /** The server's step, without the files known to lack her language while
     * another may play (#4891). */
    async function resolve(cursor: number, fileId?: string): Promise<Source> {
      if (!automatic) return step(cursor, fileId)
      while (true) {
        leaveOut()
        // Her last file is among them: it is no worse than one in another
        // language, so only hers is looked for before it.
        const last = previousPlay(props).fileId
        const aside = last && lackingOut.has(last) && !takenBack.current
        const lowered = slow.current.lowered !== undefined && above.size > 0
        const wanted = aside || lowered ? preferredLanguage() : undefined
        try {
          return await step(cursor, fileId, wanted)
        } catch (error) {
          work.signal.throwIfAborted()
          if (version !== revision.current) throw error
          if (error instanceof LacksLanguage) continue
          if (notOfAFile(error) || refuses(error)) throw error
          if (!rise() && !takeBack()) throw error
        }
      }
    }
    function step(cursor: number, fileId?: string, wanted?: string) {
      // The first answer has the list and its file, prepared: nothing says how
      // long each took.
      const answered = starts.stage(mediaFailed ? 'preparation' : 'list')
      return asks(cursor, fileId, wanted).finally(answered)
    }
    async function asks(cursor: number, fileId?: string, wanted = only()) {
      // The server may give the very file.
      going.drop()
      const detail = source?.sourceDetails?.find((d) => d.next === cursor + 1)
      // Another copy with the voice may be ready: they go first.
      const waits =
        manual && requestedAudio && !detail?.toFetch ? undefined : waitFor
      try {
        return await engine.resolve(cursor, most, {
          ...recovery,
          waits,
          requestedAudio: wanted,
          // By its id: what the server learned since moves the places (#3315).
          expectedFile: manual || requestedAudio ? fileId : undefined,
          trace: trace.begin(
            mediaFailed
              ? 'replacement'
              : failure
                ? 'retry'
                : source
                  ? 'selection'
                  : 'start',
          ),
        })
      } catch (error) {
        if (
          !(error instanceof PlaybackProblem) ||
          !['network_error', 'network_timeout', 'gateway_error'].includes(
            error.code,
          )
        )
          throw error
        if (manual || version !== revision.current) throw error
        return engine.resolve(cursor, most, {
          ...recovery,
          waits,
          requestedAudio: wanted,
          trace: trace.begin('retry'),
        })
      }
    }
    async function preview(candidate: Source) {
      // It is there: opening it is in her minute.
      clock?.go()
      previewing.file = candidate
      const failed = await new Promise<PreviewFailure | undefined>((finish) => {
        // With no other to try, it has all that is left of the pick.
        const timeout = window.setTimeout(
          () => check(undefined, true),
          onlyThis.current ? PICK_LIMIT_MS : PICK_FILE_LIMIT_MS,
        )
        function cancel() {
          setReplacement(undefined)
          engine.activate(source?.url)
          check()
        }
        const check = previewCheck(
          candidate,
          wrongLength,
          only(),
          (result) => {
            window.clearTimeout(timeout)
            work.signal.removeEventListener('abort', cancel)
            finish(result)
          },
          (video) => {
            if (candidate.fileId)
              mismatches.current.add(only() + ':' + candidate.fileId)
            const tracks = nativeTracks(video, candidate)
            if (tracks) keepAside(candidate, tracks, only(), [])
          },
          pick?.kind === 'quality' ? heightOf(candidate) : undefined,
          props.episode && exact.current?.height && pick?.kind === 'quality'
            ? (video) =>
                video.videoWidth > 0 && video.videoHeight > 0
                  ? undefined
                  : new PreviewFailure('unconfirmed')
            : undefined,
        )
        // The preview mounts the same player that will announce the switch.
        setReplacement({
          source: { ...candidate, chosen: true },
          check,
          unconverted() {
            // Another file may have the language she asks for, and the film
            // in play stays for a quality.
            const stays = manual && !requestedAudio
            window.clearTimeout(timeout)
            work.signal.removeEventListener('abort', cancel)
            finish(stays ? undefined : new PreviewFailure('unconfirmed'))
            return stays
          },
        })
        work.signal.addEventListener('abort', cancel)
      })
      previewing.file = undefined
      work.signal.throwIfAborted()
      if (failed?.result === 'incompatible') testFile(candidate)
      if (failed?.result === 'incompatible' && candidate.fileId)
        unplayableHere.current.add(candidate.fileId)
      if (failed) {
        setReplacement(undefined)
        engine.activate(source?.url)
        throw failed
      }
    }
    /** After a failed source, the next ones prepare side by side (#2575):
     * one as high as the play needs starts once it is ready, a lower one waits
     * at most five seconds for it, and losers are cancelled. Undefined when
     * fewer than `least` remain or none opened: the server's own step goes on.
     * In a language she chose, only files in it take part, and each failed
     * one is told to `failedOne` (#2567). `all`: the language all of them
     * speak, where it is not the first of the play. */
    async function prepareAlternatives(
      files: SourceDetail[],
      failedOne?: (d: SourceDetail, error: unknown) => void,
      least = 2,
      all?: string,
    ) {
      // A manual open bypasses the resolver's track check. Keep automatic
      // replacements on its verified path, even for a named release.
      if (
        automatic &&
        onlyOriginal(onlyAudio(props.profile)) &&
        !avoided.current &&
        !exact.current?.marked &&
        !exact.current?.voice
      )
        return
      // One at a time is downloaded, by the server's own step (#4669).
      files = files.filter(
        (d) =>
          !d.toFetch && (!automatic || accepts(d, turns && takesOver.voice)),
      )
      if (files.length < least || !source || source.local || source.supplied)
        return
      const wanted =
        all ??
        requestedAudio ??
        takesOver.voice ??
        (avoided.current ? undefined : languageNow())
      try {
        const { value } = await raceSources<SourceDetail, Source>({
          candidates: files,
          episode:
            recovery.episodeTap === undefined
              ? undefined
              : { elapsed: () => startClock() - recovery.episodeTap! },
          height: (d) => d.resolution,
          needed: neededHeight(exact.current?.height, capOf(maxResolution)),
          hers: (d) => wanted !== undefined && speaks(d.audio, wanted),
          retain: (detail, answer, stop) => {
            retained.current = new GoingLink(
              detail.fileId!,
              (signal) => {
                signal.addEventListener('abort', () => stop.abort(), {
                  once: true,
                })
                return answer
              },
              work.signal,
            )
          },
          signal: work.signal,
          waiting: () => setRecovering(READY_WAIT),
          underWay: (d) => going.of(d.fileId) !== undefined,
          prepare: async (d, signal) => {
            const own = going.of(d.fileId)
            if (own) return own.takes(AbortSignal.any([signal, work.signal]))
            const found = await prepares(
              engine.resolve(d.next - 1, most, {
                ...recovery,
                signal: AbortSignal.any([signal, work.signal]),
                press: undefined,
                manual: true,
                expectedFile: d.fileId,
                failedFiles: [...recovery.failedFiles],
                links: [],
                skipped: () => {},
                trace: trace.begin('replacement'),
              }),
            )
            if (found.fileId && found.fileId !== d.fileId) throw new NoSource()
            return found
          },
          fatal: notOfAFile,
          failed: (d, error) => {
            // The server's own step waits for it.
            if (automatic && lookOf(error)) {
              recovery.skipped()
              return learned.current.failed(d, 'preparing')
            }
            recovery.exclude(
              d.fileId!,
              error instanceof PlaybackProblem ? error.code : 'no_source',
            )
            recovery.skipped()
            // The server's own step must not offer it again.
            if (automatic) recovery.failedFiles.push(d.fileId!)
            failedOne?.(d, error)
            recovery.progress()
          },
        })
        for (const id of [value.fileId, retained.current?.fileId])
          going.of(id)?.wins()
        return value
      } catch (error) {
        // A dropped connection goes back to the server's step, which retries.
        const transient =
          error instanceof PlaybackProblem &&
          ['network_error', 'network_timeout', 'gateway_error'].includes(
            error.code,
          )
        if (error instanceof Exhausted || transient) return
        throw error
      }
    }
    /** An automatic play that lands on another language after a file in
     * the profile's failed refreshes the list once for that language and
     * tries only new files in it (#2578); none, and the other language
     * plays. The server already ranks the profile's language first. */
    async function preferredAgain(
      found: Source,
      wanted: string,
      cap: number,
    ): Promise<Source> {
      if (speaks(found.audio, wanted) || preferredRefreshed.current)
        return found
      const missed =
        preferredUnplayable.current > 0 ||
        found.sourceDetails?.some(
          (d) => d.fileId && isOut(d.fileId) && speaks(d.audio, wanted),
        )
      if (!missed) return found
      preferredRefreshed.current = true
      showStep(() => 'Atualizando fontes para áudio em ' + languageName(wanted))
      const inLanguage = { ...recovery, requestedAudio: wanted }
      try {
        const fresh = await engine.refresh(cap, {
          ...inLanguage,
          trace: trace.begin('retry'),
        })
        const aside = setAsideFor(browserStorage(), wanted)
        const unseen = fresh.sourceDetails?.some(
          (d) =>
            d.fileId &&
            !isOut(d.fileId) &&
            !aside.has(d.fileId) &&
            !blocked.current.has(d.fileId) &&
            !d.camera &&
            speaks(d.audio, wanted),
        )
        if (!unseen) return found
        return await engine.resolve(from, most, {
          ...inLanguage,
          trace: trace.begin('replacement'),
        })
      } catch {
        // The other language still plays.
        work.signal.throwIfAborted()
        return found
      }
    }
    /** A file in `wanted` this browser did not open or reach, and another
     * way may (#2765). One Real-Debrid blocked does not count. */
    const playsElsewhere = (wanted: string, cap: number) =>
      preferredUnplayable.current > 0 ||
      (listed.current.sourceDetails ?? []).some(
        (d) =>
          d.fileId &&
          !setAsideFor(browserStorage(), wanted).has(d.fileId) &&
          !blocked.current.has(d.fileId) &&
          !d.camera &&
          (d.resolution ?? 0) <= cap &&
          speaks(d.audio, wanted),
      )
    async function search() {
      let details = tiersOf(
        // A recording is picked before anything played (#4331).
        (source ?? (manual ? listed.current : undefined))?.sourceDetails ?? [],
        requestedAudio ?? preferredLanguage(),
      ).flat()

      const triedFiles = new Set<string>()
      attempted.add(from + 1)
      const cap = capOf(most)
      if (!source && failure?.discoverAgain) {
        setRecovering('Buscando novas fontes')
        const fresh = await engine.refresh(cap, {
          ...recovery,
          trace: trace.begin('retry'),
        })
        work.signal.throwIfAborted()
        if (
          !fresh.sourceDetails?.some(
            (file) =>
              file.fileId &&
              !isOut(file.fileId) &&
              !blocked.current.has(file.fileId),
          )
        )
          throw new NoSource()
      }
      const selected = details.find((d) => d.next === from + 1)
      const playing =
        source?.fileId ?? details.find((d) => d.next === source?.next)?.fileId
      let listing = source
      let refreshed = false
      function eligible(d: SourceDetail, external = false) {
        return (
          d.next !== listing?.next &&
          !d.camera &&
          listing?.sources.includes(d.next) &&
          (d.resolution ?? 0) <= cap &&
          (!d.fileId ||
            ((external || !triedFiles.has(d.fileId)) &&
              !isOut(d.fileId) &&
              !blocked.current.has(d.fileId) &&
              d.fileId !== playing)) &&
          d.audio?.some((tag) => language(tag) === requestedAudio)
        )
      }
      function offer() {
        if (!source || !requestedAudio) return
        const seen = new Set(setAsideFor(browserStorage(), requestedAudio))
        const files = details.filter((d) => {
          const id = d.fileId
          if (
            !id ||
            seen.has(id) ||
            !eligible(d, true) ||
            mismatches.current.has(requestedAudio + ':' + id)
          )
            return false
          seen.add(id)
          return true
        })
        if (
          details.some(
            (d) =>
              d.fileId &&
              unplayableHere.current.has(d.fileId) &&
              speaks(d.audio, requestedAudio),
          )
        )
          setLanguageInApp(requestedAudio)
        setVlc({
          files,
          language: requestedAudio,
          resume: () => playbackResume(source, true),
          async verify(file, signal, resume) {
            const id = file.fileId
            if (!id || blocked.current.has(id)) return {}
            function remove() {
              setVlc(
                (now) =>
                  now && {
                    ...now,
                    files: now.files.filter((d) => d.fileId !== id),
                  },
              )
              return {}
            }
            let fresh: Source
            try {
              fresh = await engine.external(file.next - 1, cap, {
                ...recovery,
                signal,
                expectedFile: id,
                failedFiles: [],
                trace: trace.begin('selection'),
              })
            } catch (error) {
              if (signal.aborted) return {}
              const problem =
                error instanceof AdvanceSource
                  ? new PlaybackProblem(error.step.reason)
                  : error
              if (
                fileFailure(problem) === 'restricted' ||
                blocked.current.has(id)
              )
                restrict(listing ?? source, file.next, id)
              else if (
                problem instanceof NoSource ||
                (problem instanceof PlaybackProblem &&
                  ['not_found', 'no_source'].includes(problem.code))
              )
                return remove()
              else
                return {
                  message: failureOf(problem, props, {
                    from: file.next - 1,
                    mediaFailed: false,
                    source,
                  }).message,
                }
              return {}
            }
            const href =
              fresh.fileId === id &&
              fresh.next === file.next &&
              fresh.audio?.some((tag) => language(tag) === requestedAudio)
                ? playbackLinks(
                    playbackTarget(props),
                    fresh.url,
                    undefined,
                    undefined,
                    resume,
                  ).at(-1)?.href
                : undefined
            return href ? { href } : remove()
          },
        })
      }
      if (requestedAudio)
        setEndSearch(() => () => {
          if (revision.current !== version) return
          work.abort()
          revision.current++
          setPending(false)
          setSelectedSource(undefined)
          setRecovering('')
          keepsFilm('cancelled')
          offer()
        })
      /** A file the automatic recovery may prepare: any language. */
      const left = new Set(automatic ? asideFiles() : [])
      /** Nothing above it, nor in another language, before the server's step. */
      const lowered = slow.current.lowered !== undefined && !newQuality
      function automaticAlternative(d: SourceDetail) {
        if (fixed && d.resolution !== fixed) return false
        return (
          eligibleChallenger(d, cap, pinnedHeight()) &&
          d.fileId !== undefined &&
          d.next !== listing?.next &&
          listing?.sources.includes(d.next) &&
          !isOut(d.fileId) &&
          !otherVoices.has(d.fileId) &&
          !blocked.current.has(d.fileId) &&
          !left.has(d.fileId) &&
          !slow.current.passes(d) &&
          d.fileId !== playing
        )
      }
      const lacksPick = (file: SourceDetail) =>
        requestedAudio !== undefined &&
        file.fileId !== undefined &&
        (slow.current.passes(file) ||
          setAsideFor(browserStorage(), requestedAudio).has(file.fileId))
      function alternatives() {
        const files = details.filter(
          (d) => (refreshed || !attempted.has(d.next)) && eligible(d),
        )
        // Those known to lack it come once no other is left (#4891).
        const others = files.filter((d) => !lacksPick(d))
        return pickQueue(
          others.length ? others : files,
          blocked.current,
          requestedAudio,
        )
      }
      function automaticFiles() {
        const seen = new Set<string>()
        // With one language asked of every file, the server refuses the others:
        // a request each, and a film that stands still meanwhile.
        const one = only()
        return details.filter(
          (d) =>
            automaticAlternative(d) &&
            (!one || speaks(d.audio, one) || namesNone(d)) &&
            !seen.has(d.fileId!) &&
            seen.add(d.fileId!),
        )
      }
      /** The ones of `files` to prepare here: those before the first that names
       * no language, when this play looks for one. That one, and what comes
       * after it, is left to the server's own step, which reads it before it
       * plays (#3778). */
      function untilUnstated(files: SourceDetail[], wanted?: string) {
        const at = wanted ? files.findIndex(namesNone) : -1
        return at < 0
          ? { known: files, unstated: false }
          : { known: files.slice(0, at), unstated: true }
      }
      /** Whether one of `files` still has its turn, as one that has to be
       * downloaded: the server's own step goes on, and no other language. */
      const isLeft = (files: SourceDetail[]) =>
        files.some((d) => !recovery.failedFiles.includes(d.fileId!))
      /** The files in none of her first language: with "Só estes", those of
       * each other one of hers in turn. */
      async function prepareOthers() {
        const hers = onlyAudio(props.profile)
        if (!hers || avoided.current)
          return prepareAlternatives(automaticFiles())
        for (const code of audioOrder(hers, listed.current.originalAudio)) {
          const files = automaticFiles().filter((d) => speaks(d.audio, code))
          const prepared = await prepareAlternatives(files, undefined, 1, code)
          if (prepared || isLeft(files)) return prepared
        }
      }
      if (mediaFailed && automatic && exact.current) {
        // The whole of a quality fails before another one plays (#3652).
        const wanted = preferredLanguage()
        const files = automaticFiles().filter(
          (d) => !lowered || !wanted || speaks(d.audio, wanted),
        )
        for (const tier of tiersOf(files, wanted)) {
          const { known, unstated } = untilUnstated(tier, wanted)
          const prepared = await prepareAlternatives(known, undefined, 1)
          if (prepared) return prepared
          // It ended before every file did: the server's own step goes on.
          if (unstated || isLeft(known)) break
        }
      } else if (mediaFailed && automatic) {
        // Every file in her language, then the others (#2703).
        const wanted = preferredLanguage()
        const { known, unstated } = untilUnstated(
          automaticFiles().filter(
            (d) => wanted && (speaks(d.audio, wanted) || namesNone(d)),
          ),
          wanted,
        )
        const prepared =
          (await prepareAlternatives(known, undefined, 1)) ||
          (!unstated &&
            !isLeft(known) &&
            !(lowered && wanted) &&
            (await prepareOthers()))
        if (prepared) return prepared
      }
      const skip =
        requestedAudio &&
        selected &&
        (!eligible(selected) || lacksPick(selected))
      let next: number | undefined = skip ? alternatives()[0]?.next : from + 1
      let lastAttempt = from + 1
      let exhausted: unknown = new NoSource()
      /** What the debrid said of the copy that waits for the others' turns. */
      let reserved: Preparing | undefined
      /** A file in her language failed: the next ones prepare side by side. */
      let afterFailure = false
      function confirmPick(candidate: Source, next: number, fileId?: string) {
        if (matchesPick({ next, fileId }, candidate)) return
        tell('source_changed', {}, next)
        throw endedIn('left_list')
      }
      /** A file that failed while it prepared beside another. */
      function failedBeside(d: SourceDetail, error: unknown) {
        attempted.add(d.next)
        if (error instanceof PlaybackProblem) retry?.refused(d, error.code)
        const result = fileFailure(error)
        if (result === 'restricted')
          restrict(listing ?? source!, d.next, d.fileId)
        else if (result)
          setAudioResults((results) => ({ ...results, [d.next]: result }))
      }
      while (true) {
        if (!next && retry) {
          const ready = await retry.recheck((file) => {
            setSelectedSource(file.next)
            if (reserved) pickWaits(reserved)
          })
          work.signal.throwIfAborted()
          if (ready) {
            next = ready.next
            afterFailure = false
          }
        }
        if (!next) {
          if (refreshed) {
            offer()
            throw exhausted
          }
          if (!source || !requestedAudio) throw exhausted
          refreshed = true
          setRecovering(
            'Atualizando fontes para áudio em ' + languageName(requestedAudio),
          )
          const fresh = await engine.refresh(cap, {
            ...recovery,
            trace: trace.begin('selection'),
          })
          work.signal.throwIfAborted()
          const again = relist(source, details, fresh, playing)
          if (!again) continue
          for (const { fileId } of details) if (fileId) triedFiles.add(fileId)
          const files = again.sourceDetails
          const last = details.find((d) => d.next === lastAttempt)
          setSelectedSource(
            files.find((d) => d.fileId === last?.fileId)?.next ?? lastAttempt,
          )
          details = files
          listing = again
          next = files.find((d) => eligible(d))?.next
          if (!next) continue
        }

        let prepared: Source | undefined
        if (afterFailure) {
          if (requestedAudio) setSelectedSource(next)
          prepared = await prepareAlternatives(
            alternatives().filter((d) => d.fileId !== undefined),
            failedBeside,
          )
          work.signal.throwIfAborted()
          // One failure, then a race over every file left: none opened.
          afterFailure = false
          if (!prepared) {
            next = alternatives()[0]?.next
            continue
          }
          next = prepared.next
        }
        const number: number = next
        lastAttempt = number
        attempted.add(number)
        if (requestedAudio) setSelectedSource(number)
        const id = details.find((d) => d.next === number)?.fileId
        if (id) triedFiles.add(id)
        try {
          const candidate = prepared ?? (await resolve(number - 1, id))
          work.signal.throwIfAborted()
          if (manual) confirmPick(candidate, number, id)
          if (filmInPlay && manual) await preview(candidate)
          work.signal.throwIfAborted()
          if (requestedAudio)
            setAudioResults((results) => ({ ...results, [number]: 'playable' }))
          return candidate
        } catch (error) {
          work.signal.throwIfAborted()
          if (error instanceof PreparationUnknown) throw error
          reserved = lookOf(error) ?? reserved
          const result = fileFailure(error)
          if (!manual || !source || !result) throw error
          if (id) gone.add(id)
          const lost =
            (error instanceof PreviewFailure && error.lost) ||
            (id !== undefined && setAside.current.has(id))
          if (result === 'restricted') restrict(listing ?? source, number, id)
          else if (requestedAudio && !lost)
            setAudioResults((results) => ({ ...results, [number]: result }))
          const reason =
            error instanceof PlaybackProblem ? error.code : undefined
          const detail = details.find((d) => d.next === number) ?? {
            next: number,
          }
          // One without her voice still opens.
          if (!lost)
            learned.current.failed(
              detail,
              result === 'unconfirmed' ? 'voice_unavailable' : reason,
            )
          if (reason === 'preparing') tellCopies()
          if (retry && !retry.refused(detail, reason)) throw error
          if (!requestedAudio && !(retry && reason === 'preparing')) throw error
          exhausted = error
          afterFailure = true
          next = requestedAudio ? alternatives()[0]?.next : undefined
        }
      }
    }
    /** A quality she asks for: what is known to be slow comes when none of its
     * others opened. */
    async function searchAgain() {
      let found: Source | undefined
      let failed: unknown
      try {
        found = await search()
      } catch (error) {
        work.signal.throwIfAborted()
        if (notOfAFile(error) || refuses(error)) throw error
        failed = error
      }
      if (found && heightOf(found) === exact.current?.height) return found
      if (slowAgain()) {
        found?.converted?.leave()
        return search()
      }
      if (!found) throw failed
      return found
    }
    // The list may only assume English (#5940). Ask for inspected tracks
    // once, leaving even a lone file eligible for the server to verify.
    function needsInspection(found: Source) {
      if (
        !props.episode ||
        !fixed ||
        mediaFailed ||
        !automatic ||
        avoided.current
      )
        return false
      const detail = detailOf(found)
      return (
        detail?.resolution === fixed &&
        (props.profile.preferredAudioLanguage === 'original' ||
          onlyOriginal(onlyAudio(props.profile))) &&
        (!takesOver.voice ||
          speaks(originals ?? found.originalAudio, takesOver.voice)) &&
        (detail.assumedAudio ||
          detail.ambiguousAudio ||
          detail.audioEvidence === 'advertised' ||
          !(found.audio ?? detail.audio)?.length)
      )
    }
    function isFallback(found: Listed) {
      return inherits && heightOf(found) !== exact.current?.height
    }
    /** Whether `turnOf` rules `found`. A film at the remembered height plays as
     * in Automática, unless she left a language. */
    function takesTurns(found: Listed) {
      return (
        inherits &&
        (Boolean(props.episode) ||
          avoided.current !== undefined ||
          isFallback(found))
      )
    }
    const saysNoVoice = (found: Voiced) => statesNone(detailOf(found) ?? found)
    /** After a file that stopped, when `found` plays if it says no voice: after
     * every one that says it has the `wanted` one, and before any in another
     * voice (#3778, #6053). Undefined when it says one, or when it may not play
     * without: with "Só estes" (#3937), or at another height than the one
     * remembered (#5978). */
    function silentTurn(found: Voiced, wanted: string | undefined) {
      if (
        !mediaFailed ||
        props.profile.onlyAudioLanguages ||
        isFallback(found) ||
        !saysNoVoice(found) ||
        // This browser read it, and it has another voice (#4891).
        (wanted &&
          setAsideFor(browserStorage(), wanted).has(found.fileId ?? ''))
      )
        return undefined
      const waits =
        wanted &&
        found.sourceDetails?.some(
          (file) =>
            file.fileId &&
            file.fileId !== found.fileId &&
            !file.camera &&
            !leftOut().includes(file.fileId) &&
            speaks(file.audio, wanted),
        )
      return voices.lastTurn || !waits ? 'now' : 'last'
    }
    /** When `found` plays for a remembered quality, by the voice it says it has.
     * In another height only for `mayFallBack`. In that height any language she
     * lets start plays too, but for a profile that asks for the original a dub
     * comes last. So does the language she left by "Assistir em outro idioma":
     * any other plays before it as the title opens. One that breaks later does
     * not bring it back: Automática is offered. */
    function turnOf(found: Voiced): 'now' | 'last' | 'never' {
      const detail = detailOf(found)
      const confirmed = detail?.audioEvidence === 'confirmed'
      const audio = confirmed ? detail.audio : (found.audio ?? detail?.audio)
      const known = originals ?? found.originalAudio ?? []
      const fallback = isFallback(found)
      const said =
        audio?.some(namesLanguage) &&
        !guessedAudio(found) &&
        !detail?.assumedAudio &&
        !(
          confirmed &&
          (detail.ambiguousAudio || detail.fileId !== found.fileId)
        )
      // What takes over from a film keeps its voice.
      if (
        (mediaFailed || filmInPlay) &&
        takesOver.voice &&
        !speaks(audio, takesOver.voice)
      )
        return silentTurn(found, takesOver.voice) ?? 'never'
      const left = voices.lastTurn ? undefined : avoided.current
      if (left) {
        const other = audio?.some(
          (tag) => namesLanguage(tag) && language(tag) !== language(left),
        )
        if (said && other) return 'now'
        return said || !fallback ? 'last' : 'never'
      }
      const asked = turns?.lost ? takesOver.voice : selected
      const picked = asked !== undefined && speaks(audio, asked)
      if (!picked && !acceptsAudio(props.profile, audio, known)) return 'never'
      const { preferredAudioLanguage } = props.profile
      const hers = mayFallBack(audio, asked ?? preferredAudioLanguage, known)
      if (fallback) return said && hers ? 'now' : 'never'
      if (asked !== undefined && !picked) return 'never'
      if (said && hers) return 'now'
      if (onlyOriginal(onlyAudio(props.profile))) return 'never'
      if (voices.lastTurn || (hers && !guessedAudio(found))) return 'now'
      const dub = preferredAudioLanguage === 'original' && known.length > 0
      return said && !dub ? 'now' : 'last'
    }
    function leaveVoice(fileId: string, turn: 'last' | 'never') {
      otherVoices.add(fileId)
      if (turn === 'last') forLast.add(fileId)
      if (!recovery.failedFiles.includes(fileId))
        recovery.failedFiles.push(fileId)
    }
    /** Leaves out every file of a list that states a voice with no turn now:
     * asked for one by one, each would be fetched first. The file of the answer
     * itself has its own turn, unless the debrid still downloads it: one that
     * will be refused is not waited for. */
    function leaveListed(found: ListAnswer) {
      const { sourceDetails = [], advance } = found
      const known = originals ?? found.originalAudio ?? []
      const own = advance?.fileId ?? found.fileId
      for (const file of sourceDetails) {
        const { fileId, audio, assumedAudio, ambiguousAudio } = file
        const states = audio?.some(namesLanguage)
        if (!fileId || !states || assumedAudio || ambiguousAudio) continue
        const other = { ...found, ...file, fileId }
        // With no original known, the answer may still say that it is one.
        const unknown = !known.length && !avoided.current && isFallback(other)
        if (unknown || !takesTurns(other)) continue
        const its = turnOf(other)
        if (its === 'now') continue
        if (fileId !== own) leaveVoice(fileId, its)
        else if (advance?.reason === 'preparing' && automatic) {
          otherVoices.add(fileId)
          if (its === 'last') forLast.add(fileId)
        }
      }
    }
    /** Leaves `found` out for its voice, and the next file has its turn. False
     * when none is left. */
    function passOver(found: Source, turn: 'last' | 'never') {
      const { fileId, remaining, converted, sourceDetails = [] } = found
      converted?.leave()
      work.signal.throwIfAborted()
      if (!fileId || otherVoices.has(fileId)) return false
      leaveVoice(fileId, turn)
      if (turn === 'last' && saysNoVoice(found)) silent.add(fileId)
      recovery.remaining = remaining
      leaveListed(found)
      const { failedFiles } = recovery
      const left = (file: SourceDetail) =>
        !file.unplayable && !(file.fileId && failedFiles.includes(file.fileId))
      return (
        (remaining ?? 1) > 0 &&
        (!sourceDetails.length || sourceDetails.some(left))
      )
    }
    /** Whether an original played, or may still open: then a dub has no turn by
     * itself. "Próxima fonte" gives up on one being prepared. */
    function originalWaits() {
      if (avoided.current) return false
      if (originalPlayed.current === playedTitle) return true
      const later = [setAside.current, slow.current.files]
      return known().some(
        ({ fileId, audio }) =>
          fileId &&
          later.some((files) => files.has(fileId)) &&
          (originals ?? listed.current.originalAudio)?.some((code) =>
            speaks(audio, code),
          ),
      )
    }
    /** `files` were left out for their voice alone: one that failed stays out. */
    function bringBackVoices(files: ReadonlySet<string>) {
      const out = new Set(leftOut())
      bringBack(new Set([...files].filter((id) => !out.has(id))))
      for (const id of files) otherVoices.delete(id)
    }
    /** No file opened in the voice looked for: the next one that may take over
     * has its turn. False when there is none. */
    function nextVoice(error: unknown) {
      work.signal.throwIfAborted()
      if (
        !turns ||
        turns.left.length < 2 ||
        error instanceof PreparationUnknown ||
        notOfAFile(error) ||
        refuses(error)
      )
        return false
      turns.left.shift()
      takesOver.voice = turns.left[0]
      recovery.requestedAudio = only()
      bringBackVoices(otherVoices)
      forLast.clear()
      voices.lastTurn = false
      leaveListed(listed.current)
      return true
    }
    /** With nothing else left, those left for last have their turn, once. */
    function takeLast(error: unknown) {
      work.signal.throwIfAborted()
      // One that says no voice is no dub: it waits for no original (#6053).
      const files = originalWaits() ? silent : forLast
      if (
        voices.lastTurn ||
        !files.size ||
        error instanceof PreparationUnknown ||
        notOfAFile(error) ||
        refuses(error)
      )
        throw error
      voices.lastTurn = true
      bringBackVoices(files)
      return find()
    }
    async function find(): Promise<Source> {
      let searched = await (newQuality ? searchAgain() : search())
      const titleAudio = originals ?? searched.originalAudio
      if (needsInspection(searched)) {
        searched.converted?.leave()
        work.signal.throwIfAborted()
        recovery.verifyOriginal = true
        searched = await engine.resolve(0, most, {
          ...recovery,
          waits: waitFor,
          trace: trace.begin('retry'),
        })
      }
      // At the remembered height a film plays as in Automática.
      if (takesTurns(searched)) {
        const turn = turnOf(searched)
        if (turn === 'now') return searched
        if (passOver(searched, turn)) return find()
        throw new NoSource()
      }
      const detail = detailOf(searched)
      const checkTrack =
        recovery.verifyOriginal ||
        (switching && detail?.audioEvidence === 'confirmed')
      const pinned = filmInPlay || manual ? undefined : pinnedHeight()
      if (
        (fixed && heightOf(searched) !== fixed) ||
        (pinned && heightOf(searched) !== pinned)
      ) {
        searched.converted?.leave()
        throw new NoSource()
      }
      const lookedFor = takesOver.voice ?? automaticLanguage(props, searched)
      const its =
        (takesOver.voice || switching) && silentTurn(searched, lookedFor)
      if (its === 'now') return searched
      if (its) {
        if (passOver(searched, its)) return find()
        throw new NoSource()
      }
      if (
        checkTrack &&
        (!searched.fileId ||
          detail?.fileId !== searched.fileId ||
          detail.audioEvidence !== 'confirmed' ||
          detail.ambiguousAudio)
      ) {
        searched.converted?.leave()
        throw new NoSource()
      }
      const audio = searched.audio ?? detail?.audio
      // A cold start may first learn the originals here. Another copy can
      // speak a higher-ranked one. Check this file, keeping a chosen voice.
      const requireOriginal =
        switching &&
        (recovery.verifyOriginal ||
          (!takesOver.voice &&
            props.profile.preferredAudioLanguage === 'original' &&
            detail?.audioEvidence === 'confirmed') ||
          onlyOriginal(onlyAudio(props.profile)))
      const dialogue =
        takesOver.voice ??
        (requireOriginal
          ? titleAudio?.find(
              (code) =>
                namesLanguage(code) &&
                speaks(audio, code) &&
                acceptsAudio(props.profile, [code], titleAudio),
            )
          : switching
            ? automaticLanguage(props, searched)
            : undefined)
      if (requireOriginal && (!dialogue || !speaks(titleAudio, dialogue))) {
        searched.converted?.leave()
        throw new NoSource()
      }
      if (dialogue) {
        if (
          guessedAudio(searched) ||
          (requireOriginal && detail?.assumedAudio) ||
          (checkTrack && !speaks(detail?.audio, dialogue)) ||
          !speaks(audio, dialogue)
        ) {
          searched.converted?.leave()
          throw new NoSource()
        }
        return searched
      }
      if (fixed) return searched
      const preference = preferredLanguage()
      return preference && !exact.current?.anyAudio
        ? preferredAgain(searched, preference, capOf(maxResolution))
        : searched
    }
    /** Qualidade, over a film that plays: the first eligible file with a picture.
     * Undefined when the best one is the film's. */
    async function findBeside(playing: Source) {
      const asked = exact.current?.height
      const hers = press.covers !== undefined
      const takes = (file: Omit<SourceDetail, 'next'>) =>
        (!asked || file.resolution === asked) &&
        replacesFilm(
          qualityAsked(preferredLanguage()),
          file,
          { audio: playing.audio, ...detailOf(playing) },
          Boolean(props.episode),
        )
      // What comes after the film is not worth a download (#4669).
      for (const file of playing.sourceDetails ?? [])
        if (file.toFetch && file.fileId && wellKnown(file) && !takes(file))
          recovery.failedFiles.push(file.fileId)
      while (true) {
        let found: Source
        try {
          found = await find()
        } catch (error) {
          if (
            !retry ||
            !(error instanceof PlaybackProblem) ||
            error instanceof PreparationUnknown ||
            error.code !== 'preparing'
          )
            throw error
          await retry.wait()
          work.signal.throwIfAborted()
          // Reopen only temporary exclusions. A refusal survives every poll.
          recovery.failedFiles = recovery.failedFiles.filter(
            (id) => !preparing.current.has(id) || failedFiles.current.has(id),
          )
          preparing.current.clear()
          continue
        }
        work.signal.throwIfAborted()
        const drop = () => {
          found.converted?.leave()
          engine.activate(playing.url)
        }
        const same =
          (found.fileId ?? found.url) === (playing.fileId ?? playing.url)
        if (same && (!asked || asked === heightOf(playing))) {
          drop()
          relist(playing, playing.sourceDetails ?? [], found, playing.fileId)
          // Now it plays for its quality: another copy takes over from it.
          if (asked) setSource((now) => now && { ...now, manual: undefined })
          return undefined
        }
        const opened = detailOf(found) ?? { audio: found.audio }
        // It is there by now.
        if (same || !takes({ ...opened, toFetch: undefined })) {
          drop()
          // The film is none of the files her press may lead to.
          if (same && hers) press.covers = true
          const listed = found.sourceDetails ?? []
          // Every one like it at once: none may ever take the film's place.
          const passed = listed.filter(
            (d) => d.fileId !== playing.fileId && wellKnown(d) && !takes(d),
          )
          for (const { fileId } of [found, ...passed])
            if (fileId && !recovery.failedFiles.includes(fileId))
              recovery.failedFiles.push(fileId)
          // What the server had ready may come before one that goes before the
          // film. With none of those left, the pick ends.
          const left = listed.some(
            (d) =>
              d.fileId &&
              !d.unplayable &&
              !recovery.failedFiles.includes(d.fileId) &&
              !blocked.current.has(d.fileId) &&
              accepts(d) &&
              takes(d),
          )
          passedBy.ending = same ? 'same_file' : 'not_better'
          if (!left || !found.fileId) throw endedIn(passedBy.ending)
          continue
        }
        try {
          await preview(found)
          return found
        } catch (error) {
          work.signal.throwIfAborted()
          drop()
          if (!(error instanceof PreviewFailure) || !found.fileId) throw error
          // An incompatible one was told by its link's test.
          if (error.result !== 'incompatible')
            tell(`preview_${error.result}`, {}, found.next)
          recovery.exclude(
            found.fileId,
            error.lost ? 'media_stalled' : error.result,
          )
          recovery.failedFiles.push(found.fileId)
        }
      }
    }
    leaveListed(listed.current)
    const budget = recovery.remaining
    const findInTurn = (): Promise<Source> =>
      find()
        .catch((error: unknown) => {
          const stopped = comeBack.current
          if (
            recovery.verifyOriginal ||
            !stopped.size ||
            !(error instanceof NoSource)
          )
            throw error
          for (const file of stopped) {
            setAside.current.delete(file)
            slow.current.files.delete(file)
          }
          comeBack.current = new Set()
          links.current = recovery.links = []
          recovery.failedFiles = [...leftOut(), ...otherVoices]
          recovery.remaining = budget
          return find()
        })
        .catch(takeLast)
        .catch((error: unknown) => {
          if (!nextVoice(error)) throw error
          return findInTurn()
        })
    let chosen: Source
    try {
      const opens =
        filmInPlay && !manual ? findBeside(filmInPlay) : findInTurn()
      // One that no race came to goes with the search.
      void opens.then(
        () => going.drop(),
        () => going.drop(),
      )
      // Not everything it waits for hears of the abort.
      const found = await (pick
        ? Promise.race([opens, aborted(work.signal)])
        : opens)
      clock?.end()
      if (version !== revision.current) return
      if (!found) {
        setPending(false)
        keepsFilm('cancelled')
        return
      }
      // A fallback in the language of the profile misses nothing.
      const preference = isFallback(found)
        ? (selected ?? languageNow())
        : preferredLanguage()
      const lost =
        lostNote(turns, found) ??
        (mediaFailed &&
        pickLost.current &&
        found.audio?.length &&
        !speaks(found.audio, pickLost.current)
          ? missedNote(pickLost.current, onlyLanguage(found.audio))
          : undefined)
      chosen = {
        ...found,
        // Another language plays for the profile's, which this browser did
        // not play or reach: the app or the Motor is offered (#2578, #2765).
        ...(preference &&
          !speaks(found.audio, preference) &&
          playsElsewhere(preference, capOf(maxResolution)) && {
            preferredAudio: preference,
            motorless: !engine.hasMotor(),
          }),
        // The player says which language did not open, and which plays; the
        // file that played last comes back without a word (#2703).
        ...(preference &&
          found.audio?.length &&
          !speaks(found.audio, preference) &&
          !(
            previousPlay(props).picked &&
            found.fileId === previousPlay(props).fileId
          ) && {
            missed: missedNote(preference, onlyLanguage(found.audio)),
          }),
        ...(lost && { missed: lost }),
        ...(manual && {
          manual: true,
          byHand: !requestedAudio,
          pickedVoice: requestedAudio,
        }),
        ...(pick && {
          told: pickTold(pick, 'changed', {
            quality: heightOf(found),
            has: hasPicked(found),
          }).notice,
        }),
        // The player says the last one did not open (#2052), or that the
        // one she chose took over (#2097).
        ...(mediaFailed ? { replaced: true } : source && { chosen: true }),
      }
    } catch (error) {
      clock?.end()
      if (version !== revision.current) return
      if (stopped.current) pickLost.current = requestedAudio
      tellCopies()
      setRecovering('')
      const exhausted =
        !manual &&
        exact.current &&
        error instanceof NoSource &&
        !notAiredOf(error)
      // No other file came: the link left for one still may play, as before
      // (#4891). A link that fails is forgotten, so it is tried once.
      if (opens && !refuses(error)) {
        leaveOut()
        takeBack()
        setPending(false)
        return replayKept(opens)
      }
      // Nothing allowed came, for whatever reason: the film stays, and its own
      // way is given time to come back, once (#6022).
      if (
        mediaFailed &&
        source &&
        !refuses(error) &&
        !searched(source) &&
        brokeOnItsWay(source, trigger)
      ) {
        setPending(false)
        goesOnWith(source)
        return
      }
      if (
        (mediaFailed || failure?.mediaFailed) &&
        source &&
        (error instanceof NoSource ||
          (!manual && fileFailure(error) === 'restricted'))
      ) {
        await ranOut(source, manual ? from + 1 : undefined, undefined, error)
        if (version !== revision.current) return
      } else {
        let failed: Failure =
          error instanceof PreviewFailure
            ? {
                mediaFailed: false,
                code: `preview_${error.result}`,
                message: error.message,
              }
            : failureOf(error, props, { from, mediaFailed, source })
        if (
          !source &&
          blocked.current.size &&
          (fileFailure(error) === 'restricted' || error instanceof NoSource)
        ) {
          const files = listed.current.sourceDetails ?? []
          const every =
            files.length > 0 &&
            files.every((d) => d.fileId && blocked.current.has(d.fileId))
          failed.discoverAgain = true
          failed.blocked = blocked.current.size
          failed.message =
            error instanceof NoSource
              ? 'Nenhuma fonte nova disponível. Consulte “Onde assistir” na ficha do título.'
              : 'Nenhuma das fontes encontradas abriu. Você pode buscar outras ou consultar “Onde assistir”.'
          if (every) Object.assign(failed, allBlocked(files.length))
        }
        if (
          automatic &&
          !pick &&
          !recovery.verifyOriginal &&
          error instanceof NoSource &&
          !notAiredOf(error)
        ) {
          const asked = await askedLanguage(error)
          if (version !== revision.current) return
          if (asked)
            Object.assign(failed, asked, {
              actions: ['settings'],
              // Her own limit: nothing broke.
              refused: !tried.current && !error.tried,
            })
        }
        // What she plays goes on, and a pick says how it ended.
        if (!pick && fileFailure(error) && !notAiredOf(error))
          failed = offeringRecordings(failed, listed.current, Number(manual))
        if (pick && error instanceof NoSource)
          failed.ending =
            error.ending ??
            passedBy.ending ??
            (requestedAudio ? 'no_language' : 'nothing_found')
        if (exhausted && !failed.refused) offerAutomatic(exact.current?.height)
        if (pick && !exhausted) endChoice('failed', before)
        if (pick && !failed.terms && !failed.refused) {
          const why =
            error instanceof PreparationUnknown ? UNKNOWN_PREPARATION : ''
          keepsFilm('failed', why)
          if (!manual) {
            // The notice is all it says: the film never stopped.
            reportFailed(failed)
            setPending(false)
            return
          }
          // The failure says it, with its ways on.
          setPicked(undefined)
          const { notice } = pickTold(pick, 'failed')
          failed.message =
            why || saysNoMore(error)
              ? [why, notice].filter(Boolean).join(' ')
              : [notice, failed.message].filter(Boolean).join(' ')
        } else if (
          requestedAudio &&
          fileFailure(error) &&
          (attempted.size > 1 || !(error instanceof PreviewFailure))
        )
          failed.message =
            'Áudio em ' +
            languageName(requestedAudio) +
            ' indisponível. ' +
            failed.message
        if (requestedAudio && source?.audio?.length)
          seekBeside(source, requestedAudio)
        fail(failed, manual ? from + 1 : undefined)
      }
      setPending(false)
      return
    }
    if (version !== revision.current) return
    // The converter gave nothing of the files in her language (#3319).
    const missed = unconverted.current.size ? preferredLanguage() : undefined
    if (
      missed &&
      !speaks(chosen.audio, missed) &&
      !isPicked(chosen.fileId) &&
      (await asksFirst()) &&
      (await askFirst(missed)) !== 'another'
    )
      return
    if (version !== revision.current) return
    stalled.current = 0
    setLooking(undefined)
    if (newQuality || (requestedAudio && !mediaFailed))
      pickedFile.current = undefined
    for (const file of chosen.rejectedFiles ?? []) failFile(file)
    if (filmInPlay) {
      // Another file would take the question to the TV away with the player.
      const letGo = () => setReplacement(undefined)
      work.signal.addEventListener('abort', letGo, { once: true })
      await film.stays()
      work.signal.removeEventListener('abort', letGo)
      if (version !== revision.current) return
      setReplacement(undefined)
      show(chosen, false, only())
    } else await resume(chosen, version)
    if (version !== revision.current) return
    if (newQuality || (manual && !requestedAudio))
      slow.current.lowered = undefined
    slow.current.files.delete(chosen.fileId ?? '')
    if (manual) holdVoice(requestedAudio)
    // Until the new source shows: the wait it ends is still on (#3237).
    setRecovering('')
    setPending(false)
    void restOfList(chosen, version, recovery)
  }
  /** After a failed read: "Tentar de novo" reads it again, "Começar do
   * início" plays from 0 and saves no position in this play. */
  async function settle(fromStart: boolean) {
    const waiting = held.current
    if (!waiting || pending) return
    starts.begin({ trigger: fromStart ? 'play' : 'resume', at: tapTime() })
    setFailure(undefined)
    if (fromStart) {
      held.current = undefined
      startOver()
      show(waiting, true)
      return
    }
    setPending(true)
    const version = revision.current
    await resume(waiting, version)
    if (version === revision.current) setPending(false)
  }
  const startOnce = useEffectEvent((opening = false) => {
    if (!opening)
      return void requestPlay({
        from: 0,
        intent: 'goes-on',
        byItself: again === 'itself',
      })
    checkpoint.come()
    void playAs(takeStart(props.episode?.episodeId) ?? 'unknown')
  })
  const started = useRef(false)
  useEffect(() => {
    if (props.resumeNow && !started.current) {
      started.current = true
      startOnce(true)
    }
  }, [props.resumeNow])
  useEffect(() => {
    if (again) startOnce()
  }, [again])
  /** The film ended while another file was on its way, and that one did not
   * come: the next one does. */
  function goOnFromStop() {
    const trigger = stopped.current
    const at = waitedAt.current
    waitedAt.current = undefined
    if (at !== undefined) stopped.current = undefined
    // The picture may have gone on by itself during the pick.
    const plays =
      trigger === 'stalled' && at !== undefined && movedFrom(live(), at)
    if (source && trigger && !plays) void play(source.next, true, trigger)
    stopped.current = undefined
  }
  const goOn = useEffectEvent(goOnFromStop)
  useEffect(() => {
    if (!pending) goOn()
  }, [pending])
  const candidate = useEffectEvent(nextBeside)
  const opening = useEffectEvent(() =>
    startPlayback(
      () => candidate(),
      undefined,
      undefined,
      // What the Motor converts has the waits of a conversion.
      props.episode || source?.container === 'remux' || !holdsTwo()
        ? undefined
        : () => candidate(true),
    ),
  )
  // A new play can reopen the same URL after the previous attempt ended.
  const currentPlay = source?.url ? shownGeneration : undefined
  useEffect(() => {
    if (currentPlay === undefined) return
    const attempt = opening()
    startup.current = attempt
    if (retained.current) void attempt.probe()
    return () => {
      attempt.cancel()
      if (startup.current === attempt) startup.current = undefined
    }
  }, [currentPlay])
  const waiting = converting !== undefined && converting === source?.fileId
  useEffect(() => {
    if (currentPlay !== undefined) startup.current?.converting(waiting)
  }, [currentPlay, waiting])
  useEffect(() => {
    if (!waiting) return
    const finish = starts.stage('conversion')
    const converted = trace.converting()
    return () => {
      converted()
      finish()
    }
  }, [waiting, starts, trace])
  // The player may stay for another title: nothing of the slow files of the one
  // before is left to it, once `leaveListing` let go of them (#5304), nor of
  // the copies it tried (#5757).
  const slowScope = useRef(scope)
  const recallPick = useEffectEvent(() => {
    pickedFile.current = handPicked(props)
    reduced.current = undefined
  })
  useEffect(() => {
    if (slowScope.current === scope) return
    slowScope.current = scope
    slowChange.current = undefined
    goingLinks.current = new GoingLinks()
    afterSlow.current = undefined
    slow.current.clear()
    recallPick()
    learned.current.clear()
    setCopies(NO_COPIES)
  }, [scope])
  // A kept link can play before its listing arrives.
  const listedFiles = source?.sourceDetails
  useEffect(() => {
    if (listedFiles?.length) void startup.current?.available()
  }, [listedFiles])
  /** The server's subtitles for `shown`, while it is still the source. */
  function found(shown: Source, subtitles: FoundSubtitles) {
    setSource((now) => (now === shown ? { ...shown, ...subtitles } : now))
  }
  /** Files left for last are still to be tried (#4891). */
  const leftForLast = (shown: Source) =>
    asideFiles().some((id) => id !== shown.fileId) ||
    shown.sourceDetails?.some((d) => slow.current.isHigher(d))
  /** The Motor gave the playlist, and the first segment is on its way: on a slow
   * link a big one takes this long. Another file is looked for once, and with
   * none this one is waited for (#6055). */
  function opensSlowly(video: HTMLVideoElement) {
    if (!source || pending || failure) return
    segments.slow(video)
    if (
      retriedOpening.current ||
      refusedByDisk.current === source.url ||
      isHers(source) ||
      (noOther(source) && !leftForLast(source))
    )
      return
    retriedOpening.current = true
    slowOpening.current = source.url
    lostFilm.current = {
      url: source.url,
      reason: 'segment_timeout',
      goOn: () => segments.slow(video),
      opening: true,
    }
    void requestPlay({
      from: source.next,
      mediaFailed: true,
      trigger: 'stalled',
      firstFrame: true,
    })
  }
  /** It opened after all: the search for another file ends, and one that stops
   * later may be looked beyond again. */
  function opensAtLast() {
    if (!source || slowOpening.current !== source.url) return
    slowOpening.current = undefined
    retriedOpening.current = false
    if (lostWhy() && lostFilm.current?.opening) {
      dropBeside()
      controller.current?.abort()
      revision.current++
      setPending(false)
      goesOnWith(source)
      setRecovering('')
    }
    onlyOne.current = undefined
  }
  function stalledVideo(
    video: HTMLVideoElement,
    stage?: 'metadata' | 'picture' | 'fragment',
  ) {
    const firstFrame = stage === 'metadata' || stage === 'picture'
    if (stage === 'fragment')
      trace.note({ step: 'episode_remux', reason: 'timeout' })
    if (!source || pending || failure) return
    if (firstFrame) {
      const format =
        source.container === 'remux'
          ? 'remux'
          : source.deliveryAttempt
            ? pathOf(source.deliveryAttempt)
            : 'unknown'
      trace.note({ step: 'first_frame', reason: 'timeout', format })
    }
    // One that stands completely still has its own rule: the file that gets
    // ready for a slow one is not waited for.
    dropSlow()
    if (goesToMotor('stalled')) return
    if (stage === 'metadata' && source.container === 'remux')
      lostFilm.current = {
        url: source.url,
        reason:
          refusedByDisk.current === source.url
            ? 'not_written'
            : firstFragmentAt(video) === undefined
              ? 'motor_silent'
              : 'segment_timeout',
      }
    remember()
    const over = !source.manual && noOther(source)
    const comeBack = over && leftForLast(source)
    // Reloading the same unopened file or regenerating a stalled Motor
    // fragment repeats the same work. Allow one resolver recovery per play.
    const skipReload =
      stage === 'metadata' ||
      Boolean(props.episode && source.container === 'remux')
    if (skipReload && source.container === 'remux') holdReading(video, true)
    stoppedOn.current = video
    if (
      source.container !== 'remux' &&
      // One that never showed a picture has the limits of an opening.
      (!firstFrame || pictured.current === source.url) &&
      !comeBack &&
      waitsFor(source)
    ) {
      if (!awaited) {
        trace.media('stalled')
        testFile(source)
        tell('media_stalled')
      }
      return awaitsFile(source, video, false)
    }
    const stop =
      isHers(source) ||
      (skipReload && retriedOpening.current) ||
      (over && tried.current > 0 && !comeBack)
    if (stop || skipReload || stalled.current > 0)
      tellDelivery(source, 'stalled')
    if (stop) {
      mediaFailure('stalled', firstFrame)
      return void ranOut(source, torrents?.chosen, NOT_PLAYED)
    }
    const attempt = stalled.current++
    if (attempt === 0 && !skipReload) {
      trace.media('stalled')
      testFile(source)
      tell(firstFrame ? 'media_first_frame' : 'media_stalled')
      recover('same_file')
      setSource({
        ...source,
        note: 'Sem progresso. Tentando a mesma fonte novamente.',
      })
      setRecovering('Sem progresso. Tentando a mesma fonte novamente.')
      video.dispatchEvent(new Event(STREAM_CHANGES))
      video.load()
      starts.retry()
      starts.watch(video)
    } else if (skipReload || comeBack || (attempt === 1 && !over)) {
      if (skipReload) retriedOpening.current = true
      setRecovering('Tentando outra fonte compatível.')
      void requestPlay({
        from: source.next,
        mediaFailed: true,
        trigger: 'stalled',
        firstFrame,
      })
    } else {
      mediaFailure('stalled', firstFrame)
      const failed: Failure = {
        mediaFailed: true,
        message:
          'A reprodução parou de avançar. Escolha outra fonte ou tente de novo.',
        actions: ['sources', 'retry'],
        playEnd: over ? endedBy() : undefined,
        offerAutomatic: Boolean(exact.current),
        ...nativeOffer(props, intended(source)),
      }
      offerAutomatic(exact.current?.height)
      setFailure(failed)
      reportFailed(failed)
    }
  }
  useLayoutEffect(() => {
    leavesNow.current = leavesVoice
  })
  useEffect(() => {
    waitsNow.current = Boolean(source && waitsFor(source))
  })
  /** Whether the wait is over: another play took its place, the film went on,
   * or its time ran out, which ends the play. */
  const waitIsOver = useEffectEvent(
    ({ url, at, video }: AwaitedFile, waited: number) => {
      if (pending || failure || !source || source.url !== url) return true
      const opened = !video.error && video.readyState > 2 && !video.seeking
      // One she paused, or took back, stands where it is with the film there.
      if (opened && (video.paused || Math.abs(video.currentTime - at) > 0.5))
        return true
      if (waited < SAME_FILE_MS) return false
      ranOutOfTime(source)
      return true
    },
  )
  /** The wait at the place she went to meanwhile, with a time of its own. */
  const waitMoves = useEffectEvent((now: AwaitedFile) => {
    const { currentTime, seeking } = now.video
    if (!seeking || Math.abs(currentTime - now.at) < 1) return
    checkpoint.retrySeek(currentTime)
    return { ...now, at: currentTime, since: startClock() }
  })
  const rests = useEffectEvent(() => film.rests())
  const waitLeaves = useEffectEvent(() =>
    setRecovering((now) => (now === SAME_PLACE ? '' : now)),
  )
  const opensAgain = useEffectEvent((video: HTMLVideoElement) => {
    video.dispatchEvent(new Event(STREAM_CHANGES))
    video.load()
    starts.watch(video)
  })
  useEffect(() => {
    if (!awaited) return
    // Each time throws away what was on its way: a link that is only slow has
    // the time between them to bring the film.
    const opens = awaited.broke
      ? [BROKE_AGAIN_MS, ...OPENS_AGAIN_MS]
      : [...OPENS_AGAIN_MS]
    const { video } = awaited
    const wait = {
      ms: startClock() - awaited.since,
      until: startClock(),
      rested: false,
    }
    const look = () => {
      const now = startClock()
      // A pause is not a wait.
      if (rests()) wait.rested = true
      else wait.ms += now - wait.until
      wait.until = now
      if (waitIsOver(awaited, wait.ms)) return setAwaited(undefined)
      const moved = waitMoves(awaited)
      if (moved) return setAwaited(moved)
      if (wait.ms < (opens[0] ?? Infinity)) return
      opens.shift()
      opensAgain(video)
    }
    const plays = () => {
      if (!wait.rested) return
      wait.rested = false
      if (video.error || !video.readyState) opensAgain(video)
    }
    video.addEventListener('play', plays)
    const timer = window.setInterval(look, 1000)
    return () => {
      video.removeEventListener('play', plays)
      window.clearInterval(timer)
      waitLeaves()
    }
  }, [awaited])
  /** Plays a file or link she gave, already opened on this device: a play
   * in flight stops, and its late answer is dropped. */
  function supply(url: string) {
    dropBeside()
    asking.leave()
    replaying.current = false
    controller.current?.abort()
    stopSeeking()
    revision.current++
    held.current = undefined
    tried.current = 0
    change.current = NO_CHANGE
    stalled.current = 0
    setPending(false)
    setFailure(undefined)
    setTorrents(undefined)
    setReplacement(undefined)
    setVlc(undefined)
    setLanguageInApp(undefined)
    setEndSearch(undefined)
    setRecovering('')
    starts.begin({
      trigger: 'file-confirmed',
      sample: 'own-copy',
      at: tapTime(),
    })
    show({
      url,
      next: 0,
      sources: source?.sources ?? [],
      sourceDetails: source?.sourceDetails,
      manual: true,
      supplied: true,
    })
  }
  // For "Relatar problema" (#2928): this play, with why it failed if it did.
  // The sheet asks as it renders, so this is not an effect event.
  useEffect(() =>
    describePlaying(() => {
      if (source?.supplied) return null
      if (failure && !failure.terms && !failure.refused) {
        const { code, status, playEnd } = failure
        return [
          described(code ?? lastMedia.current, { status, playEnd }),
          watchers(),
        ]
      }
      return source || pending ? [described('reported'), watchers()] : undefined
    }),
  )
  /** The picture of the source on the screen came: of the quality of its
   * label, unless the element says another. */
  function showsQuality() {
    if (!source) return
    const label = heightOf(source)
    const video = live()
    learned.current.shown(
      source,
      video?.videoWidth
        ? pictureHeight(video.videoWidth, video.videoHeight, label)
        : label,
    )
    tellCopies()
  }
  /** The file prepared beside would play another language than hers. */
  function refuseBeside(file?: string) {
    const loading = (slowChange.current ?? beside.current)?.loading
    if (!loading || loading.file !== file) return false
    loading.refuse()
    return true
  }
  return {
    supply,
    waitingForConversion: waiting,
    currentPlay,
    ownsPlayback,
    /** The Episódio withheld as this one opened airs today by now (#4691). */
    aired: (nextEpisode: NonNullable<Source['nextEpisode']>) =>
      setSource((now) => now && { ...now, nextEpisode, stillToAir: undefined }),
    askedFirst: asking.asked,
    /** Nobody can tell how the download goes: she waits again, or asks for what
     * comes after it. */
    preparation,
    another,
    /** How to ask the converter again for what it did not give (#3391). */
    converterFailed: (gives: ConversionProbe) => {
      givesAgain.current = gives
    },
    /** Records that the server video proxy refused or could not read `file` (#4050). */
    proxyUnread: (file: string) => {
      proxyUnread.current.add(file)
    },
    /** A step of the page's own reading of `file` (#5287). */
    readerSaid: (file: string, step: Omit<FailureStep, 'ago'>) => {
      if (!isOfReader(step)) return
      const attempt = source?.deliveryAttempt
      if (attempt && source.fileId === file) {
        const path =
          step.format === 'server'
            ? 'conversion'
            : step.format === 'proxy'
              ? 'proxy'
              : 'direct'
        readerPath.current = { attempt, path }
      }
      const failed = readerFailure(step)
      if (failed) readerFailures.current.set(file, failed)
      else readerFailures.current.delete(file)
    },
    vlc: vlc && {
      ...vlc,
      files: vlc.files.filter(
        (file) =>
          !['missing', 'restricted'].includes(audioResults[file.next] ?? ''),
      ),
      dismiss: () => setVlc(undefined),
    },
    endSearch: pending ? endSearch : undefined,
    languageInApp,
    diagnostics: trace.read,
    searchReasons: trace.searchReasons,
    tellDelivery,
    watchDelivery: trace.watchDelivery,
    selectedSource,
    selectedLanguage,
    audioResults:
      pending && selectedLanguage && selectedSource
        ? { ...audioResults, [selectedSource]: 'pending' as const }
        : audioResults,
    replacement,
    source,
    pending: pending || again !== undefined,
    failure,
    torrents,
    /** Puts a failure away with nothing tried: she declined the terms. */
    dismissFailure: () => {
      setFailure(undefined)
      setTorrents(undefined)
    },
    play,
    /** As `play(0)`, with nobody pressing for it (#4669). */
    playByItself: (intent?: PlayRequest['intent']) =>
      requestPlay({ from: 0, byItself: true, intent }),
    playAs,
    /** She picked another track of the file that plays. */
    changes: starts.change,
    /** The element of the file on its way. */
    shows: useCallback(
      (video: HTMLVideoElement) => {
        attached.current = video
        opens.current?.player()
        starts.watch(video)
      },
      [starts],
    ),
    acceptAnyLanguage,
    chooseSource,
    goesToMotor,
    /** Her pick that opens another file, from the tap until it plays, fails or
     * is cancelled; ended, what was said of it. */
    pick:
      picked && (changing || !picked.told.changing)
        ? { kind: picked.pick.kind, told: picked.told }
        : undefined,
    qualityOffer: offerChoice
      ? {
          height: offerChoice.height,
          accept: () => answerQuality(true),
          dismiss: () => answerQuality(false),
        }
      : undefined,
    chooseQuality,
    searchQuality,
    voice,
    holdVoice,
    marked,
    searchWith,
    close,
    settle,
    found,
    /** The quality she picked. Without the remembered one, the one that plays
     * for want of it (#3652). */
    pickedQuality:
      qualityPick?.anyAudio ||
      !pickedQuality ||
      !source ||
      changing ||
      source.manual
        ? pickedQuality
        : (heightOf(source) ?? pickedQuality),
    ceiling: capOf(maxResolution),
    /** What this play knows of its files (#4672). */
    copies,
    stalledVideo,
    opensSlowly,
    opensAtLast,
    rescueVideo,
    cancelRescue,
    holdRescue,
    dropRescue,
    followSlow,
    measureNetwork,
    receiving: async () => (source ? engine.receiving(source) : 0),
    /** Whether the page waits for the server's converter to give the film of
     * `file`. */
    converting: (file: string, on: boolean) =>
      setConverting((now) => (on ? file : now === file ? undefined : now)),
    /** For an episode canplay alone cannot cancel the alternative. */
    pictured: () => startup.current?.ready(false),
    arrived: (seconds?: number) => startup.current?.progress(seconds),
    /** Whether the page waits for her gesture to load or play the file. */
    waitsForHer: (why: Hold) => startup.current?.hold(why),
    refuseBeside,
    tracksRead,
    leavesUnheard,
    /** Told once nothing in her language prepares beside `file`. */
    besideOver: (file?: string) => {
      const other = beside.current
      return other?.first.fileId === file ? other?.stays : undefined
    },
    note: trace.note,
    segments,
    /** The only file is waited for, and may be opened again meanwhile. */
    awaiting: awaited !== undefined,
    mediaBroke: (video: HTMLVideoElement, next: number) => {
      stoppedOn.current = video
      return play(next, true)
    },
    reached: timer.mark,
    awaitingTap: () => endPlay('awaitingTap'),
    tell,
    hold,
    wantedAudio,
    recovering,
    stopRecovery,
    languageOffer: offer && {
      language: offer.language,
      status: offer.offer.status,
      accept: acceptLanguage,
      decline: declineLanguage,
      close: closeOffer,
    },
    /** Offered only while an automatic play looks for a language. */
    watchAnotherLanguage: pending && looking ? watchAnotherLanguage : undefined,
    /** `picture`: the film shows, and is not its sound alone. False when that
     * leaves it on the TV it was to come from (#3767). */
    recovered: (picture = true) => {
      if (picture) {
        comeBack.current = new Set()
        keptVoices.current = undefined
        voiceFound()
        pickLost.current = undefined
      }
      if (
        picture &&
        source?.originalAudio?.some((code) => speaks(source.audio, code))
      )
        originalPlayed.current = playedTitle
      if (!picture && checkpoint.onItsWay()) {
        checkpoint.stay()
        trace.note({ step: 'from_tv', reason: 'no_picture' })
        if (source?.fileId) {
          failFile(source.fileId)
          unplayableHere.current.add(source.fileId)
        }
        fail({
          mediaFailed: true,
          code: 'media_decoding_format_unsupported',
          message: NOT_HERE,
          actions: ['sources', 'retry'],
        })
        return false
      }
      opens.current?.buffering()
      opens.current = undefined
      if (picture) {
        startup.current?.ready()
        retained.current?.drop()
        retained.current = undefined
        episodeTap.current = undefined
        episodeFiles.current.clear()
      }
      pictured.current = source?.url ?? ''
      showsQuality()
      replaying.current = false
      asksAnew.current = false
      if (recoveringFrom.current)
        trace.note({ step: 'recovery', reason: 'playing' })
      recoveringFrom.current = false
      if (!pending) setRecovering('')
      setTorrents(undefined)
      if (attempt.current?.fileId === source?.fileId) report(true)
      endPlay('firstFrame')
      if (!pending) seekPreferred()
      void checkpoint.arrived(leftCasa, trace.note)
    },
  }
}

/** A file that begins to open now. */
const beginning = (url: string) => ({ url, at: performance.now() })

/** The same attempt, its wait counted from here. */
const fromNow = <T extends { began: number }>(attempt: T): T => ({
  ...attempt,
  began: performance.now(),
})

/** How long the kept link has to show the film; then the title is searched
 * for (#2889). */
const LINK_WAIT_MS = 10_000
/** The same through Real-Debrid's converter: past what the page waits for a
 * converter that is down, before it plays the file as it is. */
const CONVERTED_WAIT_MS = 20_000

/** The server refuses the play itself, not a source of it. */
function refuses(error: unknown) {
  if (error instanceof TermsRequired) return true
  return (
    error instanceof PlaybackProblem &&
    (error.code === 'forbidden' ||
      ['rules', 'session', 'profile', 'playback'].includes(
        recoveryKind(error.code),
      ))
  )
}

/** `ask`, again every 5 s while it fails for a reason that passes: the film
 * plays from its link meanwhile. */
async function untilAnswered(
  ask: () => Promise<void>,
  current: () => boolean,
  passes: (error: unknown) => boolean = () => true,
) {
  while (current()) {
    try {
      return await ask()
    } catch (error) {
      if (!passes(error)) throw error
    }
    await new Promise((resolve) => setTimeout(resolve, 5_000))
  }
}
const serverAway = (error: unknown) =>
  error instanceof PlaybackProblem &&
  ['network', 'server'].includes(recoveryKind(error.code))

/** The quality of a title: the one its play asks for, and the one `kept` for
 * the next, which Ajustes may not allow now. */
type QualityChoice = { exact?: ExactQuality; kept?: number }

/** A pick that needs another file, what the player says of it now, and the
 * title's quality `before` it. */
type PickNow = { pick: PlayerPick; told: PickTold; before: QualityChoice }

/** The file did not open, and there is no more to say of it. */
const saysNoMore = (error: unknown) =>
  error instanceof NoSource ||
  (error instanceof PreviewFailure && error.result === 'incompatible')

/** The quality a play asks for beside the ceiling (#3652). */
type ExactQuality = {
  height: number
  /** She picked it for this very play. */
  anyAudio?: boolean
  /** The film stopped: those below play too, after the ones that have it
   * (#6253). */
  lowers?: boolean
  /** The language of the row she picked, marked "só em": hers has no file of
   * it. It is the first of this playback, and nothing keeps it (#4669). */
  marked?: string
  /** The voice she had picked by hand, in place of `marked`: no other plays. */
  voice?: string
}

/** Her languages under "Só estes", after the one of a row marked "só em". */
const withMarked = (hers?: readonly string[], marked?: string) =>
  hers && marked ? [marked, ...hers] : hers

type Listed = Pick<Source, 'next' | 'sourceDetails'>
const detailOf = ({ next, sourceDetails }: Listed) =>
  sourceDetails?.find((d) => d.next === next)
const heightOf = (source: Listed) => detailOf(source)?.resolution

/** What the server says around the file that already plays; an answer for
 * another file leaves out what is that file's. */
function around(answer: Source, playing: string | undefined): Partial<Source> {
  const {
    nextEpisode,
    stillToAir,
    allEpisodes,
    seasonEpisodes,
    markers,
    originalAudio,
    guessedOriginal,
  } = answer
  const title = {
    nextEpisode,
    stillToAir,
    allEpisodes,
    seasonEpisodes,
    markers,
    originalAudio,
    guessedOriginal,
  }
  if (answer.fileId !== playing) return title
  const { audioFile, styledSubtitles, linkId, fileLines } = answer
  return { ...title, audioFile, styledSubtitles, linkId, fileLines }
}

/** A torrent this computer plays, by the Motor or by the page itself. */
const ownPlay = (
  { remux, ...source }: Source & { remux?: boolean },
  url: string,
): Source => ({
  ...source,
  url,
  local: true,
  container: remux ? 'direct' : undefined,
})

/** What a page beside the Motor asks for (#2763): torrents, ranked by what
 * the page opens, and the links the Motor remuxes for it. */
const besideMotor = ({ remux }: LocalService) => ({
  torrents: true,
  motor: true,
  remux: remux || undefined,
})

/** The engine on this computer (#1938), asked only once a play needs it: a
 * torrent for a Casa without Real-Debrid, or a remux for a file the browser
 * cannot open (#1940). Nothing listening is asked again on the next play, so
 * an engine installed meanwhile is found. */
function useEngineService(reached: Reached) {
  const service = useRef<Promise<LocalService | null>>(null)
  const opened = useRef(
    new Map<string, { close: () => void; fileId?: string }>(),
  )
  useEffect(() => {
    // Leaving the page unmounts nothing: the engine is told on the way out.
    function close() {
      for (const entry of opened.current.values()) entry.close()
      opened.current.clear()
    }
    window.addEventListener('pagehide', close)
    return () => {
      window.removeEventListener('pagehide', close)
      close()
    }
  }, [])
  async function find() {
    if (!service.current) service.current = findLocalService()
    const found = await service.current
    if (!found) service.current = null
    // Found once, it may make seek-bar thumbnails later (#1948).
    else rememberLocalService(browserStorage(), found)
    return found
  }
  /** The Motor, when this browser found it before and it runs now. */
  async function known() {
    const found = await (service.current ?? knownLocalService(browserStorage()))
    if (found) service.current = Promise.resolve(found)
    return found
  }
  async function open(
    local: LocalService,
    source: LocalSource,
    signal: AbortSignal,
  ) {
    signal.throwIfAborted()
    const url = await openLocal(local, source, (input, init) =>
      fetch(input, { ...init, signal }),
    )
    if (signal.aborted) {
      closeLocal(local, source)
      signal.throwIfAborted()
    }
    // Keep the playing torrent or remux open until the replacement is usable.
    opened.current.set(url, { close: () => closeLocal(local, source) })
    return url
  }
  /** A torrent in this browser (#2573), its peers kept, as an engine's
   * source is, until a replacement plays or she leaves. */
  async function openBrowser(
    { torrent, fileId }: Offered,
    signal: AbortSignal,
  ) {
    const played = await openBrowserTorrent(torrent, signal, reached)
    if (signal.aborted) {
      played.close()
      signal.throwIfAborted()
    }
    opened.current.get(played.url)?.close()
    opened.current.set(played.url, { fileId, close: played.close })
    return played
  }
  function activate(url?: string, retainedFile?: string) {
    for (const [other, entry] of opened.current)
      if (other !== url && (!retainedFile || entry.fileId !== retainedFile)) {
        entry.close()
        opened.current.delete(other)
      }
  }
  function close(url: string) {
    opened.current.get(url)?.close()
    opened.current.delete(url)
  }
  return { find, known, open, openBrowser, close, activate }
}

type Advance = {
  fileId: string
  next: number
  remaining: number
  reason: PlayCode
  /** The server was only slow with it, and did not refuse it. */
  slow?: true
  links?: string[]
} & Preparing
const advanceReason = ({ reason, slow }: Advance) =>
  slow ? 'file_stalled' : reason
/** The server's next file is known to lack the language (#4891): it is left
 * out before anything opens it. */
class LacksLanguage extends Error {}

class AdvanceSource extends Error {
  constructor(readonly step: Advance) {
    super(step.reason)
  }
}
/** What a look at the file that the play waits for says of it: none is left
 * besides it that goes first. */
function lookOf(error: unknown): Preparing | undefined {
  if (error instanceof PlaybackProblem) return error.look
  if (!(error instanceof AdvanceSource)) return undefined
  const { reason, remaining } = error.step
  return reason === 'preparing' && remaining === 0 ? error.step : undefined
}
/** Whether the request got no answer to go by, as one that says nothing of the
 * file. */
const isUnanswered = (error: unknown) =>
  error instanceof PlaybackProblem &&
  [
    'network_error',
    'network_timeout',
    'network_offline',
    'gateway_error',
  ].includes(error.code)
/** The most a play at `quality` asks for: this device's own limit without one
 * (0), or when it is lower. */
function capOf(quality: number) {
  const device = readMaxQuality(browserStorage())
  return Math.min(device, quality || device)
}

/** What a report says beside the play as it is. */
type SaidOfFailure = Pick<
  PlayFailure,
  'status' | 'ending' | 'playEnd' | 'audio' | 'subtitle' | 'took'
>

type RecoveryOptions = {
  alignmentPreview?: boolean
  verifyOriginal?: boolean
  retainTorrent?: (link: GoingLink) => void
  episodeTap?: number
  remaining?: number
  signal: AbortSignal
  links: string[]
  preparingOnly: () => boolean
  progress: () => void
  blocked: Set<string>
  exclude: (id: string, reason: string) => void
  skipped: () => void
  failedFiles: string[]
  manual?: boolean
  /** She picked it over the film: a converter that only went silent is asked
   * again. */
  pickedOver?: boolean
  expectedFile?: string
  requestedAudio?: string
  avoidAudio?: string
  exact?: ExactQuality
  listed: (found: ListAnswer) => void
  /** With none, a file that is being prepared is not waited for. */
  waits?: WaitFor
  press?: Press
  /** The title's files a play by itself leaves for last. */
  aside?: () => string[]
  /** Beside the Motor, a file the browser opens by itself may play as it is:
   * this play goes on through the Motor when that fails (#6014). */
  opensAlone?: boolean
  trace: ResolverAttempt
}

/** A torrent the server chose for this browser, or one to try beside it
 * (#2738). */
type Offered = { next: number; fileId?: string; torrent: BrowserTorrent }

/** A torrent no peer answered for. */
const NO_PEERS: TorrentObservation = { peers: 0, throughput: 0 }

/** How long the Motor, on this same computer, has to say that it is there. One
 * that hangs would keep a film that failed waiting for 30 s (#6033). */
const MOTOR_ASKED_MS = 5000

async function askMotor<T>(
  ask: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal,
) {
  const timeout = new AbortController()
  let timer: number | undefined
  const limit = new Promise<never>((_, reject) => {
    timer = window.setTimeout(() => {
      reject(new TorrentUnavailable('silent'))
      timeout.abort()
    }, MOTOR_ASKED_MS)
  })
  try {
    return await Promise.race([
      ask(AbortSignal.any([signal, timeout.signal])),
      limit,
    ])
  } finally {
    // A successful play still needs its signal for episode preparation.
    window.clearTimeout(timer)
  }
}

async function probeMotor(signal: AbortSignal) {
  const service = await knownLocalService(browserStorage(), (input, init) =>
    fetch(input, { ...init, signal }),
  )
  signal.throwIfAborted()
  if (!service) throw new TorrentUnavailable('gone')
  return service
}

/** Why a file the browser was playing alone goes on through the Motor. */
type GoesWhy = Exclude<MediaTrigger, WrongFile> | 'subtitle'

/** Whether the film that stands still may be waiting for bytes. Chrome works
 * `buffered` out from the bytes of a plain file, and after a download that
 * broke it told of 12 s it did not hold. A browser that still loads has not
 * got what it wants, so only one that rests on enough film is stuck. */
const starves = (video: HTMLVideoElement) =>
  video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA &&
  (video.networkState !== HTMLMediaElement.NETWORK_IDLE ||
    heldUntil(video.buffered, video.currentTime) - video.currentTime < 1)

/** Waits until the film can spare the network. */
async function untilSpared(video: HTMLVideoElement, signal: AbortSignal) {
  while (!signal.aborted && !spares(video)) await pause(1000, signal)
}

/** Whether the film of `video` plays on, past where it stood at `at`. */
const movedFrom = (video: HTMLVideoElement | undefined, at: number) =>
  video !== undefined &&
  !video.error &&
  !video.seeking &&
  video.readyState > 2 &&
  Math.abs(video.currentTime - at) > 0.5

/** What the loading screen says as the Motor takes the file (#6014). */
const THROUGH_MOTOR = 'Continuando pelo Motor do filmes.'

/** The two ends of the file of `source`. A read the network failed says nothing
 * of the file (#6014): it is tried again, each time after a longer wait and
 * once the film can spare the network. None once `signal` is aborted. */
async function readUntil(
  source: Source,
  video: HTMLVideoElement | null,
  signal: AbortSignal,
) {
  let read = await source.inspected
  for (let turn = 0; !read && !signal.aborted; turn++) {
    await pause(readGap(turn), signal)
    if (video) await untilSpared(video, signal)
    if (signal.aborted) return
    // `file_unread` told of the first one, and the next read may work.
    read = await inspectFile(source).catch(() => undefined)
  }
  return signal.aborted ? undefined : read
}

/** Whether nothing of the file's subtitles is lost with it played as it is. */
async function subtitlesShow({ ends }: Inspected) {
  const head = ends?.head
  if (!head) return false
  const { showsSubtitles } = await import('./ass-track')
  return showsSubtitles(head)
}

/** What the loading screen says while a ready source waits for a better
 * one (#2575). */
const READY_WAIT =
  'Uma fonte já está pronta. Esperando alguns segundos por uma melhor'

/** What this browser decodes as it is (#2575): the resolver ranks a file it
 * cannot decode behind one it can. Nothing to probe, nothing said. */
function browserCapabilities() {
  if (typeof document === 'undefined') return undefined
  const { video, audio } = decodedCodecs(document.createElement('video'))
  if (typeof MediaSource === 'undefined') return { video, audio }
  // A Real-Debrid link nobody can read goes to the browser's own decoder,
  // which shows some Dolby Vision in the wrong colours (#3160).
  const blind = extensionVersion() === undefined && video.includes('HEVC')
  return {
    video,
    audio,
    // What the page reads and converts by itself (#2764, file-start.ts).
    repackage: ['mkv'],
    // From the file's host, or through the Finder's server (#3619).
    proxy: true,
    // Real-Debrid converts what it links to (#2879), and with the extension
    // the page does it (#3116). The server knows when it is down (#4917).
    convertLinks: true,
    // The picture too, where it has the threads for it (#2878).
    convertVideo: convertedPictures().filter(
      (codec) => !video.includes(codec) && !(blind && codec === 'DV'),
    ),
    convertAudio:
      typeof AudioEncoder === 'undefined'
        ? []
        : ['AC-3', 'E-AC-3', 'DTS', 'TrueHD'].filter(
            (codec) => !audio.includes(codec),
          ),
  }
}

type Note = (step: Omit<FailureStep, 'ago'>) => void
/** Told of a play's stages (#3236). */
type Reached = ReturnType<typeof playTimer>['mark']

/** The Conferência do arquivo of what `props` would play (#3318), asked as the
 * play itself asks: nothing beside the Motor or an Extension that reads the
 * Casa's links, which read any track of a file. */
function checkOf(
  props: FilmPlayerProps,
  requestedAudio?: string,
  failed: () => string[] = () => [],
): TitleCheck {
  const audio = props.profile.preferredAudioLanguage
  const storage = browserStorage()
  const maxResolution = capOf(props.profile.maxResolution)
  const acceptedAudio = requestedAudio ? undefined : onlyAudio(props.profile)
  const everyLink = readsEveryLink(storage, props.household)
  return {
    title: JSON.stringify(playScope(props)),
    about: JSON.stringify([
      audio,
      requestedAudio,
      maxResolution,
      everyLink,
      acceptedAudio,
    ]),
    async ask(signal) {
      if (
        everyLink ||
        rememberedRemux(storage) ||
        (await knownLocalService(storage))
      )
        return {}
      const ofLinks = await linkCapabilities()
      const body = {
        audio,
        requestedAudio,
        acceptedAudio,
        maxResolution,
        outputResolution: outputResolution(),
        context: browserContext(),
        browser: true,
        independent: true,
        webTorrents: browserTorrents() || undefined,
        capabilities: { ...browserCapabilities(), ...ofLinks },
        failedFiles: failed(),
        // Said, or the server takes a phone for an old app that picked (#3359).
        pickedQuality: false,
      }
      signal.throwIfAborted()
      const answer = await post(props, 'conferir', body, undefined, signal)
      return (await answer.json()) as CheckAnswer
    },
  }
}

/** The next Episode, as its own player would have it. */
function nextOf(props: FilmPlayerProps, next: Source['nextEpisode']) {
  if (!props.episode || !next?.season || !next.number) return undefined
  const { episode: episodeId, season, number, code } = next
  return checkOf({
    ...props,
    episode: { episodeId, season, episode: number, code },
  })
}

/** What the player of `props` has checked, and when (#3318). */
function useChecks(
  props: FilmPlayerProps,
  { source, pending }: ReturnType<typeof useSource>,
) {
  const [started, setStarted] = useState<string>()
  const own = checkOf(props)
  useOpenedCheck(props.episode ? undefined : own, Boolean(source) || pending)
  usePlayingCheck(own, nextOf(props, source?.nextEpisode), {
    playing: source !== undefined && source.url === started,
    // A file of hers has nothing to do with the title's.
    alone: Boolean(source?.selfSufficient || source?.supplied),
  })
  return { started: () => setStarted(source?.url) }
}

/** On a series' page: the Episode its main button plays, checked once the page
 * has been open for a moment, unless she `chose` one by then (#3318). */
export const useOpeningCheck = (
  main: FilmPlayerProps | undefined,
  chose: boolean,
) => useOpenedCheck(main && checkOf(main), chose)

/** The converted version of a Real-Debrid download, asked for once; a failure
 * is asked again. */
function conversion(
  props: FilmPlayerProps,
  download: string,
  { next, audio, sourceDetails, debridRef }: KeptSource,
  failures: ConversionFailures,
  note: Note,
  { down, last }: { down?: boolean; last?: boolean } = {},
): Conversion {
  failures.heard(download, (gave) => {
    // Only a hint for the server, which checks by itself: without it, what it
    // knows of the converter ends by its own time.
    void post(props, 'conversao', { download, debridRef, gave }).catch(() => {})
  })
  const resolution = sourceDetails?.find((s) => s.next === next)?.resolution
  let asked: ReturnType<Conversion['about']> | undefined
  const left = new AbortController()
  const { signal } = left
  const about = () => {
    if (signal.aborted || !failures.mayAsk(download))
      return Promise.resolve(undefined)
    const began = performance.now()
    const answered = (reason: string, status?: number) => {
      if (signal.aborted) return
      note({
        step: 'conversion',
        origin: 'metadata',
        reason,
        status,
        duration: Math.round(performance.now() - began),
      })
    }
    asked ??= post(
      props,
      'conversao',
      { download, debridRef },
      undefined,
      signal,
    )
      .then(
        (answer) => answer.json() as Promise<Omit<ConvertedFile, 'download'>>,
      )
      .then((file) => {
        answered('available')
        return { ...file, download, quality: convertedQuality(resolution) }
      })
      .catch(({ cause }: Error) => {
        const status = typeof cause === 'number' ? cause : undefined
        if (!signal.aborted) failures.missing(download, status)
        answered('unavailable', status)
        asked = undefined
        return undefined
      })
    return asked
  }
  return {
    download,
    failures,
    trouble: (reason, { answer, stage, status }) => {
      if (!signal.aborted)
        note({
          step: 'conversion',
          format: 'server',
          reason: reason + '/' + stage,
          origin: 'converter/' + answer,
          status,
        })
    },
    oneLanguage: audio?.length === 1,
    last,
    about,
    ask: async () => {
      if (!down && !converterRests(download)) return about()
      note({ step: 'conversion', reason: 'resting' })
      return undefined
    },
    leave: () => left.abort(),
  }
}

/** The source to play from `from` on: from the server, as the browser plays
 * it or through the engine's remux; or, once the Casa turned out to play
 * only torrents and this computer has an engine, a torrent in it. */
function useLocalEngine(
  props: FilmPlayerProps,
  note: Note,
  reached: Reached,
  network: () => PlayNetwork,
  output: () => number | undefined,
) {
  const engine = useEngineService(reached)
  const conversions = useRef(conversionAttempt())
  const [speed] = useState(() =>
    torrentSpeeds((status) =>
      note({ step: 'engine_speed', reason: 'refused', status }),
    ),
  )
  const torrentOnly = useRef(false)
  // Keep the Motor's list and its cursor even when the cached address stopped
  // answering. Only a file that needs it waits for a fresh answer (#6094).
  const motorSilent = useRef(false)
  const motor = useRef<ReturnType<typeof besideMotor>>(undefined)
  // Fixed for the play: the server numbers the sources in this order.
  const [remux] = useState(() => rememberedRemux(browserStorage()))
  const [capabilities] = useState(browserCapabilities)
  // Known by the time she presses play (#3315).
  useEffect(
    () => void linkCapabilities(remux || metLocalService(browserStorage())),
    [remux],
  )
  // What this page saw of each torrent it played or tried itself, by file
  // (#2575): the resolver ranks one without peers behind one that has them.
  const observations = useRef(new Map<string, () => TorrentObservation>())
  const observed = () =>
    observations.current.size
      ? Object.fromEntries(
          [...observations.current].map(([file, seen]) => [file, seen()]),
        )
      : undefined
  const [context] = useState(browserContext)
  /** This player's plays, apart from another device's on the same title: the
   * server numbers their files by it, and knows that the late ones are asked
   * for (#3359). */
  const [play] = useState(() => crypto.randomUUID())
  const options = (maxResolution: number) => ({
    sources: true,
    observed: observed(),
    networkSpeed: network().speed,
    context,
    audio: props.profile.preferredAudioLanguage,
    maxResolution,
    successor: props.episode ? true : undefined,
  })
  async function request<T>(
    data: object,
    {
      trace,
      episodeTap,
      verifyOriginal,
      expectedFile,
      requestedAudio,
      avoidAudio,
      exact,
      listed,
      manual,
      failedFiles,
      links,
      signal,
      blocked,
      preparingOnly,
      exclude,
      skipped,
      aside,
    }: RecoveryOptions,
  ) {
    signal.throwIfAborted()
    // The resolver puts the files in her language ahead of a last file
    // that lacks it, unless she picked it (#2705).
    // A quality she picked does not go back to it (#3240), unless she picked
    // the file after it.
    const played = manual ? {} : previousPlay(props)
    const last = exact && !played.picked ? {} : played
    const lastFile =
      last.fileId &&
      !failedFiles.includes(last.fileId) &&
      !blocked.has(last.fileId)
        ? last.fileId
        : undefined
    function remember(failures?: Record<string, string>) {
      for (const [id, reason] of Object.entries(failures ?? {})) {
        if (failedFiles.includes(id)) continue
        failedFiles.push(id)
        exclude(id, reason)
      }
    }
    const ofLinks = await linkCapabilities(remux || 'motor' in data)
    signal.throwIfAborted()
    const pinned = !manual && !!exact?.anyAudio && !exact.lowers
    const finish = trace()
    const response = await post(
      props,
      'resolver',
      {
        ...data,
        ...(exact?.marked && { audio: exact.marked }),
        capabilities: { ...capabilities, ...ofLinks, skipUnplayable: true },
        expectedFile,
        requestedAudio,
        // "Só estes": the server starts no other language by itself (#3937).
        acceptedAudio: verifyOriginal
          ? ['original']
          : manual || requestedAudio || avoidAudio
            ? undefined
            : withMarked(onlyAudio(props.profile), exact?.marked),
        avoidAudio,
        outputResolution: output(),
        // Said, or the server takes a phone for an old app that picked (#3359).
        // A quality remembered from another play is only what comes first (#5985).
        pickedQuality: pinned,
        resolution: pinned ? exact?.height : undefined,
        exactQuality: exact?.height,
        anyAudio: exact?.anyAudio,
        // `audio` says the language of a row marked "só em".
        marksAudio: exact?.anyAudio,
        preferredFile: lastFile,
        pickedFile: (lastFile && last.picked) || undefined,
        handPicked: (lastFile && last.byHand) || undefined,
        manual,
        failedFiles,
        step: true,
        startupMs:
          episodeTap === undefined
            ? undefined
            : Math.max(0, Math.floor(startClock() - episodeTap)),
        waits: true,
        play,
        preparingOnly: preparingOnly() || undefined,
        links,
        blocked: [...blocked],
      },
      finish,
      signal,
      remember,
    ).catch((error: unknown) => {
      if (error instanceof NoSource && error.listing) listed(error.listing)
      throw error
    })
    const value = (await response.json().catch(() => {
      finish(response, signal.aborted ? 'cancelled' : 'malformed')
      throw new PlaybackProblem('app_error')
    })) as T &
      Listing & {
        advance?: Advance
        fileId?: string
        audio?: string[]
        failures?: Record<string, string>
        more?: boolean
      }
    signal.throwIfAborted()
    // Only the current loopback session can attest to its own output.
    delete (value as Partial<Source>).prepareEpisode
    delete (value as { episodeRenditions?: unknown }).episodeRenditions
    remember(value.failures)
    listed(value)
    const { fileId, audio } = value
    listFiles(
      titleOf(props),
      [{ fileId, audio }, ...(value.sourceDetails ?? [])],
      value.sourceDetails && value.more === true,
    )
    if (value.advance)
      for (const _ of Object.keys(value.failures ?? {})) skipped()
    finish(response, value.advance?.reason, true, undefined, value.advance)
    const lacks = (id = '') =>
      !manual && !failedFiles.includes(id) && aside?.().includes(id) === true
    // Nor is one waited for while the debrid downloads it.
    if (value.advance?.reason === 'preparing' && lacks(value.advance.fileId))
      throw new LacksLanguage()
    if (value.advance) throw new AdvanceSource(value.advance)
    if (
      value.fileId &&
      (failedFiles.includes(value.fileId) || blocked.has(value.fileId))
    )
      throw new NoSource()
    if (lacks(value.fileId)) throw new LacksLanguage()
    return value
  }
  async function resolve(
    from: number,
    quality: number,
    recovery: RecoveryOptions,
  ): Promise<Source> {
    // Never grow the first list's budget when a refreshed ranking adds entries.
    let remaining = recovery.remaining ?? Infinity
    let reason: PlayCode = 'no_source'
    const { press = {} } = recovery
    const looks = new Looks()
    /** Whether the same is asked again: the file is waited for, or she asked for
     * what comes after it. */
    async function waited(error: unknown) {
      const look = lookOf(error)
      const known = looks.after(look, isUnanswered(error))
      // One that nobody answered is asked for again as it was.
      if (press.covers && (look || !isUnanswered(error)))
        press.covers = look?.fileId
      const after = known && (await recovery.waits?.(known))
      if (!after) return false
      if (after === 'next' && known?.fileId) {
        recovery.failedFiles.push(known.fileId)
        recovery.exclude(known.fileId, 'preparing')
        looks.end()
      }
      return true
    }
    while (true) {
      recovery.signal.throwIfAborted()
      if (!looks.waiting()) recovery.progress()
      looks.asks()
      try {
        const source = await candidate(from, quality, recovery)
        press.covers = undefined
        return {
          ...source,
          remaining: Math.min(
            remaining - 1,
            source.remaining ??
              (source.fileId
                ? source.sources.length - 1
                : source.sources.filter((n) => n > source.next).length),
          ),
        }
      } catch (error) {
        if (await waited(error)) continue
        if (!(error instanceof AdvanceSource)) throw error
        const step = error.step
        if (
          recovery.manual ||
          !step.fileId ||
          recovery.failedFiles.includes(step.fileId) ||
          !Number.isSafeInteger(step.remaining)
        )
          throw new NoSource()
        recovery.failedFiles.push(step.fileId)
        if (step.links)
          recovery.links.splice(0, recovery.links.length, ...step.links)
        recovery.exclude(step.fileId, advanceReason(step))
        if (step.reason === 'preparing' || reason === 'no_source')
          reason = step.reason
        recovery.skipped()
        remaining = Math.min(remaining - 1, step.remaining)
        if (remaining <= 0) {
          if (reason === 'no_source')
            throw new NoSource(recovery.failedFiles.length)
          throw new PlaybackProblem(reason, 0, undefined, lookOf(error))
        }
        from = step.next
      }
    }
  }
  /** The answer's debrid link, with its converted version. */
  function linked({
    download,
    converts,
    converterDown,
    converterFailedFile,
    converterLast,
    ...link
  }: Source & {
    remux?: boolean
    download?: string
    /** The browser opens the file, and the converter is known to be down. */
    converterDown?: boolean
    converterFailedFile?: boolean
    /** The same, of a file that the browser does not open (#5111). */
    converterLast?: boolean
    /** False from a debrid that converts nothing, which no Extension reads. */
    converts?: false
  }): Source & {
    remux?: boolean
  } {
    if (converts === false)
      rememberUnreadLinks(browserStorage(), props.household)
    return {
      ...link,
      converted: download
        ? conversion(
            props,
            download,
            link,
            conversions.current(link.debridRef),
            note,
            { down: converterDown || converterFailedFile, last: converterLast },
          )
        : undefined,
      ...(link.selfSufficient && { file: link.url, container: 'direct' }),
    }
  }
  async function candidate(
    from: number,
    quality: number,
    recovery: RecoveryOptions,
  ): Promise<Source> {
    const cap = capOf(quality)
    // A Motor this browser found before plays torrents from the start, as
    // the app does (#2763); any other is asked for once a play needs it.
    const local = await (torrentOnly.current ? engine.find() : engine.known())
    if (local) {
      torrentOnly.current = true
      return playTorrent(local, from, cap, recovery)
    }
    try {
      const chosen = await request<
        Source & {
          remux?: boolean
          torrent?: BrowserTorrent
          beside?: Offered[]
          download?: string
        }
      >(
        {
          ...options(cap),
          from,
          pressed: recovery.press?.covers,
          browser: true,
          // Sources beside the Casa's debrid when it refuses (#2568).
          independent: true,
          // The list comes with a failed step too, to count it (#2703).
          check: true,
          // A torrent this browser plays itself (#2573).
          webTorrents: browserTorrents() || undefined,
          remux: remux || undefined,
        },
        recovery,
      )
      const { torrent, beside = [], ...found } = chosen
      const left = recovery.aside?.() ?? []
      const others = beside.filter(({ fileId = '' }) => !left.includes(fileId))
      if (torrent)
        return inBrowser(
          found,
          [{ next: found.next, fileId: found.fileId, torrent }, ...others],
          from,
          cap,
          recovery,
        )
      const { download, debridRef } = chosen
      if (recovery.pickedOver && download)
        conversions.current(debridRef).again(download)
      const source = linked(chosen)
      return source.selfSufficient ? source : remuxed(source, recovery, cap)
    } catch (error) {
      if (!(error instanceof TorrentOnly)) throw error
      const found = await engine.find()
      if (!found) throw error
      torrentOnly.current = true
      return playTorrent(found, from, cap, recovery)
    }
  }
  /** A file the browser may not open plays through the remux when the
   * engine has one, else as it is. */
  async function remuxed(
    { remux: needed, ...source }: Source & { remux?: boolean },
    recovery: RecoveryOptions,
    ceiling: number,
  ): Promise<Source> {
    const { signal } = recovery
    if (!needed) return source
    const file = source.url
    const local = await engine.find()
    rememberRemux(browserStorage(), local?.remux === true)
    if (!local?.remux) return { ...source, file, container: 'direct' }
    const session = crypto.randomUUID().replaceAll('-', '')
    const url = await engine.open(local, { remux: file, session }, signal)
    const wanted = recovery.requestedAudio ?? automaticLanguage(props, source)
    if (
      local.episodes &&
      props.episode &&
      typeof MediaSource !== 'undefined' &&
      MediaSource.isTypeSupported(
        'video/mp4; codecs="avc1.42c028,mp4a.40.2"',
      ) &&
      !recovery.manual &&
      !recovery.exact &&
      !recovery.pickedOver &&
      !recovery.avoidAudio &&
      !source.manual &&
      wanted &&
      source.originalAudio?.includes(wanted)
    ) {
      const ask = {
        url: file,
        session,
        episode: props.episode.episodeId,
        language: language(wanted),
        ceiling,
      }
      source.prepareEpisode = prepareEpisode(
        local,
        ask,
        signal,
        (reason, status) => note({ step: 'episode_remux', reason, status }),
      )
    }
    return { ...source, url, file, local: true, container: 'remux' }
  }
  async function playTorrent(
    local: LocalService,
    from: number,
    cap: number,
    recovery: RecoveryOptions,
  ): Promise<Source> {
    motor.current = besideMotor(local)
    const { selfSufficient, ...chosen } = await request<
      Source & { remux?: boolean; torrent?: LocalTorrent }
    >(
      {
        ...options(cap),
        from,
        pressed: recovery.press?.covers,
        ...motor.current,
        check: true,
      },
      recovery,
    )
    const alone =
      selfSufficient && recovery.opensAlone && local.kind === 'motor'
    if (
      motorSilent.current &&
      !alone &&
      (chosen.torrent || chosen.remux || selfSufficient)
    ) {
      const live = await askMotor(probeMotor, recovery.signal).catch(
        (error: unknown) => {
          recovery.signal.throwIfAborted()
          note({ step: 'link', reason: 'motor_gone', origin: kindOf(error) })
          return null
        },
      )
      recovery.signal.throwIfAborted()
      if (!live || (!chosen.torrent && !live.remux)) {
        if (recovery.manual) throw new NoSource()
        return skipMotorFile(chosen)
      }
      motorSilent.current = false
    }
    // On a Casa with a debrid, its link may rank ahead (#2578): the Motor
    // remuxes one the browser does not open.
    if (!chosen.torrent) {
      const convert = (signal: AbortSignal) =>
        remuxed({ ...chosen, remux: true }, { ...recovery, signal }, cap)
      const source: Source = alone
        ? {
            ...chosen,
            file: chosen.url,
            container: 'direct',
            selfSufficient,
            throughMotor: async (signal) => {
              // The address of a Motor that stopped only fails later, with the
              // file already left.
              await probeMotor(signal)
              return convert(signal)
            },
            inspected: inspectFile(
              chosen,
              () => Promise.resolve(local),
              recovery.signal,
            ).catch((error: unknown) => {
              note({
                step: 'track',
                reason: 'file_unread',
                origin: kindOf(error),
              })
              return undefined
            }),
          }
        : selfSufficient
          ? await convert(recovery.signal)
          : await remuxed(chosen, recovery, cap)
      if (
        !motorSilent.current &&
        (alone || !selfSufficient) &&
        !chosen.remux &&
        !chosen.container &&
        !chosen.converted &&
        !recovery.preparingOnly() &&
        (!recovery.manual || recovery.alignmentPreview) &&
        !recovery.pickedOver &&
        !chosen.manual &&
        chosen.debridRef &&
        /\.mkv(?:[?#]|$)/i.test(chosen.url)
      ) {
        const playback = await nativeMatroska(
          local,
          chosen.url,
          recovery.signal,
          (reason, status) => note({ step: 'link', reason, status }),
        )
        if (playback) return { ...source, nativePlayback: playback }
      }
      return source
    }
    try {
      const url = await engine.open(
        local,
        { torrent: chosen.torrent },
        recovery.signal,
      )
      // The Motor answers once a peer gave it the list of files.
      reached('firstPeer')
      return ownPlay(chosen, url)
    } catch (error) {
      recovery.signal.throwIfAborted()
      if (!(error instanceof TorrentUnavailable) || recovery.manual) throw error
      return skipMotorFile(chosen)
    }
  }
  function skipMotorFile(chosen: Source): never {
    throw new AdvanceSource({
      fileId: chosen.fileId ?? String(chosen.next),
      next: chosen.next,
      remaining:
        chosen.remaining ??
        chosen.sources.filter((n) => n > chosen.next).length,
      reason: 'no_source',
    })
  }
  /** Opens the torrents side by side (#2738): the best whose video began to
   * arrive opens first. An episode lends one alternative to the decoder. TorrentUnavailable when none
   * sends any. */
  async function openFirst(
    torrents: Offered[],
    audio: (next: number) => boolean,
    height: (next: number) => number | undefined,
    needed: number,
    {
      signal,
      exclude,
      failedFiles,
      skipped,
      progress,
      episodeTap,
    }: RecoveryOptions,
    retain: (
      candidate: Offered,
      answer: ReturnType<typeof engine.openBrowser>,
      stop: AbortController,
    ) => void,
  ) {
    const [chosen] = torrents
    const won = await raceSources({
      candidates: torrents,
      episode:
        episodeTap === undefined
          ? undefined
          : { elapsed: () => startClock() - episodeTap },
      height: (d) => height(d.next),
      needed,
      atOnce: torrents.length,
      hers: (d) => audio(d.next),
      signal,
      retain,
      prepare: async (offer, stop) => {
        const played = await engine.openBrowser(offer, stop)
        // A ready one that lost is let go of too.
        stop.addEventListener('abort', () => engine.close(played.url), {
          once: true,
        })
        return played
      },
      failed: ({ fileId }) => {
        if (!fileId) return
        observations.current.set(fileId, () => NO_PEERS)
        // The server's step counts the one it chose.
        if (fileId === chosen.fileId) return
        failedFiles.push(fileId)
        exclude(fileId, 'no_source')
        skipped()
        progress()
      },
      fatal: (error) => !(error instanceof TorrentUnavailable),
    }).catch((error: unknown) => {
      throw error instanceof Exhausted ? error.cause : error
    })
    return { ...won.candidate, played: won.value }
  }
  /** A torrent the server chose for this browser: the Motor on this
   * computer plays it when there is one, else this page, through its WebRTC
   * peers, with the next ones tried beside it. When none answers, the server
   * gives the next such torrents; with none left, or a torrent she chose,
   * the title goes to the app. */
  async function inBrowser(
    chosen: Source,
    torrents: Offered[],
    from: number,
    cap: number,
    recovery: RecoveryOptions,
  ): Promise<Source> {
    const local = await engine.find()
    if (local) {
      torrentOnly.current = true
      return playTorrent(local, from, cap, recovery)
    }
    const file = chosen.fileId
    const known = recovery.failedFiles.length
    const wanted =
      recovery.requestedAudio ??
      (recovery.avoidAudio ? undefined : automaticLanguage(props, chosen))
    const inWanted = (next: number) =>
      wanted !== undefined &&
      speaks(chosen.sourceDetails?.find((d) => d.next === next)?.audio, wanted)
    async function playable(
      offer: Offered,
      played: Awaited<ReturnType<typeof engine.openBrowser>>,
      signal: AbortSignal,
    ) {
      const { url, seen } = played
      if (offer.fileId) observations.current.set(offer.fileId, seen)
      const source =
        offer.next === chosen.next
          ? chosen
          : await besideSource(offer, chosen, cap, {
              ...recovery,
              signal,
            }).catch((error: unknown) => {
              engine.close(url)
              throw error
            })
      return ownPlay(source, url)
    }
    try {
      const won = await openFirst(
        torrents,
        inWanted,
        (next) =>
          chosen.sourceDetails?.find((d) => d.next === next)?.resolution,
        neededHeight(recovery.exact?.height, cap),
        recovery,
        (offer, answer, stop) => {
          if (!offer.fileId || !recovery.retainTorrent || recovery.manual) {
            stop.abort()
            return
          }
          recovery.retainTorrent(
            new GoingLink(
              offer.fileId,
              async (signal) => {
                signal.addEventListener('abort', () => stop.abort(), {
                  once: true,
                })
                const played = await answer
                signal.throwIfAborted()
                return playable(offer, played, signal)
              },
              recovery.signal,
            ),
          )
        },
      )
      return await playable(won, won.played, recovery.signal)
    } catch (error) {
      recovery.signal.throwIfAborted()
      if (!(error instanceof TorrentUnavailable)) throw error
      if (file) observations.current.set(file, () => NO_PEERS)
      const remaining =
        (chosen.remaining ??
          chosen.sources.filter((n) => n > chosen.next).length) -
        (recovery.failedFiles.length - known)
      if (recovery.manual && file)
        // The torrents to hand off (TorrentOnly), each with why it does not
        // play here, this one too (#2639).
        return request<Source>(
          {
            ...options(cap),
            from,
            browser: true,
            independent: true,
            webTorrents: true,
          },
          { ...recovery, failedFiles: [...recovery.failedFiles, file] },
        )
      if (recovery.manual || remaining <= 0)
        // The server answers with the torrents to hand off (TorrentOnly).
        return request<Source>(
          { ...options(cap), from, browser: true, independent: true },
          recovery,
        )
      throw new AdvanceSource({
        fileId: chosen.fileId ?? String(chosen.next),
        next: chosen.next,
        remaining,
        reason: 'no_source',
      })
    }
  }
  /** What the server says of a torrent that won beside the one it chose:
   * its episode, its subtitles, and that she may still watch. */
  async function besideSource(
    { next, fileId }: Offered,
    { remaining }: Source,
    cap: number,
    recovery: RecoveryOptions,
  ) {
    const { torrent, ...source } = await request<
      Source & { torrent?: BrowserTorrent }
    >(
      {
        ...options(cap),
        from: next - 1,
        browser: true,
        independent: true,
        webTorrents: true,
      },
      { ...recovery, manual: true, expectedFile: fileId },
    )
    if (!torrent || source.fileId !== fileId) throw new NoSource()
    return { ...source, remaining }
  }
  function refresh(cap: number, recovery: RecoveryOptions) {
    return request<Pick<Source, 'sources' | 'sourceDetails'>>(
      {
        ...options(cap),
        refresh: true,
        // Numbered as the play is.
        ...(motor.current ?? { browser: true, independent: true }),
      },
      recovery,
    )
  }
  /** The source of a kept link, as it played (#2889). */
  function reopen({ download, ...kept }: KeptSource): Source {
    return {
      ...kept,
      sources: [kept.next],
      converted: download
        ? conversion(
            props,
            download,
            kept,
            conversions.current(kept.debridRef),
            note,
          )
        : undefined,
    }
  }
  /** What the server says of the title while it plays from the kept link:
   * the play's own request. A file ranked ahead of `playing` that does not
   * open leaves the question to the next one (#3317). With `list`, only its
   * files, from every addon, and none is opened (#3239). `keptRef` names the
   * debrid key the kept link plays on (#3620). */
  async function confirm(
    cap: number,
    playing: string | undefined,
    recovery: RecoveryOptions,
    more: { list?: true; keptRef?: string },
  ) {
    const local = await engine.known()
    if (local) {
      torrentOnly.current = true
      motor.current = besideMotor(local)
    }
    const asked = {
      ...options(cap),
      from: 0,
      check: true,
      ...more,
      ...(motor.current ?? {
        browser: true,
        independent: true,
        webTorrents: browserTorrents() || undefined,
        remux: remux || undefined,
      }),
    }
    while (true) {
      try {
        const answer = await request<Source>(asked, recovery)
        // Beside the Motor, a resume moves to no other file (#3317).
        return motor.current ? { ...answer, selfSufficient: undefined } : answer
      } catch (error) {
        const step = error instanceof AdvanceSource ? error.step : undefined
        if (
          !step?.fileId ||
          step.fileId === playing ||
          recovery.failedFiles.includes(step.fileId)
        )
          throw error
        // The film plays: only the list is wanted, and no other download.
        if (lookOf(error))
          return request<Source>({ ...asked, list: true }, recovery)
        recovery.failedFiles.push(step.fileId)
        recovery.exclude(step.fileId, advanceReason(step))
      }
    }
  }
  function external(from: number, cap: number, recovery: RecoveryOptions) {
    return request<Source>({ ...options(cap), from, browser: true }, recovery)
  }
  /** Whether nobody shared the file when this page tried it. */
  const peerless = (id: string) => observations.current.get(id)?.().peers === 0
  return {
    /** This play asked beside the Motor (#2762). */
    hasMotor: () => motor.current !== undefined,
    motorSilent,
    /** Nothing beside the page reads a link for it: neither the Motor nor
     * the Extension (#3317). */
    alone: () =>
      !remux &&
      !torrentOnly.current &&
      !readsEveryLink(browserStorage(), props.household),
    newAttempt: () => {
      motorSilent.current = false
      conversions.current = conversionAttempt()
    },
    linked,
    resolve,
    refresh,
    external,
    reopen,
    confirm,
    peerless,
    activate: engine.activate,
    /** Bytes a second of the torrent that plays `source`: through this page's
     * peers, or the engine on this computer. A link shows what it brings in
     * the element's buffer. */
    receiving: async ({ local, fileId = '', file, url }: Source) =>
      local
        ? (observations.current.get(fileId)?.().throughput ??
          speed(file ?? url))
        : 0,
  }
}

/** How long a title's page is open before its sources are looked for. */
const EARLY_MS = 1000

/** Looks for the sources of what the page's main button would play, once the
 * page is open for a second (#3241): the server keeps what the addons say, and
 * a play joins a search still on its way. The answer only tells which files the
 * title has (#4891): the play ranks for its own language, quality and profile.
 * It opens no file,
 * and a refusal says nothing: the play tells why. None without `props`, for
 * who may not play, and none once something is `playing`. */
export function useEarlySources(
  props: FilmPlayerProps | undefined,
  playing: boolean,
) {
  const look = useEffectEvent((signal: AbortSignal) => {
    if (!props || playing) return
    const { preferredAudioLanguage: audio, maxResolution } = props.profile
    const request = {
      list: true,
      sources: true,
      browser: true,
      independent: true,
      webTorrents: browserTorrents() || undefined,
      capabilities: browserCapabilities(),
      context: browserContext(),
      audio,
      maxResolution: capOf(maxResolution),
    }
    post(props, 'resolver', request, undefined, signal)
      .then((answer) => answer.json() as Promise<Listing & { more?: boolean }>)
      .then(({ sourceDetails, more = false }) =>
        listFiles(titleOf(props), sourceDetails, more),
      )
      .catch(() => undefined)
  })
  const title = props && cacheScope(props)
  useEffect(() => {
    if (!title) return
    const left = new AbortController()
    const timer = window.setTimeout(() => look(left.signal), EARLY_MS)
    return () => {
      window.clearTimeout(timer)
      left.abort()
    }
  }, [title])
}

/** How long the player waits before asking the Motor again whether it has
 * read the whole audio: it reads at twice the speed of play. */
const FINGERPRINT_POLL = 20_000

/** The markers of an episode IntroDB has none for (#1947): the Motor on this
 * computer reads the audio of the file being played, the player uploads its
 * Impressão do áudio, and the server answers what the season's fingerprints
 * show. Until then, and without the Motor, the source's own. A shared
 * viewing (`/api/casa/`) does not upload. */
export function useAudioMarkers(
  props: FilmPlayerProps,
  source: Source | undefined,
): EpisodeMarkers | undefined {
  const audioFile = props.shared ? undefined : source?.audioFile
  const src = source && (source.file ?? source.url)
  const [found, setFound] = useState<{
    key: string
    markers?: EpisodeMarkers
  }>()
  const upload = useEffectEvent(async (file: string, points: string) => {
    const response = await post(props, 'impressao', { audioFile: file, points })
    return ((await response.json()) as { markers?: EpisodeMarkers }).markers
  })
  useEffect(() => {
    if (!audioFile || !src) return
    const stop = new AbortController()
    async function read(service: LocalService) {
      for (;;) {
        const reading = await audioFingerprint(service, src as string)
        if (stop.signal.aborted || !reading) return
        if (reading.done) {
          if (!reading.points) return
          const markers = await upload(audioFile as string, reading.points)
          if (!stop.signal.aborted && markers && Object.keys(markers).length)
            setFound({ key: audioFile as string, markers })
          return
        }
        await pause(FINGERPRINT_POLL, stop.signal)
        if (stop.signal.aborted) return
      }
    }
    void knownLocalService(browserStorage())
      .then((service) => {
        if (service && !stop.signal.aborted) return read(service)
      })
      .catch(() => undefined)
    return () => stop.abort()
  }, [audioFile, src])
  const detected = found?.key === audioFile ? found?.markers : undefined
  return detected
    ? { ...source?.markers, fingerprint: detected }
    : source?.markers
}

// A still-open page can start another episode before it reloads the profile.
// A fresh profile always takes precedence over an earlier local choice.
const pageVoices = new WeakMap<
  FilmPlayerProps['profile'],
  Map<string, string>
>()

/** The voice she picked by hand in an episode, for the others of the show
 * (#6162), until she changes the languages of her profile. */
function showVoice(props: FilmPlayerProps) {
  const { profile } = props
  const key =
    'finder:voice:' +
    JSON.stringify([
      ...playScope({ ...props, episode: undefined }),
      audioList(profile),
      profile.onlyAudioLanguages,
    ])
  return {
    kept() {
      try {
        const kept = browserStorage()?.getItem(key)
        return kept && !speaks([kept], profile.preferredAudioLanguage)
          ? kept
          : undefined
      } catch {
        // Without browser storage, the voice of her profile.
        return undefined
      }
    },
    keep(voice?: string) {
      try {
        if (voice) browserStorage()?.setItem(key, voice)
        else browserStorage()?.removeItem(key)
        // The episode's previous voice takes precedence over the show's.
        // A confirmed pick can change it without saving a new file or link.
        const episodeKey = playbackKey(props)
        const storage = browserStorage()
        const prior = storage?.getItem(episodeKey)
        if (prior && voice) {
          const record = JSON.parse(prior) as Record<string, unknown>
          if (record.voice && record.voice !== voice)
            storage?.setItem(episodeKey, JSON.stringify({ ...record, voice }))
        }
      } catch {
        /* Playback also works without browser storage. */
      }
    },
  }
}

/** A manual voice is an exception for this chooser and show, across episodes. */
function animePlayback({
  profile,
  details,
  episode,
  person,
  film,
}: FilmPlayerProps) {
  const mode = details?.anime ? profile.animeAudio : undefined
  if (mode !== 'dubbed' && mode !== 'subtitled') return {}
  const shared = episode && profile.animeVoices?.[film]
  const key = episode && JSON.stringify([person, film])
  const audio =
    shared ?? (mode === 'dubbed' ? profile.subtitleLanguage : 'original')
  return { audio: (key && pageVoices.get(profile)?.get(key)) || audio, key }
}

export function usePlayer(
  input: FilmPlayerProps,
  progress: (video: HTMLVideoElement) => void,
  /** Reads the speech in the browser when no Motor does (#2641). */
  readSpeech?: SpeechReader,
) {
  const [anime] = useState(() => animePlayback(input))
  const base = useMemo(() => {
    if (anime.audio) return withAudio(input.profile, anime.audio)
    return input.profile.animeAudio
      ? { ...input.profile, animeAudio: undefined }
      : input.profile
  }, [input.profile, anime.audio])
  const [show] = useState(() => {
    if (anime.audio || !input.episode) return
    const own = { ...input, profile: base }
    const voice = showVoice(own)
    // The voice she picked in this very episode is in its last play.
    return {
      ...voice,
      audio: previousPlay(own).hers ? undefined : voice.kept(),
    }
  })
  const showProfile = useMemo(
    () => withAudio(base, show?.audio),
    [base, show?.audio],
  )
  const given = { ...input, profile: showProfile, historyProfile: base }
  function keepVoice(language?: string) {
    if (!anime.key || !language || language === 'und') return
    void post(given, 'audio-anime', { person: given.person, language }).catch(
      (error: unknown) => {
        note({ step: 'track', reason: kindOf(error) })
        tell('wrong_audio', { audio: language })
      },
    )
    const choices = pageVoices.get(input.profile) ?? new Map<string, string>()
    choices.set(anime.key, language)
    pageVoices.set(input.profile, choices)
  }
  const [picked, pick] = useState<Picked>({})
  const heardProfile = useMemo(
    () => withAudio(given.profile, picked.audio),
    [given.profile, picked.audio],
  )
  const readProfile = useMemo(
    () => withSubtitles(heardProfile, picked.subtitles),
    [heardProfile, picked.subtitles],
  )
  const props = { ...given, profile: heardProfile }
  /** What the subtitles are asked with: picking one never touches the play. */
  const reading = { ...given, profile: readProfile }
  /** The same, for the tracks, until the film shows. */
  const pickedTracks = useRef<Pick<Selection, 'audio' | 'subtitles'>>({})
  const selection = useRef<Selection>({})
  /** The voice she picked while the title opened, until it plays. */
  const openingVoice = useRef<string>(undefined)
  const current = useRef<HTMLVideoElement | null>(null)
  /** She picked the voice that plays: the next episodes start in it (#6162). A
   * commentary leaves the voice she had, and a track with no language ends it. */
  const picksVoice = useCallback(
    (save?: () => void) => {
      const { aside, hers } = selection.current
      if (aside) return
      openingVoice.current = undefined
      const choice = selection.current
      whenVoicePlays(current.current, choice.on?.id, () => {
        choice.confirmed = hers
        show?.keep(hers)
        save?.()
      })
    },
    [show],
  )
  const showSubtitles = useRef<(failed?: TextTrack) => void>(undefined)
  /** Whether the next time may start from what plays now: not with what she
   * picked for this viewing alone. */
  const keeps = useRef(true)
  /** Where she closed the player, in ms. */
  const [left, setLeft] = useState<{
    position: number
    /** The film went on on a TV, whose remote is here instead (#3768). */
    onTv?: boolean
  }>()
  const [life] = useState(() => new PlaybackLifecycle())
  const checkpoint = useCheckpoint(props, life)
  const { position, save, rememberPosition, setOpened, isOpen, finished } =
    checkpoint
  const [ended, setEnded] = useState(false)
  const dials = useRef<Dials>(undefined)
  // Inheriting a voice changes track order, never the episode storage key.
  const [initialTracks] = useState(() => previousPlay(given))
  const successful = useRef<HTMLVideoElement | null>(null)
  const [key] = useState(() => playbackKey(given))
  /** It played when Ver na TV stopped it. */
  const held = useRef(false)
  /** Ver na TV waits for the TV's answer: over once the film stays here. */
  const handing = useRef<ReturnType<typeof openWait>>(undefined)
  const { profile } = props
  // Keep the source that owns the mounted tracks stable while sync and
  // resume see the full list, in the same order as the track ids.
  const [expanded, setExpanded] = useState<{
    source: Source
    listed: Source
  }>()
  function playbackResume(source: Source, nativeOnly = false): PlaybackResume {
    const video = current.current
    const live = video && isOpen(video) ? video : undefined
    const time = live?.currentTime ?? position.current
    // ASS cues are drawn outside the native TextTrackList.
    const styled = video?.dataset.styledLanguage
    if (!nativeOnly && styled)
      return {
        position: Math.round(time * 1000),
        paused: live?.paused ?? false,
        subtitles: styled,
      }
    const lastShown = live
      ? showing(subtitleTracks(live.textTracks))
      : selection.current.lastShown
    const subtitles = live ? null : selection.current.subtitles
    const listed = expanded?.source === source ? expanded.listed : source
    const track = lastShown && subtitleFor(listed, lastShown.id)
    return {
      position: Math.round(time * 1000),
      paused: live?.paused ?? false,
      subtitles: lastShown?.language ?? subtitles,
      subtitleUrl:
        track && track.language === lastShown?.language ? track.url : undefined,
    }
  }
  const moves = useSubtitleMoves()
  const controls = useSource(
    props,
    playbackResume,
    checkpoint,
    (language, switching) => {
      const video = current.current
      if (video && isOpen(video)) {
        rememberPosition(video)
        life.intend(!video.paused)
        rememberTracks(video, selection.current, picksVoice)
        if (language) selection.current.audio = language
        if (switching) video.pause()
      }
    },
    key,
    () => {
      // Whether the file arrived, which comes before the player hears it open
      // (`isOpen`): its place is not to be trusted yet.
      const video = current.current
      return video && !video.error && video.readyState ? video : undefined
    },
    () => current.current?.error?.code,
    () => {
      pickedTracks.current = {}
      if (Object.keys(picked).length) successful.current = null
      pick({})
    },
    () => {
      keeps.current = false
      browserStorage()?.removeItem(key)
      forgetLink(browserStorage(), key)
    },
    {
      delay: (source) => moves.delay(source),
      speaks: () =>
        heard.current.get(fileId)?.language ??
        (spokenLanguage(
          (current.current as { audioTracks?: Tracks } | null)?.audioTracks,
          audioHint(shown),
        ) ||
          undefined),
      keep: keepFilm,
      stays: () => handing.current?.over,
      rests: () => !life.playing,
    },
  )
  /** The same for a voice looked for in another file, or picked while the title
   * opened, once it plays; and for the one of this episode's last play. */
  function carryVoice() {
    // A new opening pick supersedes the same file's recalled dialogue only once heard.
    const hers = openingVoice.current ?? selection.current.hers
    const video = current.current
    if (!show || !video || !hers) return
    const read = heard.current.get(fileId)?.language
    if (!voiceCameIn(video, selection.current, hers, read)) return
    if (openingVoice.current) {
      selection.current.hers = hers
      openingVoice.current = undefined
    }
    show.keep(hers)
  }
  /** The next time starts from what plays now. */
  function keepFilm() {
    carryVoice()
    keeps.current = !Object.keys(picked).length
    if (!keeps.current) return
    // The language of a row marked "só em" is for this playback alone.
    const alone = marked.current
    if (current.current)
      keepPlay(
        key,
        fileId,
        selection.current,
        current.current,
        alone,
        heard.current.get(fileId)?.language,
      )
    if (shown && !alone && !shown.standsFor)
      keepLink(browserStorage(), key, shown)
  }
  const {
    searchWith,
    searchQuality,
    holdVoice,
    marked,
    close,
    found,
    stalledVideo,
    followSlow,
    measureNetwork,
    receiving,
    languageInApp,
    tell,
    hold,
    wantedAudio,
    reached,
    watchDelivery,
    converting,
    pictured,
    arrived,
    waitsForHer,
    refuseBeside,
    tracksRead,
    besideOver,
    another,
    converterFailed,
    proxyUnread,
    readerSaid,
    askedFirst,
    acceptAnyLanguage,
    playAs,
    shows,
    waitingForConversion,
    currentPlay,
    ownsPlayback,
    ...shared
  } = controls
  const { note } = controls
  const playback = useChecks(props, controls)
  const [line, setLine] = useState<{ left?: string; closed?: boolean }>({})
  // Closing the line says no to it in the next plays; Voz here still has it.
  const [extensionOffered] = useState(() => offersExtension(browserStorage()))
  useEffect(() => dropHeldPlaces(browserStorage()), [])
  const shown = controls.source
  const fileId = shown?.fileId
  const deliveryAttempt = shown?.deliveryAttempt
  // The original is the title's to say.
  const pickedVoice =
    shown?.pickedVoice === 'original' ? undefined : shown?.pickedVoice
  const voiceCame = useRef<string>(undefined)
  const attachedAttempt = useRef<string>(undefined)
  const refusedLength = useRef<HTMLVideoElement>(undefined)
  const selfSufficient = shown?.selfSufficient
  // Once the source plays (its metadata in), the server's subtitles for it;
  // a source that never opens asks nothing.
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)
  const stutters = useRef<ReturnType<typeof watchStutter>>(undefined)
  const title = titleOf(props)
  /** When she last jumped, in the time a jump has to recover. A jump in the
   * title before gives this one no time (#5757). */
  const lastJump = useRef({ title, at: -Infinity })
  /** The player's own seek, to where the film goes on, is no jump of hers. */
  const sent = useRef(false)
  const look = useEffectEvent((video: HTMLVideoElement) => {
    const { currentTime, paused } = video
    const duration = episodeSeconds(video, props.episode?.runtime)
    const length =
      duration && Number.isFinite(duration) ? duration * 1000 : undefined
    const { film, reads, stands } = lookAt(video, currentTime * 1000, length)
    const now = performance.now()
    const { at, title: where } = lastJump.current
    const spared = where === title && now - at < JUMP_MS
    const goes = isOpen(video) && !paused && !spared && !handing.current
    // Before a slow file gives way: it is the one that teaches what the
    // network brings (#5448).
    measureNetwork(now, film, video, goes && reads)
    // Without a buffered range there is no arrival rate to predict from.
    followSlow(now, film, {
      goes,
      reads: reads && video.buffered.length > 0,
      stands,
      paused,
    })
  })
  useEffect(() => {
    if (!video) return
    const timer = window.setInterval(() => look(video), 500)
    return () => window.clearInterval(timer)
  }, [video])
  const comes = useEffectEvent(arrived)
  const gesture = useEffectEvent(waitsForHer)
  /** The element whose play the browser refused until she taps it. */
  const refusedPlay = useRef<HTMLVideoElement>(undefined)
  const ready = useEffectEvent(pictured)
  useEffect(() => {
    if (!video) return
    const pictured = () => ready()
    const progress = () => comes(secondsHeld(video))
    const stopHearing = hearsGesture(video, (waits) =>
      gesture(refusedPlay.current === video ? 'refused' : waits),
    )
    const plays = () => {
      refusedPlay.current = undefined
      gesture(false)
    }
    video.addEventListener('play', plays)
    video.addEventListener('progress', progress)
    video.addEventListener('canplay', pictured)
    return () => {
      stopHearing()
      video.removeEventListener('play', plays)
      video.removeEventListener('progress', progress)
      video.removeEventListener('canplay', pictured)
    }
  }, [video])
  /** Where the player itself sends the element, until its seek begins. */
  const resuming = useRef<number>(undefined)
  const wrong = useEffectEvent<Parameters<typeof watchPlay>[3]>(
    (code, track) => {
      if (code === 'seek_elsewhere') return tell(code)
      note({ step: 'track', reason: code, language: track?.language })
      tell('wrong_subtitle', { subtitle: track?.language })
      if (track) showSubtitles.current?.(track)
    },
  )
  useEffect(
    () => (video ? watchPlay(video, resuming, note, wrong) : undefined),
    [video, note],
  )
  /** The audio the file is known to play: what the page read of it, or the
   * track she turned to by hand, which is right whatever it is. */
  const heard = useRef(
    new Map<string | undefined, { language?: string; hers?: boolean }>(),
  )
  const checking = useRef<{ source: Source; from?: number }>(undefined)
  /** Once each source has played a little, its tracks against the ones she
   * chose. What the file never promised is no failure: the player says it. */
  function checkTracks(video: HTMLVideoElement, playing: Source) {
    const { source, from } = checking.current ?? {}
    const now = video.currentTime
    if (source !== playing || (from !== undefined && now < from)) {
      checking.current = { source: playing, from: now }
      return
    }
    if (from === undefined || now - from < SILENCE_SECONDS) return
    checking.current = { source: playing }
    const listed = nativeTracks(video, playing)
    if (listed) tracksRead(playing.fileId, listed)
    const known = heard.current.get(playing.fileId)
    const { audioTracks } = video as { audioTracks?: Tracks }
    const spoken = known ? known.language : spokenLanguage(audioTracks)
    const audio =
      controls.selectedLanguage ?? selection.current.audio ?? wantedAudio()
    if (
      spoken &&
      // The track states no language, so nothing says it is the wrong one.
      spoken !== 'und' &&
      audio &&
      !known?.hers &&
      speaks(playing.audio, audio) &&
      !guessedAudio(playing) &&
      !speaks([spoken], audio)
    ) {
      note({ step: 'track', reason: 'audio', language: spoken })
      tell('wrong_audio', { audio })
    }
    const chosen = selection.current.subtitles
    const text =
      video.dataset.styledLanguage ??
      showing(subtitleTracks(video.textTracks))?.language
    if (chosen && playing.subtitles && !speaks([text ?? ''], chosen)) {
      note({ step: 'track', reason: 'subtitle', language: text ?? 'off' })
      tell('wrong_subtitle', { subtitle: chosen })
    }
  }
  const { fit, ...subtitleSync } = useSubtitleSync(
    reading,
    shown,
    expanded && expanded.source === shown ? expanded.listed : shown,
    video,
    {
      picked: () => Boolean(selection.current.manual),
      show(track) {
        if (!video) return
        // The player's own choice: the change that follows is not hers.
        Object.assign(selection.current, {
          instead: track,
          insteadFile: fileOf(video, track),
          lastShown: track,
        })
        showOnly(video, track)
      },
    },
    readSpeech,
    (outcome, duration) =>
      note({
        step: 'track',
        reason: 'subtitle_' + outcome.replaceAll(' ', '_'),
        duration,
      }),
  )
  const subtitleDelay = useSubtitleDelay(reading, shown, video, fit, moves)
  const lookUp = useEffectEvent(async (source: Source, signal: AbortSignal) => {
    // A search left halfway comes back empty, and says nothing of the file:
    // stored, it would never be asked again (#6039).
    const keep = (listed: FoundSubtitles) => {
      if (!signal.aborted) found(source, listed)
    }
    if (!source.subtitles)
      return keep(
        await externalSubtitles(
          reading,
          source,
          (reason) => {
            note({ step: 'track', reason: 'chapter_' + reason })
            tell('app_error')
          },
          signal,
        ),
      )
    if (source.moreSubtitles && video) {
      const batch = await listedSubtitles(
        reading,
        source.subtitleFile,
        {
          ...releaseOf(source),
          ...(!source.subtitleFile && { fileLines: source.fileLines }),
        },
        signal,
      )
      if (signal.aborted) return
      // Appending leaves manual selection attached to the same TextTrack.
      const seen = new Set(source.subtitles.map((s) => s.raw ?? s.url))
      const extra = batch.subtitles?.filter((s) => !seen.has(s.raw ?? s.url))
      if (extra?.length) {
        setExpanded({
          source,
          listed: { ...source, subtitles: [...source.subtitles, ...extra] },
        })
        const remove = addSubtitles(
          video,
          extra,
          undoneIn(browserStorage(), source.fileId),
          source.subtitles.length,
        )
        signal.addEventListener(
          'abort',
          () => {
            remove()
            setExpanded(undefined)
          },
          { once: true },
        )
      }
    }
    if (props.shared || !source.needsEmbedded) return
    const motor = await knownLocalService(browserStorage())
    if (!motor) return
    // The Motor reads the whole file for it: the film goes first (#6014).
    if (source.throughMotor && video) await untilSpared(video, signal)
    const embedded = await readLocally(motor, source.file ?? source.url, signal)
    if (embedded !== undefined)
      keep(
        await listedSubtitles(
          reading,
          source.subtitleFile,
          {
            embedded,
            ...releaseOf(source),
          },
          signal,
        ),
      )
  })
  useEffect(() => {
    selection.current.hint = audioHint(shown)
    selection.current.promised = promisedAudio(shown)
    selection.current.original = shown?.originalAudio
    selection.current.guessed = shown?.guessedOriginal
    const again = shown?.fileId === initialTracks.fileId
    selection.current.pickedVoice = shown?.pickedVoice
    const { manual, byHand, standsFor } = shown ?? {}
    const hers = standsFor !== undefined
    selection.current.standsFor = standsFor
    selection.current.picked = manual || hers || (initialTracks.picked && again)
    selection.current.byHand = byHand || hers || (initialTracks.byHand && again)
    if (!video || !shown) return
    const stop = new AbortController()
    const ready = () => void lookUp(shown, stop.signal).catch(() => undefined)
    const prepared = previewTracks.get(video)
    previewTracks.delete(video)
    const remove =
      prepared ??
      (shown.subtitles &&
        addSubtitles(
          video,
          shown.subtitles,
          undoneIn(browserStorage(), shown.fileId),
        ))
    if (remove || video.readyState) ready()
    else
      video.addEventListener('loadedmetadata', ready, {
        once: true,
        signal: stop.signal,
      })
    return () => {
      stop.abort()
      remove?.()
    }
  }, [shown, video, initialTracks])
  /** The styled tracks the page could not read, and the one of them she put on
   * again. */
  const styledReads = useRef<{ unread: Set<string>; again?: string }>({
    unread: new Set(),
  })
  // A subtitle that only the Motor gives sends the file to it (#6014).
  const inspected = shown?.throughMotor && shown.inspected
  const settled = !controls.pending
  const wantsMotor = useEffectEvent(() => controls.goesToMotor('subtitle'))
  const playing = useEffectEvent(() => shown)
  /** The file's own tracks, when its ends were only read later. */
  const readLate = useEffectEvent(
    async ({ file, ends }: Inspected, signal: AbortSignal) => {
      if (!shown || !ends) return
      const own = await ownOf(reading, shown, file, ends, (reason) =>
        note({ step: 'track', reason: 'chapter_' + reason }),
      )
      const now = signal.aborted ? undefined : playing()
      if (now) found(now, own)
    },
  )
  useEffect(() => {
    if (!inspected || !settled) return
    const left = new AbortController()
    const { signal } = left
    const check = async () => {
      const first = await inspected
      const source = playing()
      const read = first ?? (source && (await readUntil(source, video, signal)))
      if (!read) return
      const show = await subtitlesShow(read)
      if (signal.aborted) return
      if (!show) wantsMotor()
      else if (!first) await readLate(read, signal)
    }
    void check()
    return () => left.abort()
  }, [inspected, settled, video])
  const { stay } = checkpoint
  // Another page: the TV goes on when the picture did not come here.
  useEffect(() => stay, [stay])
  function comeAndPlay(intent?: Parameters<typeof playAs>[0]) {
    checkpoint.come()
    void playAs(intent)
  }
  function startsEpisode(
    episode: string,
    intent: Parameters<typeof playAs>[0],
  ) {
    if (countedIn !== episode) return comeAndPlay(intent)
    countedIn = undefined
    checkpoint.come()
    void controls.playByItself(intent)
  }
  /** Plays `video`. When the browser refuses, it waits paused for her tap,
   * with the focus. */
  function playNow(video: HTMLVideoElement) {
    life.intend(true)
    void life
      .resume(
        async () => {
          try {
            await video.play()
          } catch (error) {
            note({ step: 'play', reason: kindOf(error) })
            return (error as Error).name
          }
        },
        () => video.pause(),
      )
      .then((result) => {
        const reason = result && !result.paused && result.answer
        if (!reason || current.current !== video) return
        video.focus()
        if (reason === 'NotAllowedError') {
          refusedPlay.current = video
          waitsForHer('refused')
          whenReady(video, () => {
            if (isOpen(video) && life.playing) controls.awaitingTap()
          })
        }
      })
  }
  async function restart(at?: number) {
    const video = current.current
    if (video && isOpen(video)) {
      video.currentTime = 0
      playNow(video)
      return
    }
    checkpoint.restart()
    if (!controls.source) await playAs({ trigger: 'play', at })
  }
  const startEpisode = useEffectEvent((request?: number) => {
    const asked = takeStart(props.episode?.episodeId)
    if (request) {
      countedIn = undefined
      return void restart(asked?.at)
    }
    // Her own file may be what took it out of `idle`: it plays already.
    if (props.episode && !controls.source)
      startsEpisode(props.episode.episodeId, asked ?? 'unknown')
  })
  const { idle = false } = props
  useEffect(() => {
    if (!idle) startEpisode(props.restart)
  }, [idle, props.restart])
  /** The play whose opening has a limit of its own: any through the Motor,
   * which can hang (#6055), and an Episode she chose the file of. */
  const openingPlay =
    shown &&
    (shown.container === 'remux' ||
      (props.episode &&
        !shown.supplied &&
        (shown.manual || controls.pickedQuality)))
      ? currentPlay
      : undefined
  // The resolver can issue the same link again, even without a delivery ID.
  const expiredOpening = useRef(0)
  const attachedOpening = useRef(openingPlay)
  function ownsVideo(video: HTMLVideoElement) {
    return current.current === video && ownsPlayback()
  }
  function rejectLength(video: HTMLVideoElement, ended?: boolean) {
    if (!ownsVideo(video)) return false
    const playing = controls.source
    if (!playing || attachedAttempt.current !== deliveryAttempt) return false
    if (refusedLength.current === video) return true
    if (episodeLength(video, props.episode?.runtime, ended) !== 'short')
      return false
    refusedLength.current = video
    setOpened()
    video.pause()
    void controls.play(playing.next, true, 'wrong_length')
    return true
  }
  function pause(video: HTMLVideoElement) {
    if (!ownsVideo(video)) return
    if (!isOpen(video)) {
      // Before metadata only a pause event carries intent. The initially
      // paused state alone is normal before metadata arrives.
      if ((openingPlay || controls.awaiting) && video.paused) life.intend(false)
      return
    }
    if (video.paused) controls.holdRescue()
    life.intend(!video.paused)
    rememberPosition(video)
    save(video)
  }
  /** What plays that is not as she asked (#4057), and how to tell it. A file
   * she picked herself is as she asked. */
  function judgeAsked() {
    const playing = controls.source
    if (!playing?.fileId || playing.supplied || playing.manual) return () => {}
    const known = heard.current.get(playing.fileId)
    const audio =
      controls.selectedLanguage ?? selection.current.audio ?? wantedAudio()
    // A language the file promised and does not play is `wrong_audio`.
    const promised =
      audio && speaks(playing.audio, audio) && !guessedAudio(playing)
    const said = guessedAudio(playing) ? undefined : playing.audio?.[0]
    const { audioTracks } = (current.current ?? {}) as { audioTracks?: Tracks }
    const spoken = known?.language ?? (spokenLanguage(audioTracks) || said)
    const tells = missedOf(
      {
        height: controls.pickedQuality ?? controls.ceiling,
        audio,
      },
      {
        height: heightOf(playing),
        audio: promised || known?.hers || spoken === 'und' ? undefined : spoken,
      },
      playing.sourceDetails ?? [],
    ).map(({ code, missed }) => {
      const tellHeld = hold(code)
      return () => tellHeld({ missed })
    })
    return () => tells.forEach((tellMissed) => tellMissed())
  }
  const judge = useEffectEvent(judgeAsked)
  const asking = useRef<ReturnType<typeof missedWatch>>(undefined)
  useEffect(() => {
    const title = missedWatch(() => judge())
    asking.current = title
    window.addEventListener('pagehide', title.end)
    return () => {
      window.removeEventListener('pagehide', title.end)
      title.end()
    }
  }, [])
  function observedVoice(video: HTMLVideoElement, wanted: string) {
    const tracks = audioOf(video)
    const on = tracks.find((track) => track.enabled)
    const spoken = tracks.length
      ? on?.language
      : heard.current.get(fileId)?.language
    if (!spoken || !speaks([spoken], wanted)) return
    if (on && isAside(on)) return
    if (on?.id && unheardOn(video).has(on.id)) return
    return { id: on?.id }
  }
  const savedVoice = useRef<HTMLVideoElement>(undefined)
  // Only the winning file carries pickedVoice. A preview, a cancelled search
  // and the film still playing behind it cannot choose for the next episode.
  function savePlayingVoice(video: HTMLVideoElement) {
    if (!pickedVoice || !ownsVideo(video)) return
    if (
      attachedAttempt.current !== deliveryAttempt ||
      savedVoice.current === video
    )
      return
    const observed = observedVoice(video, pickedVoice)
    if (!observed) return
    savedVoice.current = video
    whenVoicePlays(video, observed.id, () => {
      if (!ownsVideo(video)) return
      keepVoice(pickedVoice)
      carryVoice()
    })
  }
  function recovered(picture = true) {
    if (current.current && rejectLength(current.current)) return
    if (!ownsPlayback() || shared.recovered(picture) === false) return
    if (picture && current.current) savePlayingVoice(current.current)
    if (picture) checkpoint.shown()
    playback.started()
    successful.current = current.current
    pickedTracks.current = {}
    keepFilm()
  }
  const motion = useRef<HTMLVideoElement>(null)
  const began = useRef<HTMLVideoElement>(null)
  // A download ID offers a converter even when the browser reads the file
  // directly. Only an active conversion owns its own startup recovery.
  const activeOpening =
    !controls.pending && !askedFirst && !waitingForConversion && openingPlay
  // playNow waits for loadedmetadata. Until then an unopened file looks
  // paused to both the stall and the first-motion observers.
  const openingExpired = useEffectEvent(
    (element: HTMLVideoElement, stage: 'metadata' | 'fragment' | 'picture') => {
      if (
        ownsVideo(element) &&
        attachedOpening.current === activeOpening &&
        attachedAttempt.current === deliveryAttempt &&
        life.playing &&
        (stage === 'metadata'
          ? !element.readyState
          : element.readyState && !element.paused) &&
        !element.error &&
        !controls.failure &&
        activeOpening
      ) {
        if (stage === 'fragment') rememberPosition(element)
        // stopLoad cannot retract events already queued by the decoder.
        // Revoke ownership before waiting for a challenger or the resolver.
        expiredOpening.current = activeOpening
        current.current = null
        setVideo(null)
        life.replace()
        stalledVideo(element, stage)
      }
    },
  )
  const opensLate = useEffectEvent((element: HTMLVideoElement) => {
    if (!ownsVideo(element) || element.error || !life.playing) return false
    controls.opensSlowly(element)
    return true
  })
  /** Since when this play opens: a search for another file does not renew it. */
  const opensSince = useRef<{
    play: number
    video: HTMLVideoElement
    at: number
  }>(undefined)
  useEffect(() => {
    if (!video || !activeOpening || video.readyState) return
    const known = opensSince.current
    const since =
      known?.play === activeOpening && known.video === video
        ? known
        : { play: activeOpening, video, at: performance.now() }
    opensSince.current = since
    let told = false
    let timer: number | undefined
    const after = (ms: number) => {
      timer = window.setTimeout(check, Math.max(0, ms))
    }
    const check = () => {
      const now = performance.now()
      const opens = now - since.at
      const listed = firstFragmentAt(video) !== undefined
      // A late playlist can leave the Motor too little time to generate
      // even one fragment.
      const left = EPISODE_METADATA_MS + (listed ? QUIET_MS : 0) - opens
      if (left > 0) return after(left)
      if (listed && opens < FIRST_SEGMENT_MS) {
        // One she paused is looked at again.
        told = told || opensLate(video)
        return after(told ? FIRST_SEGMENT_MS - opens : 1000)
      }
      // A paused film does not end: it is looked at again.
      after(1000)
      openingExpired(video, 'metadata')
    }
    after(EPISODE_METADATA_MS - (performance.now() - since.at))
    const cancel = () => window.clearTimeout(timer)
    video.addEventListener('loadedmetadata', cancel)
    window.addEventListener('pagehide', cancel)
    return () => {
      cancel()
      window.removeEventListener('pagehide', cancel)
      video.removeEventListener('loadedmetadata', cancel)
    }
  }, [video, activeOpening])
  const remuxEpisode = Boolean(props.episode && shown?.container === 'remux')
  const recover = useEffectEvent((video: HTMLVideoElement) => {
    // A slow link, and not a stuck one: the Motor still owes the segment.
    if (awaitsSegment(video)) return controls.segments.slow(video)
    // While another file opens, nothing is told as `media_stalled`: the stop counts.
    if (!controls.pending) stutters.current?.stalled()
    if (remuxEpisode) return openingExpired(video, 'fragment')
    controls.cancelRescue()
    stalledVideo(video)
  })
  const noPicture = useEffectEvent((element: HTMLVideoElement, at: number) => {
    if (element.currentTime !== at) {
      movesByItself(element)
      element.currentTime = at
    }
    rememberPosition(element)
    stutters.current?.stalled()
    if (remuxEpisode) openingExpired(element, 'picture')
    else stalledVideo(element, 'picture')
  })
  const speed = useEffectEvent(receiving)
  const probe = useEffectEvent(controls.rescueVideo)
  const cancel = useEffectEvent(controls.dropRescue)
  useEffect(() => {
    if (!video) return
    const watch = () =>
      watchStalls(
        video,
        () => speed(),
        () => recover(video),
        () => probe(fileId),
        () => cancel(),
      )
    if (!remuxEpisode) return watch()
    // A cached page can retain the element after the Motor session closes.
    const active: { stop?: () => void } = { stop: watch() }
    const hide = () => {
      active.stop?.()
      active.stop = undefined
    }
    const show = () => {
      if (!active.stop) active.stop = watch()
    }
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    return () => {
      hide()
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
    }
  }, [video, fileId, remuxEpisode])
  // A failed switch keeps the same element without an emptied event.
  // Suspend the deadline while recovery cannot act on it.
  const expectsPicture = useEffectEvent(
    (element: HTMLVideoElement) =>
      ownsVideo(element) &&
      attachedAttempt.current === deliveryAttempt &&
      Boolean(shown) &&
      !awaitsSegment(element) &&
      !controls.pending &&
      !controls.failure &&
      (Boolean(element.videoWidth) || began.current === element),
  )
  const frozen = useEffectEvent(
    (element: HTMLVideoElement, still: () => boolean) => {
      if (
        motion.current === element &&
        ownsVideo(element) &&
        attachedAttempt.current === deliveryAttempt
      )
        controls.goesToMotor('stalled', false, still)
    },
  )
  const beside = Boolean(shown?.throughMotor)
  const holds = useEffectEvent(hold)
  /** The title a file already played of: the next one changes its source. */
  const begun = useRef<string>(undefined)
  useEffect(() => {
    if (!video || !fileId) return
    const watch = watchStutter(
      video,
      (code) => {
        const tells = holds(code)
        return (stutter) => tells({ stutter })
      },
      begun.current === title,
      isMovedByItself,
      beside ? (still) => frozen(video, still) : undefined,
    )
    stutters.current = watch
    return () => {
      if (watch.began()) begun.current = title
      watch.end()
    }
  }, [video, fileId, title, beside])
  const advances = useEffectEvent((element: HTMLVideoElement) => {
    if (element !== current.current) return
    motion.current = element
    if (began.current === element) recovered()
  })
  useEffect(() => {
    if (!video) return
    const reset = () => {
      if (motion.current === video) motion.current = null
      if (began.current === video) began.current = null
    }
    video.addEventListener('emptied', reset)
    const stop = watchFirstMotion(
      video,
      () => advances(video),
      (at) => noPicture(video, at),
      () => expectsPicture(video),
    )
    return () => {
      stop()
      video.removeEventListener('emptied', reset)
      reset()
    }
  }, [video])
  const silenced = useRef<Source>(undefined)
  const jumped = useRef(0)
  function track(video: HTMLVideoElement) {
    if (!ownsVideo(video) || video.seeking || rejectLength(video)) return
    // The active element can report track problems before its resume
    // position is confirmed. Only confirmed playback counts as progress.
    if (isOpen(video)) {
      rememberPosition(video)
      if (watched(video, props.episode?.runtime)) save(video)
      if (!props.episode) progress(video)
    }
    const playing = controls.source
    if (!playing) return
    if (
      video.readyState &&
      silenced.current !== playing &&
      silent(video, jumped.current)
    ) {
      silenced.current = playing
      if (playing.container === 'direct')
        return void controls.play(playing.next, true, 'silent')
      tell('media_silent')
    }
    checkTracks(video, playing)
    if (playing.fileId) asking.current?.look(playing.fileId, video.currentTime)
  }
  // A failed Motor range leaves currentTime at the requested destination.
  // Copy it before changing src clears the pending seek.
  // This is a resume target only. No progress is saved until playback lands.
  const keepMotorSeek = useEffectEvent((element: HTMLVideoElement) => {
    if (
      element.error &&
      element.seeking &&
      shown?.nativePlayback === element.src &&
      ownsVideo(element) &&
      attachedAttempt.current === deliveryAttempt &&
      Number.isFinite(element.currentTime)
    )
      checkpoint.retrySeek(element.currentTime)
  })
  useEffect(() => {
    if (!video) return
    const changing = () => keepMotorSeek(video)
    video.addEventListener(STREAM_CHANGES, changing)
    return () => video.removeEventListener(STREAM_CHANGES, changing)
  }, [video])
  /** The voice she turned to does not play here, and the one before it goes on
   * (#6109): only that one was hers. */
  function turnedBack(from: string) {
    heard.current.delete(fileId)
    note({
      step: 'track',
      reason: 'audio_failed',
      language: from,
      origin: 'no_decoder',
    })
    controls.holdVoice(selection.current.hers)
  }
  const turnsBack = useRef(turnedBack)
  useEffect(() => {
    turnsBack.current = turnedBack
  })
  const attach = useCallback(
    (video: HTMLVideoElement | null) => {
      if (openingPlay && openingPlay <= expiredOpening.current) return
      if (current.current !== video) life.replace()
      current.current = video
      attachedAttempt.current = deliveryAttempt
      attachedOpening.current = openingPlay
      refusedLength.current = undefined
      setVideo(video)
      if (!video) return
      shows(video)
      const stopDelivery = watchDelivery(video)
      // The preferred file can be refused or fail to decode before playback.
      const {
        manual,
        manualFile,
        subtitles: chosen,
        hers,
        exact,
      } = selection.current
      if (!successful.current)
        selection.current =
          fileId && fileId === initialTracks.fileId
            ? { ...initialTracks, recalled: initialTracks.audio }
            : // A resume that moved keeps her subtitle, and her voice, which is
              // already the one it is asked for (#3317).
              selfSufficient
              ? {
                  subtitles: initialTracks.subtitles,
                  audio: initialTracks.audio,
                  hers: initialTracks.hers,
                  recalled: initialTracks.audio,
                }
              : {}
      if (!successful.current) selection.current.confirmed = initialTracks.hers
      if (!successful.current && hers && hers !== initialTracks.hers)
        Object.assign(selection.current, {
          hers,
          exact,
          audio: hers,
          recalled: undefined,
        })
      // Only now is it hers: one that did not come leaves her last pick as it
      // was. Once for each file that comes, for she may pick again in it.
      const coming = fileId + '/' + deliveryAttempt
      if (pickedVoice && voiceCame.current !== coming) {
        openingVoice.current = undefined
        Object.assign(selection.current, {
          hers: pickedVoice,
          aside: undefined,
          exact: undefined,
          audio: pickedVoice,
          recalled: undefined,
        })
      }
      voiceCame.current = coming
      selection.current.file = fileId
      Object.assign(selection.current, pickedTracks.current)
      // A pause or a replacement can precede the first moving frames. A
      // native choice already supersedes both saved and opening preferences.
      if (manual !== undefined)
        Object.assign(selection.current, {
          manual,
          manualFile,
          subtitles: chosen,
        })
      const { detach, subtitles } = playbackTracks(
        video,
        profile,
        selection.current,
        picksVoice,
        ({ language }) => turnsBack.current(language),
      )
      showSubtitles.current = subtitles
      const forget = keepDials(video, dials)
      // Until this element plays, its tracks must not replace the last working pair.
      const persist = () => {
        if (successful.current === video && keeps.current)
          keepPlay(
            key,
            fileId,
            selection.current,
            video,
            marked.current,
            heard.current.get(fileId)?.language,
          )
      }
      const exit = () => {
        save(video, true)
        persist()
      }
      const retry = () => save(video)
      const metadata = () => reached('firstBytes')
      const ready = () => reached('playerReady')
      const changes = () => {
        if (!video.paused) life.intend(true)
        life.replace()
        setOpened()
      }
      video.addEventListener(STREAM_CHANGES, changes)
      video.addEventListener('loadedmetadata', metadata)
      video.addEventListener('canplay', ready)
      // One prepared beside another got there before it took its place.
      if (video.readyState >= HTMLMediaElement.HAVE_METADATA) metadata()
      if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) ready()
      window.addEventListener('beforeunload', exit)
      window.addEventListener('pagehide', exit)
      window.addEventListener('online', retry)
      return () => {
        stopDelivery()
        video.removeEventListener(STREAM_CHANGES, changes)
        video.removeEventListener('loadedmetadata', metadata)
        video.removeEventListener('canplay', ready)
        window.removeEventListener('beforeunload', exit)
        window.removeEventListener('pagehide', exit)
        window.removeEventListener('online', retry)
        retry()
        persist()
        detach()
        forget()
        if (current.current !== video) return
        heard.current.delete(fileId)
        setOpened()
        life.replace()
        current.current = null
        showSubtitles.current = undefined
        setVideo(null)
      }
    },
    [
      profile,
      save,
      key,
      fileId,
      deliveryAttempt,
      openingPlay,
      selfSufficient,
      pickedVoice,
      picksVoice,
      marked,
      initialTracks,
      life,
      reached,
      setOpened,
      setVideo,
      shows,
      watchDelivery,
    ],
  )
  const original = shown?.originalAudio?.join()
  const guessed = shown?.guessedOriginal?.join()
  const unknown =
    guessed !== undefined && originalUnknown(profile, shown?.originalAudio)
  const tellUnknown = useEffectEvent((why: string) => {
    note({ step: 'track', reason: 'original_unknown', origin: why })
    tell('original_unknown')
  })
  useEffect(() => {
    if (fileId && unknown) tellUnknown(guessed ? 'country' : 'nothing')
  }, [fileId, unknown, guessed])
  /** The file has her language and only another of its tracks plays here:
   * Real-Debrid's converter is down (#2904). */
  const [unheard, setUnheard] = useState<{
    file?: string
    language: string
    /** The file's track in it, once the converter is back (#2936). */
    track?: number
  }>()
  const inFile =
    shown && unheard?.file === fileId ? unheard?.language : undefined
  /** What `file`, on the screen or prepared beside it, says it speaks. */
  const promised = (file?: string) =>
    file === fileId
      ? promisedAudio(shown)
      : spokenAudio(
          filesOf(titleOf(props)).find((each) => each.fileId === file) ?? {},
        )
  const told = {
    converting,
    promised,
    refuseBeside,
    tracksRead,
    besideOver,
    another,
    converterFailed,
    proxyUnread,
    readerSaid,
  }
  const waits = useRef(told)
  useEffect(() => {
    waits.current = told
  })
  const fileRead = useCallback(
    (file: string | undefined, read: FileTracks) =>
      waits.current.tracksRead(file, read),
    [],
  )
  /** Where a file the page reads itself starts, and in which languages
   * (#2764): the one on the screen, or `file`, prepared beside it. */
  const fileStart = useCallback(
    (file = fileId) => {
      const owner = file === fileId ? current.current : undefined
      const wanted = wantedTrack(selection.current, profile)
      const languages = audioOrder(
        wanted === undefined
          ? (onlyAudio(profile) ?? [profile.preferredAudioLanguage])
          : [wanted],
        original?.split(','),
      )
      /** With none of `languages` in the file: hers that come after. */
      const otherwise = original
        ? audioOrder(audioList(profile), original.split(','))
        : []
      return {
        time: position.current,
        languages,
        otherwise,
        guessed: original ? [] : guessed?.split(',').filter(Boolean),
        promised: waits.current.promised(file),
        unheard: (language: string, track?: number) => {
          if (!waits.current.refuseBeside(file))
            setUnheard({ file, language, track })
        },
        read: (read: FileTracks) => fileRead(file, read),
        plays: (language?: string) => {
          if (owner && owner !== current.current) return
          heard.current.set(file, { language })
        },
        converting: (on: boolean) => {
          if (file && file === fileId) waits.current.converting(file, on)
        },
        besideOver: () => waits.current.besideOver(file),
        another: (own?: string) => waits.current.another(file, own, languages),
        unconverted: (gives: ConversionProbe) =>
          waits.current.converterFailed(gives),
        note: (step: Omit<FailureStep, 'ago'>) => {
          if (
            file &&
            step.step === 'link' &&
            step.reason === 'unread' &&
            step.format === 'proxy'
          )
            waits.current.proxyUnread(file)
          if (file) waits.current.readerSaid(file, step)
          note(step)
        },
      }
    },
    [position, profile, original, guessed, fileId, note, fileRead],
  )
  /** Which of a playlist's voices `file` starts in, before its first segment
   * is asked for: none leaves the playlist's own. `leaves`: none is hers, and
   * another file comes instead (#6130). `fails`: hers does not play on this
   * computer, and the file ends as one that broke (#6109). */
  function playlistVoice<T extends Voice>(
    file: string | undefined,
    tracks: readonly T[],
  ): { voice?: T; leaves?: boolean; fails?: boolean } {
    const { selectedLanguage: asked } = controls
    const chosen = {
      ...selection.current,
      file,
      // What she asked for in Voz opens beside the film, which goes on.
      ...(file !== fileId && asked && { audio: asked, recalled: undefined }),
      promised: promised(file),
      original: shown?.originalAudio,
      guessed: shown?.guessedOriginal,
    }
    const plays = ({ unheard }: Voice) => !unheard
    const heard = dialogueOf(tracks).filter(plays)
    const voice = startingVoice(tracks, chosen, profile, plays)
    if (heard.length < tracks.length) {
      const first =
        startingVoice(tracks, chosen, profile) ??
        (heard.length ? undefined : dialogueOf(tracks)[0])
      const same =
        first && voice && namesLanguage(first.language)
          ? speaks([voice.language], first.language)
          : false
      if (first?.unheard && !same && controls.leavesUnheard(file, first, voice))
        return { leaves: true, fails: true }
    }
    if (heard.length && fileRead(file, { tracks: heard }))
      return { leaves: true }
    // The playlist's own may be one that does not play.
    return { voice: voice ?? (tracks.every(plays) ? undefined : heard[0]) }
  }
  /** The track of the file she turned to by hand, or why it did not play
   * and another one goes on. */
  function audioChosen(
    language?: string,
    failed?: string,
    reader?: string,
    /** A commentary, when the browser does not list the track. */
    aside?: boolean,
  ) {
    const video = current.current
    if (reader === 'hint') {
      const observed = video && language && observedVoice(video, language)
      if (!observed) return
    }
    note({
      step: 'track',
      reason: failed ? 'audio_failed' : 'audio',
      language,
      origin: failed,
      ...(reader === 'proxy' && { format: reader }),
    })
    if (failed) tell('wrong_audio', { audio: language })
    else {
      if (video) rememberVoice(video, selection.current, language, aside)
      heard.current.set(fileId, { language, hers: true })
      picksVoice(() => keepVoice(language))
      controls.holdVoice(language)
    }
  }
  /** Only the converter keeps her language from playing here (#3004). */
  const converterOut = Boolean(
    inFile && !languageInApp && !shown?.preferredAudio,
  )
  const wantedElsewhere = languageInApp ?? shown?.preferredAudio ?? inFile
  /** Continuar no app with her place, and in the language wanted while another
   * stands in for it (#2578), never the one playing here. */
  async function continueHere(plain: string, wanted = wantedElsewhere) {
    if (!shown) return plain
    const audio = wanted && { audio: wanted }
    return continueInApp(props, { ...playbackResume(shown), ...audio }, plain)
  }
  /** This viewing alone, in `audio` from its search on. */
  function playIn(audio: string) {
    pickedTracks.current = {
      ...pickedTracks.current,
      // The original is the title's to say.
      audio: audio === 'original' ? undefined : audio,
    }
    pick((now) => ({ ...now, audio }))
    holdVoice(pickedTracks.current.audio)
    searchWith(audio)
  }
  /** Another voice while the title opens (#3466): searched for at once. */
  function pickAudio(audio: string) {
    keepVoice(audio)
    openingVoice.current = audio
    playIn(audio)
  }
  /** Another subtitle while the title opens, or null for none: it waits for
   * the file's tracks, and nothing starts again. */
  function pickSubtitles(subtitles: string | null) {
    pickedTracks.current = { ...pickedTracks.current, subtitles }
    pick((now) => ({ ...now, subtitles }))
    Object.assign(selection.current, {
      subtitles,
      manual: undefined,
      manualFile: undefined,
    })
    showSubtitles.current?.()
    // The server is asked again, with this one ahead.
    if (shown && subtitles) found(shown, { subtitles: undefined })
  }
  // Her own file or link stays in the browser.
  const link =
    shown && !shown.supplied ? finderLinks(playbackTarget(props))[0] : undefined
  function rejectPicture(video: HTMLVideoElement) {
    if (rejectLength(video)) return true
    const playing = controls.source
    const target = controls.pickedQuality
    const fixed =
      target && playing?.restoredHeight
        ? Math.min(target, playing.restoredHeight)
        : target
    if (
      props.episode &&
      playing &&
      !playing.manual &&
      fixed &&
      !controls.pick?.told.changing &&
      (!(video.videoWidth > 0 && video.videoHeight > 0) ||
        pictureHeight(video.videoWidth, video.videoHeight, fixed) !== fixed)
    ) {
      pause(video)
      void controls.play(playing.next, true)
      return true
    }
    return false
  }
  return {
    ...shared,
    // The opt-in companion has no media element. HTML takes the same
    // checkpoint and writer when it attaches after the companion exits.
    motorProgress: (seconds: number) => {
      if (!current.current) return checkpoint.motorProgress(seconds)
    },
    restart: () => restart(),
    recovered,
    playingVideo: (element: HTMLVideoElement) => {
      if (element !== current.current || rejectLength(element)) return
      if (!element.videoWidth && checkpoint.onItsWay()) return recovered(false)
      began.current = element
      if (motion.current === element) recovered()
    },
    /** What this viewing plays with: the profile's, or what she picked while
     * the title opened. */
    viewing: {
      profile: readProfile,
      audio: heardProfile.preferredAudioLanguage,
      subtitles:
        picked.subtitles === null ? null : readProfile.subtitleLanguage,
      /** She picked the subtitle: it shows whatever the audio is. */
      picked: picked.subtitles !== undefined,
      pickAudio,
      pickSubtitles,
      pickQuality: searchQuality,
    },
    /** Her answer to a failure's `languages` (#3940): for this viewing alone,
     * after which the same limit holds. With no code, any language. */
    acceptLanguage: (code?: string) =>
      code === undefined ? acceptAnyLanguage() : playIn(code),
    /** Closes the player where the film is, and saves the place. */
    leave: () => {
      setLeft({ position: checkpoint.leave(current.current) })
      setOpened()
      close()
    },
    left,
    /** Ver aqui (#3767), from the remote in this player's place. */
    comeAndPlay: () => comeAndPlay(),
    /** Ver na TV (#3768): the film stops here while the TV decides, and this
     * player closes only once the TV has it. */
    toTv: {
      /** What plays has a place a TV can go on from. Her own file or link
       * never leaves the browser. */
      ready: () => {
        const video = current.current
        return (
          Boolean(shown && !shown.supplied) &&
          isOpen(video) &&
          !video?.ended &&
          checkpoint.keeps()
        )
      },
      /** About where the film is, in ms, with nothing stopped or saved. */
      at: () => {
        const video = current.current
        return isOpen(video) && video
          ? Math.round(video.currentTime * 1000)
          : undefined
      },
      hold: async () => {
        const video = current.current
        if (!video) return
        held.current = !video.paused
        handing.current = openWait()
        video.pause()
        const kept = await checkpoint.keep(video)
        if (typeof kept === 'number') return kept
        note({ step: 'to_tv', reason: kept })
      },
      /** `reason`: why the film stays here; none when she gave up. */
      goOn: (reason?: string) => {
        if (reason) note({ step: 'to_tv', reason })
        if (held.current && current.current) playNow(current.current)
        handing.current?.end()
        handing.current = undefined
      },
      handOver: () => {
        handing.current = undefined
        checkpoint.handOver()
        // A failed Fonte's list would keep the picture the remote takes.
        shared.dismissFailure()
        setLeft({ position: checkpoint.leave(current.current), onTv: true })
        close()
      },
    },
    cacheScope: cacheScope(props),
    /** While another language stands in for the profile's, which did not
     * play in this browser: the app, at this place, in that one (#2578). */
    preferredInApp:
      wantedElsewhere && link
        ? {
            language: wantedElsewhere,
            converter: converterOut,
            href: link.href,
            continueInApp: (plain: string) => continueHere(plain),
          }
        : undefined,
    /** Her language does not play here now, and nothing plays until she says
     * what happens (#3319), with where it plays: the app on an Android phone,
     * the Motor on a computer that has one. */
    askedFirst: askedFirst && {
      ...askedFirst,
      app: link && {
        href: link.href,
        continueInApp: (plain: string) =>
          continueHere(plain, askedFirst.language),
      },
      motor: motorInstallers().at(0)?.href,
    },
    /** Continuar no app, in the player's options on an Android phone (#3186). */
    inApp: link && {
      href: link.href,
      continueInApp: (plain: string) => continueHere(plain),
    },
    /** The language wanted that the file has and another plays for, with its
     * track once Real-Debrid's converter plays it (#2936). */
    inFile: inFile && {
      language: inFile,
      track: unheard?.track,
    },
    /** The one line about her language (#3186): what it said last and left,
     * and whether she closed it, until the page opens again. */
    languageLine: {
      ...line,
      leave: (left: string) => setLine((now) => ({ ...now, left })),
      close: () => setLine({ closed: true }),
    },
    /** Where that language plays (#2765): the app on a phone, the extension
     * or the Motor on a computer without it. */
    languageElsewhere: wantedElsewhere
      ? {
          language: wantedElsewhere,
          converter: converterOut,
          /** The Real-Debrid link that plays, which the page would read
           * with the extension (#3116). */
          extension:
            inFile && shown?.converted && extensionOffered
              ? shown.url
              : undefined,
          motor:
            shown?.motorless || (inFile && !shown?.local)
              ? motorInstallers()[0]?.href
              : undefined,
        }
      : undefined,
    video: () => current.current,
    mediaFailed(video: HTMLVideoElement, next: number) {
      if (ownsVideo(video)) return controls.mediaBroke(video, next)
    },
    finished,
    /** A replacement opened, still hidden: it gets ready at the place the film
     * goes on from, the only one a conversion sends (#3245). */
    placed(video: HTMLVideoElement) {
      if (!ownsPlayback() || current.current === video) return
      if (video.currentTime !== position.current)
        video.currentTime = position.current
      controls.replacement?.placed?.(video)
    },
    durationChanged(video: HTMLVideoElement) {
      if (isOpen(video)) rejectLength(video)
    },
    /** Native HLS can change its picture after metadata. */
    resized(video: HTMLVideoElement) {
      if (!ownsVideo(video)) return
      return rejectPicture(video)
    },
    loaded(video: HTMLVideoElement, sought = 0) {
      if (!ownsVideo(video) || rejectPicture(video)) return
      note({ step: 'link', reason: 'opened' })
      controls.opensAtLast()
      jumped.current = playedSeconds(video)
      setOpened(video)
      // A muted preview already emitted playing before it owned these handlers.
      // First motion on the promoted element still has to confirm its picture.
      const promoted = continuesPlaying(video)
      if (promoted && !video.paused) began.current = video
      if (promoted || sought > MOMENT) rememberPosition(video)
      if (video.currentTime !== position.current) {
        resuming.current = position.current
        sent.current = true
        movesByItself(video)
        video.currentTime = position.current
      }
      if (!life.playing) return
      playNow(video)
    },
    ended,
    end(video: HTMLVideoElement) {
      if (!ownsVideo(video) || !isOpen(video)) return
      // The next source can be selected before its element is attached.
      if (attachedAttempt.current !== deliveryAttempt) return
      if (rejectLength(video, true)) return
      if (episodeLength(video, props.episode?.runtime, true) === 'pending')
        return
      controls.cancelRescue()
      controls.tellDelivery(controls.source, 'completed')
      life.finish()
      pause(video)
      setEnded(true)
      // An episode stays fullscreen: the next one's countdown is in the player.
      if (!props.episode && document.fullscreenElement?.contains(video))
        void document.exitFullscreen()
    },
    seeking(video: HTMLVideoElement) {
      if (!ownsVideo(video) || !isOpen(video)) return
      if (!sent.current) {
        controls.holdRescue()
        lastJump.current = { title, at: performance.now() }
      }
      sent.current = false
      life.seek(video.currentTime * 1000, video.duration * 1000)
      setEnded(false)
    },
    seeked(video: HTMLVideoElement) {
      if (!ownsVideo(video) || !isOpen(video) || video.seeking) return
      if (
        !life.settle(video.currentTime * 1000, (at) => {
          video.currentTime = at / 1000
        })
      )
        return
      rememberPosition(video)
      if (video.paused) pause(video)
    },
    /** Whether the film plays once its source is there: not one she paused
     * before another source took its place. */
    resumes: () => life.playing,
    started: (video: HTMLVideoElement) => {
      if (!ownsVideo(video) || video.paused) return
      // The way back from a pause before it opened (see `pause`).
      if (!isOpen(video) && !openingPlay) return
      setEnded(false)
      life.intend(true)
    },
    track,
    save(video: HTMLVideoElement) {
      // A natural end dispatches pause first. Keep play intent for recovery.
      if (video.ended && rejectLength(video)) return
      if (refusedLength.current !== video) pause(video)
    },
    attach,
    fileStart,
    /** Hears the tracks Voz read in a file. */
    tracksRead: fileRead,
    playlistVoice,
    audioChosen,
    /** `never`: the page read nothing of this track since it was put on. */
    styledFailed: (
      reason: string,
      {
        language,
        url,
        embedded,
      }: Pick<StyledSubtitle, 'language' | 'url' | 'embedded'>,
      never: boolean,
    ) => {
      note({ step: 'track', reason, language })
      tell('wrong_subtitle', { subtitle: language })
      // The Motor gives the same subtitle as plain text. A read the network
      // failed is tried again on the page (`styled-subtitles.tsx`): the film
      // moves for it only when she puts the track on again and it still fails.
      // The Motor gives only what is inside the file.
      if (!embedded) return
      const { unread, again } = styledReads.current
      const broken = ASS_BROKEN.test(reason)
      const insists = again === url && (never || broken)
      if (!insists && !broken && !assUnread(reason)) return
      unread.add(url)
      if (!insists && !broken) return
      if (insists) styledReads.current.again = undefined
      controls.goesToMotor('subtitle', insists)
    },
    /** She put a styled track on by hand. */
    styledChosen: (url: string | undefined) => {
      const { unread } = styledReads.current
      styledReads.current.again = url && unread.has(url) ? url : undefined
    },
    subtitleDelay,
    subtitleSync,
  }
}

/** `then`, once `video` has enough to start, unless it started meanwhile. */
function whenReady(video: HTMLVideoElement, then: () => void) {
  if (video.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA) return then()
  const ready = () => {
    if (video.paused) then()
  }
  video.addEventListener('canplay', ready, { once: true })
}

export function useViewing(props: FilmPlayerProps) {
  const reported = useRef(false)
  const [day, setDay] = useState<string>()
  const [index, setIndex] = useState(0)
  const viewers = props.shared?.viewers ?? [{ person: props.person, name: '' }]
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState(false)
  const [message, setMessage] = useState('')
  async function record(rating?: number) {
    setSaving(true)
    setRetry(false)
    try {
      const watched = await reportViewing(props, viewers, index, day, rating)
      if (props.episode) setMessage('Episódio visto.')
      else {
        if (rating) setIndex(index + 1)
        else setDay(watched)
        setMessage(rating ? 'Nota salva.' : 'Assistida registrada.')
      }
    } catch {
      setRetry(!rating)
      setMessage(
        rating
          ? 'Não foi possível salvar a nota.'
          : 'Não foi possível registrar a assistida.',
      )
    }
    setSaving(false)
  }
  function progress(video: HTMLVideoElement) {
    if (!reported.current && watched(video)) {
      reported.current = true
      void record()
    }
  }
  return {
    progress,
    message,
    retry,
    record,
    saving,
    viewer: day ? viewers[index] : undefined,
    skip: () => setIndex(index + 1),
  }
}

/** What the site knows of the next Episódio by now, as this one ends; none
 * when no answer came. */
async function askAtTheEnd(props: FilmPlayerProps, signal: AbortSignal) {
  try {
    const answer = await post(
      props,
      'resolver',
      { navigationOnly: true },
      undefined,
      signal,
    )
    return (await answer.json()) as AtTheEnd<NonNullable<Source['nextEpisode']>>
  } catch (error) {
    // `gone` is her leaving the end, which is no failure.
    if (signal.reason !== GONE)
      reportFailure({
        operation: 'playback',
        code: error instanceof PlaybackProblem ? error.code : kindOf(error),
      })
    return undefined
  }
}
const GONE = 'gone'

/** While the end of an Episódio is on screen, from its credits on: whether
 * the one `withheld` as it opened airs today by now (#4691). Its component
 * mounts again at the very end, for a day that turned during the credits. */
export function useWithheld(
  withheld: string,
  props: FilmPlayerProps,
  aired: (next: NonNullable<Source['nextEpisode']>) => void,
) {
  const decide = useEffectEvent(async (signal: AbortSignal) => {
    const next = airedByNow(withheld, await askAtTheEnd(props, signal))
    if (next && !signal.aborted) aired(next)
  })
  useEffect(() => {
    const asking = new AbortController()
    const late = window.setTimeout(
      () => asking.abort(new DOMException('late', 'TimeoutError')),
      AIRED_WAIT_MS,
    )
    void decide(asking.signal).finally(() => window.clearTimeout(late))
    return () => {
      window.clearTimeout(late)
      asking.abort(GONE)
    }
  }, [])
}

/** The episode that the countdown opened, whose player starts with no press of
 * hers (#4669). */
let countedIn: string | undefined

const COUNTDOWN = 10
export function useCountdown(
  next: NonNullable<Source['nextEpisode']>,
  autoplay: boolean,
  props: FilmPlayerProps,
) {
  const [seconds, setSeconds] = useState(autoplay ? COUNTDOWN : 0)
  const consumed = useRef(false)
  const timer = useRef<number | undefined>(undefined)
  const cancel = useCallback(() => {
    window.clearInterval(timer.current)
    setSeconds(0)
  }, [])
  function start(byItself = false) {
    if (consumed.current) return
    consumed.current = true
    countedIn = undefined
    window.clearInterval(timer.current)
    props.advance?.(next.episode)
    noteStart(
      { episode: next.episode },
      byItself ? 'countdown-ended' : seconds > 0 ? 'wait-skipped' : 'play',
    )
    document.getElementById(next.episode)?.scrollIntoView({ block: 'center' })
  }
  const expire = useEffectEvent(() => {
    start(true)
    countedIn = next.episode
  })
  const running = seconds > 0
  useEffect(() => {
    if (!running) return
    let left = COUNTDOWN
    timer.current = window.setInterval(() => {
      left -= 1
      if (left === 0) expire()
      else setSeconds(left)
    }, 1000)
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') cancel()
    }
    window.addEventListener('keydown', escape)
    return () => {
      window.clearInterval(timer.current)
      window.removeEventListener('keydown', escape)
    }
  }, [running, cancel])
  const asks = autoplay && asksAirDate(next)
  const waits = useEffectEvent(
    async (signal: AbortSignal) =>
      (await askAtTheEnd(props, signal))?.stillToAir === next.episode,
  )
  useEffect(() => {
    if (!asks) return
    const gone = new AbortController()
    void waits(gone.signal).then((held) => {
      if (held && !gone.signal.aborted) cancel()
    })
    return () => gone.abort(GONE)
  }, [asks, cancel])
  return { seconds, cancel, start: () => start() }
}

const languageNames: Record<string, string> = {
  'pt-BR': 'português',
  en: 'inglês',
  es: 'espanhol',
  fr: 'francês',
  de: 'alemão',
  it: 'italiano',
  ja: 'japonês',
  ko: 'coreano',
  zh: 'chinês',
  ru: 'russo',
  hi: 'hindi',
}
/** "1080p · áudio em português e inglês"; a torrent that names no audio says
 * so (#2639). */
export function torrentLabel({ resolution, audio }: Torrent) {
  const names = audio.flatMap((a) => languageNames[a] ?? [])
  const last = names.pop()
  return [
    resolution === 2160 ? '4K' : resolution ? resolution + 'p' : undefined,
    last
      ? 'áudio em ' + (names.length ? names.join(', ') + ' e ' + last : last)
      : 'áudio não informado',
  ]
    .filter(Boolean)
    .join(' · ')
}
