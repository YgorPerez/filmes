import {
  deliveryMeasurement,
  deliveryOutcome,
  type DeliveryResult,
  holdsTwo,
  mayOpenBeside,
} from '@filmes/finder/playback-outcome'
import { AIRED_WAIT_MS, airedByNow } from '@filmes/finder/dates'
import type { LastAired } from '@filmes/finder/not-aired'
import type { PlaybackStarts } from '@filmes/finder/playback-start-gather'
import type { StartTrigger } from '@filmes/finder/playback-start'
import { movesByItself } from '@filmes/finder/playback-start-watch'
import { handoffVoice, type ReadAlignment } from '@filmes/finder/slow-change'
import { readAlignment } from '../media-alignment'
import { errorCode } from '@filmes/finder/failure-report'
import { measure } from '@filmes/finder/playback-start-guard'
import {
  deliveryOf,
  holdReading,
  lookAt as lookAtFilm,
  readsAlone,
} from '@filmes/finder/media-reading'
import { PlayNetwork } from '@filmes/finder/network-speed'
import { browserStorage } from '@filmes/finder/settings'
import {
  outputResolution,
  PlaybackLifecycle,
  SubtitleRecovery,
  speaks,
  subtitleTrack,
} from '@filmes/finder/playback-lifecycle'
import { startClock } from '@filmes/finder/start-intent'
import {
  isEnough,
  playbackAttempt,
  hearsGesture,
  secondsHeld,
} from '@filmes/finder/playback-attempt'
import { neededHeight } from '@filmes/finder/start-rule'
import {
  fallbackTiers,
  namesNone,
  replacesFilm,
  qualityNotice,
} from '@filmes/finder/quality-list'
import { requestFailure } from './trouble'
import {
  PICK_LIMIT_MS,
  PICK_FILE_LIMIT_MS,
  pickClock,
  PickRecovery,
  RestrictedFiles,
  matchesQuality,
  pickQueue,
} from '@filmes/finder/player-pick'
import { lostMedia, TriedCopies } from '@filmes/finder/quality-proof'
import type { Messages } from './words'
import {
  JUMP_MS,
  recentStops,
  watchWaits,
  recoveryFallback,
} from '@filmes/finder/playback-recovery'
import { ownTime, SubtitleFits } from './subtitle-fit'
import {
  AnotherSubtitle,
  type AnotherFound,
} from '@filmes/finder/another-subtitle'
import { subtitleId } from '@filmes/finder/file-reference'
import { switchNotice } from '@filmes/finder/play-labels'
import { appearanceOf, steppedScale } from '@filmes/finder/subtitle-appearance'
import { steppedDelay, subtitleDelayKey } from '@filmes/finder/subtitle-delay'
import type { TestedTvKind } from '@filmes/engine/tv-kinds'
import type { TvTitle } from '@filmes/finder/live'
import type {
  AskedLanguage,
  OfferedLanguage,
} from '@filmes/finder/ask-language'
import type { PlayerReport } from '@filmes/finder/receiver'
import {
  languageName,
  signs,
  type ExternalSubtitle,
} from '@filmes/finder/subtitles'
import {
  resolutionLabel,
  sourceSummary,
  type SourceDetail,
} from '@filmes/finder/source-details'
import {
  acceptsAudio,
  acceptsSubtitle,
  languageBase,
  namesLanguage,
} from '@filmes/finder/language-lists'
import { castSources, playingNow, sameFile } from './cast-files'
import {
  conversionMemory,
  type Listing,
  titleSources,
} from './converted-sources'
import type { TvKey } from './keys'
import type { Opened, Openings } from './openings'
import { passing, Place } from './place'
import {
  FIRST_MS,
  videoFailure,
  videoPlayer,
  type VideoPlayer,
  type Player,
  type PlayerEvent,
  type Playing,
} from './player'
import { Proof } from './proof'
import { passes, QualitySearch } from './quality-search'
import { CONTEXT, playId, playRequest } from './request'
import { type Asking, isRead, type Profile } from './site'
import { CHANGES, lastsOther } from '@filmes/finder/slow-file'
import { type SlowReady, SlowSource } from './slow-source'
import {
  type Episode,
  type Found,
  type NoSource,
  type PickResult,
  isPassing,
  type Sources,
  mayStandIn,
} from './sources'
import { whyFailed } from './starts'
import type { StartFailure } from '@filmes/finder/playback-start'
import { wait } from './wait'
import { Looks } from '@filmes/finder/preparation-wait'
import {
  LOOK_MS,
  UNANSWERED_MS,
  PREPARATION_CHOICES,
  type Preparing,
  preparingNote,
  UNKNOWN_PREPARATION,
} from '@filmes/finder/preparation-words'

// One title sent to the page of a TV (#4025), from its place to its end: it
// goes through the files until one opens, keeps the place, and offers the
// next episode. What is on the screen is `view`, and the page draws it.

type Now =
  /** `tried`: the files that did not open. */
  | {
      at: 'loading'
      tried: number
      camera?: true
      /** What the debrid downloads (#4669). */
      preparing?: 'film' | 'episode'
    }
  /** Whether another language than hers plays (#3940), or what to do with a
   * download that nobody can tell of, or the `last` Episódio that aired in the
   * place of one that has not (#4920). */
  | {
      at: 'ask'
      asks: Pick<AskedLanguage, 'message'> & { languages: Answers }
      retry?: boolean
      last?: LastAired
      /** She picks one of these gravações de cinema (#4331). */
      recordings?: SourceDetail[]
    }
  /** The browser waits for a key of the TV to start. */
  | { at: 'sound' }
  /** `camera`: it was recorded in a cinema. */
  | { at: 'playing'; camera?: true }
  /** `seconds` until it goes by itself. */
  | { at: 'next'; episode: Episode; seconds?: number }
/** What `next` says of the wait for a download, when there is one. */
const lookAt = (looks: Looks, next: Found | NoSource) =>
  'error' in next
    ? looks.after(next.preparing, isPassing(next.error))
    : undefined
type Answers = { label: string; code?: string }[]
const NOTICE_MS = 6000
const SYNCED = 'Legenda sincronizada automaticamente'
const BY_KEY = '. Para desfazer, aperte a seta para baixo.'
const OWN_TIME = 'Legenda no tempo original'
const REPLACED = 'A legenda estava fora de tempo e foi trocada por outra'
const BEFORE = 'Legenda anterior de volta'
/** The page of a TV has no control of the delay. */
const OFF_TIME = 'Ainda não deu para acertar o tempo da legenda.'

export type View = { name?: string; pick?: string } & Now
/** The title as its sender names it, and which episode. */
export type Named = { title: string; code?: string }

type Prepared = { file: Found; probe: VideoPlayer; began: number }

/** `language`: the one of a row marked "só em", for this playback alone. */
type QualityPick = { quality: number; language?: string }

type VoicePick = { name: string; language: string }
const knownBase = (language?: string) =>
  namesLanguage(language) ? languageBase(language!) : undefined
const picksVoice = ({ language }: VoicePick) => knownBase(language)

/** What a pick of quality leaves for the next try, once nothing plays. */
export type Unfinished = { search?: KeptSearch }
type KeptSearch = {
  /** Whose title. */
  of: string
  held: QualityPick
  voice?: string
  accepted?: OfferedLanguage
  search: QualitySearch
  broken: Set<string>
  tried: TriedCopies
  blocked: RestrictedFiles
  conversions: ReturnType<typeof conversionMemory>
}

type Given = {
  readAlignment?: ReadAlignment
  openings: Openings
  readMessages: Messages
  ask: Asking
  household: string
  profile: Profile
  title: TvTitle
  player: Player
  /** What this TV opens. */
  capabilities: () => Promise<object>
  /** What it proves when watched whole (#4028). */
  kind?: TestedTvKind
  sources?: Listing
  /** A search that ended by time, for the title sent again. */
  unfinished?: Unfinished
  /** With none, the site is asked. */
  named?: Named
  /** The id of its first play, by which the server knows what it already
   * looks for (#4334). */
  play?: string
  starts?: PlaybackStarts
  /** When she asked for it, by `startClock`. */
  asked?: number
  /** The view or the player is another. */
  changed: () => void
  /** The next episode took the place of this one. */
  advanced: (title: TvTitle) => void
  invalidateChoices: () => void
  /** It is over by itself; `why` when nothing played. */
  over: (why?: NoSource) => void
}

const RETRY = 'Tentar de novo'
const COUNTDOWN = 10
const STEP_MS = 10_000
/** How often it looks at how the film arrives (#5001). */
const LOOKS_MS = 500
/** For how long a copy opened for a film that stood waits for its next stop. */
const RESCUE_WAITS_MS = 30_000
/** How long a film stands, in the last half minute, before a copy is opened for
 * it: less when its link is there already. */
const STOPS_MS = 8000
const STOPS_LINKED_MS = 2000
/** What gives the files of before a new turn: stops that go on for this long,
 * not one alone, and add up to less, since a film that arrives a little slower
 * than it plays never stops for much at a time (#6252). */
const STOPS_TURN_MS = 3000
const STOPS_LONG_MS = 15_000
/** A TV is turned off at the wall, which says nothing to the page. */
const SAVES_MS = 60_000
/** How long after a jump the place is where she wants it. */
const SETTLES_MS = 1500
const AGAIN_MS = [0, 2000, 5000]
/** Of the Finder or of the way to it, and soon over. */
const NO_ANSWER = [
  'network_error',
  'network_timeout',
  'gateway_error',
  'unavailable',
  'busy',
]
/** Nothing of the file itself, which may still be picked: also a debrid that
 * is down, which nobody asks again by itself. */
const NOT_ITS_FAULT = NO_ANSWER.concat(
  'preparing',
  'provider_unavailable',
  'addon_unavailable',
  'addon_throttled',
)
/** The recordings offered at once: the best, on a screen with room for them. */
const MOST_RECORDINGS = 8
const LAST_AGAIN_MS = [5000, 15_000, 60_000]

type Told = {
  film: string
  title: string
  item?: { episode: string; code?: string; title?: string }
}
const nameOf = ({ title, item }: Told) =>
  [title, item?.code, item?.title].filter(Boolean).join(' · ')

/** The refusals that say more than that the place did not come. */
const PLACE_ERRORS = ['age_rating', 'locked', 'playback_terms', 'playback_off']
// Only the PC can add a third attempt after a direct opening.
function hasAnotherWay(way: Found, turn: number, quality?: number) {
  if (way.adapted) return true
  if (turn > 0) return false
  return Boolean(quality || (way.castMedia && !way.film))
}

function placeRefusal(status: number, error = '') {
  if (PLACE_ERRORS.includes(error)) return error
  return status === 401 ? 'unauthorized' : 'place'
}

/** The languages she accepts, with the one she picked first. */
const withPicked = (language: string | undefined, accepted?: string[]) =>
  accepted && (language ? [language] : []).concat(accepted)

async function openAt(
  player: Player,
  file: Found,
  position: number,
  limit?: number,
) {
  const reason = await player.open(file.url, position, file.film, limit)
  return reason || (resumes(player.now(), position) ? undefined : 'media_seek')
}

function resumes(now: Playing, at: number) {
  return (
    !at ||
    (now.duration > 0 &&
      now.position > 0 &&
      Math.abs(now.position - at) <= 1000)
  )
}

function recordingRetries() {
  let asked = 0
  let unnamed = 0
  return (reason: string, look?: Preparing) => {
    if (reason === 'preparing') {
      // Older replies name no file. Give her the choices back after two minutes.
      if (
        look?.unknown ||
        (!look?.fileId && ++unnamed * LOOK_MS > UNANSWERED_MS)
      )
        return
      return LOOK_MS
    }
    if (NO_ANSWER.includes(reason)) return AGAIN_MS[++asked]
  }
}

export class Viewing {
  private readonly _given: Given
  private readonly _who: { household: string; attendees: string[] }
  private _title: TvTitle
  private _called: Named | undefined
  private _playId: string | undefined
  private _view: View = { at: 'loading', tried: 0 }
  private _resumeAt = 0
  /** What this play knows of an earlier one, and says in each of its lists. */
  private _seen: ReturnType<Viewing['_observed']>
  private _place: Place | undefined
  private _files: Sources | undefined
  /** What she took in this title when it had none of her languages. */
  private _accepted: OfferedLanguage | undefined
  private _found: Found | undefined
  private _blocked = new RestrictedFiles()
  private _conversions = conversionMemory()
  /** What this title learned of its files, for Qualidade (#4672). */
  private _tried = new TriedCopies()
  /** The file she picked by hand. */
  private _chosen: Found | undefined
  /** That file when she picked it as a source: the film goes back to it. */
  private _source: string | undefined
  /** The quality she picked in this title. */
  private _held: QualityPick | undefined
  /** The language she picked in Voz, or when nothing of hers was left. */
  private _voice: string | undefined
  /** The files after this one are to be listed by it. */
  private _relists = false
  /** The quality told of last, in its place. */
  private _told: number | undefined
  /** The files that broke, or that the player did not open. */
  private _broken = new Set<string>()
  /** What the pick of a quality went through so far. */
  private _search: QualitySearch | undefined
  private _opens: object = {}
  /** The file that takes over from a silent one, already asked for. */
  private _spare: Found | undefined
  // A cancelled pick must not complete over a new one on the same file.
  /** `picks`: a pick under way, which she may still cancel, or change. */
  private _pending?: AbortController & { waiting?: boolean; picks?: true }
  private _pick: string | undefined
  private _opening?: Playing
  /** The height of the film while `_opening`: the only <video> has the size of
   * the file being tried. */
  private _filmHeight?: number
  /** The file being tried, unless it had failed before. */
  private _trying?: string
  private _failure?: string
  /** The subtitles for it, and the language it was heard in as one was chosen. */
  private _subtitleRequest = 0
  private _discoveringSubtitles?: number
  private _recovery = new SubtitleRecovery()
  private _fits = new SubtitleFits()
  private _listed: ExternalSubtitle[] = []
  private _another = this._watchesTime()
  /** The one that took the place of another by itself, by its own address, and
   * the one before (#5462). */
  private _replaced?: { own: string; before: string }
  private readonly _casting: boolean
  subtitleScale?: number
  private _delay = 0
  private _delays = new Map<string, number>()
  private _selectedSubtitles = 0
  private _subtitleFailed = false
  /** Undefined follows the profile, null is explicitly off. */
  private _choice: ExternalSubtitle | null | undefined
  private _spoken: string | undefined
  private _life = new PlaybackLifecycle()
  /** Past the end already saved, so that it is not said each time. */
  private _crossed = false
  private readonly _proof: Proof
  /** Changes with each title and each file, so that what comes late is
   * dropped. */
  private _turn = 0
  private _savedAt = Date.now()
  private _settling: ReturnType<typeof setTimeout> | undefined
  private _countdown: ReturnType<typeof setInterval> | undefined
  private _stopSampling?: () => void
  private _rescues = 0
  /** A copy is open beside a film that stands. */
  private _rescuing = false
  private _resetStops?: () => void
  private _clock: ReturnType<typeof setInterval> | undefined
  private _looks: ReturnType<typeof setInterval> | undefined
  private _slow: SlowSource | undefined
  private _measuredAttempt?: string
  private _network = new PlayNetwork(browserStorage())
  /** When she last jumped, and when the first file of the title began. */
  private _jumpedAt = -Infinity
  private _beganAt = 0

  private readonly _changed: Given['changed']
  private readonly _player: Player
  private readonly _tastes: Profile['playbackProfile']
  private readonly _invalidateChoices: Given['invalidateChoices']
  private readonly _starts: Given['starts']

  constructor(given: Given) {
    this._changed = given.changed
    this._player = given.player
    this._tastes = given.profile.playbackProfile
    this._invalidateChoices = given.invalidateChoices
    this._given = given
    this._starts = given.starts
    this._casting = given.kind === 'chromecast'
    this._title = given.title
    this._called = given.named
    this._playId = given.play
    this._proof = new Proof(given.ask, given.kind)
    const { household, profile } = given
    this._who = { household, attendees: [profile.person] }
    this._takeSearch()
  }

  /** Whoever has it hears of it from here on. */
  start() {
    this._player.heard = (event) => this._heard(event)
    const { asked, starts } = this._given
    this._episodeTap = asked ?? startClock()
    if (starts) {
      this._player.watched = starts.watch
      const trigger = this._title.position ? 'resume' : 'play'
      starts.begin({ trigger, at: asked })
      starts.stage('player', asked)()
    }
    this._clock = setInterval(() => this._tick(), 5000)
    this._looks = setInterval(() => this._look(), LOOKS_MS)
    void this._open()
  }

  /** None while another file she picked is tried (#4669). */
  get brazilianRating() {
    return this._pending?.picks ? undefined : this._found?.brazilianRating
  }

  private _notice = 0
  view = () =>
    this._notice > Date.now() ? { ...this._view, pick: this._pick } : this._view
  private _notify(message: string) {
    this._pick = message
    this._notice = Date.now() + NOTICE_MS
    this._changed()
  }
  now = () => this._opening ?? this._player.now()

  private _show(next: Now) {
    this._view = { name: this._view.name, ...next }
    this._changed()
  }
  private _named() {
    const { film, season, episode, episodeId } = this._title
    return episodeId === undefined ? { film } : { film, season, episode }
  }
  private _completed() {
    const { position, duration } = this.now()
    return this._life.hasFinished(position, duration)
  }

  /** Whether nothing is left to save. */
  async save(): Promise<boolean> {
    this._savedAt = Date.now()
    clearTimeout(this._settling)
    if (!this._place) return true
    // With no file open there is no other place than what waits.
    if (!this._found) return this._place.save()
    const { position, duration } = this.now()
    this._crossed = this._completed()
    if (this._crossed) void this._proof.ends(duration)
    return this._place.save({ position, duration, completed: this._crossed })
  }
  private _tick() {
    if (this._view.at !== 'playing' || !this.now().playing) return
    this._another.reaches(this.now().position / 1000)
    const late = Date.now() - this._savedAt >= SAVES_MS
    if (late || (!this._crossed && this._completed())) void this.save()
  }

  private _look() {
    const { video } = this._player
    if (!video || !this._slow || !this._found) return
    const counts =
      this._view.at === 'playing' &&
      !this._pending &&
      !this._cancelOpening &&
      performance.now() - this._jumpedAt >= JUMP_MS
    // Before a slow file gives way: it is the one that teaches what the
    // network brings (#5448).
    if (!this._casting) this._measure(video(), this._found, counts)
    this._slow.look(video(), this._found, this._heardIn(), counts)
  }

  /** Whether the device has room for a copy beside the film. A Chromecast with
   * little memory has one decoder (#5001). A TV says which it is only by what
   * opens there. */
  private _holdsTwo() {
    if (!this._casting) return true
    const { deviceMemory = 0, hardwareConcurrency = 2 } =
      navigator as Partial<Navigator> & { deviceMemory?: number }
    return deviceMemory >= 4 && hardwareConcurrency >= 2
  }

  /** The film in play, when what it shows and says can be compared with another
   * file: it is heard in its original voice, and its subtitle is settled. */
  private _comparable() {
    const file = this._found
    const video = this._player.video?.()
    if (
      !file ||
      !video?.requestVideoFrameCallback ||
      this._player.preparingTrack?.() ||
      video.seeking ||
      document.hidden
    )
      return undefined
    const voice = this._heardIn()
    const { original } = file.converts
    return voice &&
      speaks(original, voice) &&
      handoffVoice(video, voice, original, this._language())
      ? video
      : undefined
  }
  /** What the network brings, by a film that the browser reads by itself. */
  private _measure(video: HTMLVideoElement, found: Found, counts: boolean) {
    const { position, duration, playing } = this.now()
    const { film, reads } = lookAtFilm(video, position, duration)
    const alone =
      !found.film &&
      readsAlone(video, found.url) &&
      !this._slow!.changing &&
      !this._pending
    const file = alone ? found.detail : undefined
    const goes = counts && playing && reads
    measure(() => {
      const attempt = found.deliveryAttempt
      if (!counts || !attempt || attempt === this._measuredAttempt) return
      const report = deliveryMeasurement(
        attempt,
        deliveryOf(video),
        found.film ? 'conversion' : 'direct',
      )
      if (!report) return
      this._measuredAttempt = attempt
      void this._given.ask('desfecho', report)
    })
    this._network.look(performance.now(), film, file, goes)
  }
  /** With nobody knowing what the film is heard in, it is what she asked for. */
  private _heardIn() {
    const language = this._language()
    if (language && namesLanguage(language)) return language
    const first = this._accepted?.code || this._tastes.preferredAudioLanguage
    return first === 'original'
      ? (this._found!.converts.original[0] ?? '')
      : first
  }
  /** Another file takes the place of a slow one, at the same point. `failed`:
   * the film broke, and that was told. */
  private _takeOver({ file, probe }: SlowReady, told: string, failed = false) {
    const { position } = this.now()
    const { muted, volume } = this._player.video!()
    const next = probe.video()
    // Only a copy that was proved moves before it takes over. It has the sound
    // and the place of the film already.
    const moves = !next.paused
    const pending = this._discoveringSubtitles === this._turn
    const mine = ++this._turn
    this._proof.spoil()
    this._life.replace()
    this._starts?.replace()
    const restoring =
      this._slow!.returns(this._found, file) ||
      (file.detail.resolution ?? 0) > (this._found?.detail.resolution ?? 0)
    if (!restoring && !failed) this._delivery(this._found, 'stalled')
    this._files!.take?.(file)
    this._player.promote!(probe)
    if (moves) {
      this._invalidateChoices()
      this._leaveTimes()
      this._found = file
      this._spoken = this._language()
      this._watchStops(file)
      this._pictured()
      if (pending && !this._shown()) void this._subtitles(file, mine)
    } else {
      Object.assign(next, { muted, volume })
      // The lines were only there to be compared, and nothing proved them.
      this._player.subtitles(undefined, () => undefined)
      // Not hers: the start would take it for a jump.
      movesByItself(next)
      this._player.seek(position)
      this._useFile(file, mine)
    }
    if (!restoring)
      void this._given.ask('desfecho', {
        client: 'site',
        route: 'debrid',
        context: CONTEXT,
        stages: { slow: Math.round(performance.now() - this._beganAt) },
      })
    this._notify(told)
    if (!moves) void this._begin()
  }

  private async _name(mine: number) {
    if (this._called) {
      const { title, code } = this._called
      this._view = { ...this._view, name: code ? `${title} · ${code}` : title }
      return this._changed()
    }
    const { film, episodeId } = this._title
    const answer = await this._given.ask('transmitir', { ...this._who, film })
    if (mine !== this._turn || !isRead(answer)) return
    const told = (answer.body as Told[]).find(
      ({ item }) => item?.episode === episodeId,
    )
    if (told) this._view = { ...this._view, name: nameOf(told) }
    this._changed()
  }
  private async _subtitles(
    { release, fileLines, detail }: Found,
    mine: number,
  ) {
    const tastes = this._tastes
    const { subtitleLanguage, subtitleFallbacks } = tastes
    this._discoveringSubtitles = mine
    const answer = await this._given.ask('legendas', {
      ...this._who,
      ...this._named(),
      language: subtitleLanguage,
      subtitleFallbacks,
      autosync: tastes.subtitleAutosync,
      release,
      inline: detail.inline,
      fileLines,
    })
    if (mine !== this._turn) return
    this._discoveringSubtitles = undefined
    if (!isRead(answer))
      return this._files!.trouble('subtitle', requestFailure(answer))
    const { subtitles } = answer.body as { subtitles: ExternalSubtitle[] }
    this._listed = this._fits.list(
      subtitles.filter(({ language }) => acceptsSubtitle(tastes, language)),
      detail.fileId,
    )
    this._subtitle()
  }
  private _language() {
    const { film, audio } = this._found!
    return film ? film.voices.language() : audio
  }
  /** The one for the language it is heard in now. */
  private _subtitle() {
    this._invalidateChoices()
    this._spoken = this._language()
    const choice = this._choice
    const found = subtitleTrack(
      this._choice === undefined
        ? this._listed.filter((item) =>
            this._recovery.allows(item.raw ?? item.url),
          )
        : this._listed,
      // Aligned to this file, hers may come with another id.
      (choice && this._listed.find((it) => ownTime(it) === ownTime(choice))) ??
        choice,
      this._spoken,
      // Only a title known to be an anime follows that preference (#4207).
      { ...this._tastes, animeAudio: undefined },
      (item) => ({
        language: item.language,
        // No other is chosen for its time instead of one she undid.
        synced: item.synced || this._fits.isUndone(item),
        origin: item.match,
        label: item.release,
      }),
    )
    const track = this._goingOn(found) ?? found
    this._applySubtitle(track ? this._listed.indexOf(track) + 1 : 0)
  }
  /** The one that took the place of another goes on instead of `found`, also
   * in the next file: there only its lines do, and one that has its time in
   * that file comes first. */
  private _goingOn(found?: ExternalSubtitle) {
    const own = this._replaced?.own
    if (!own || !found || this._choice !== undefined) return
    if (this._fits.timed(found) || found.kept) return
    return this._listed.find(
      (it) =>
        ownTime(it) === own &&
        it.language === found.language &&
        this._recovery.allows(own),
    )
  }
  /** Asks for the one on in the time of the file, while the film plays. */
  private async _fitSubtitle(track: ExternalSubtitle, request: number) {
    if (!this._tastes.subtitleAutosync) return
    const file = this._found!
    const on = () =>
      this._found === file &&
      !this._opening &&
      request === this._subtitleRequest
    const fitted = await this._fits.of(track, file.fileLines, this._askTime, on)
    if (fitted) this._retime(track, fitted, SYNCED)
  }
  private _watchesTime() {
    return new AnotherSubtitle({
      now: () => this._offTime(),
      ask: async (alignment) => {
        const answer = await this._askTime(alignment)
        return answer ?? { status: 0 }
      },
      change: (found) => this._replaceSubtitle(found),
      helpless: () =>
        this._tellSubtitle(
          this._casting
            ? switchNotice({ kind: 'subtitle-off-time' })
            : OFF_TIME,
        ),
    })
  }
  /** The file gives way: its times, and what was asked of them, are of no
   * other one. */
  private _leaveTimes() {
    this._subtitleRequest++
    this._another.end()
    this._fits.leave()
    this._undoes = 0
  }
  private _askTime = (alignment: object) =>
    this._given.ask('legendas', {
      ...this._who,
      ...this._named(),
      language: this._tastes.subtitleLanguage,
      autosync: true,
      release: this._found!.release,
      alignment,
    })
  private _shown = () => this._listed[this._selectedSubtitles - 1]
  /** What there is to ask about the one on; none when it has its time, or
   * while the only <video> tries another file. */
  private _offTime() {
    if (this._opening) return
    const track = this._shown()
    if (!track || !this._tastes.subtitleAutosync || this._fits.timed(track))
      return
    const others = this._listed
      .filter(
        (it) =>
          it !== track &&
          it.language === track.language &&
          it.match === 'imdb' &&
          !this._fits.isUndone(it) &&
          !signs({ label: it.release }),
      )
      .map((it) => subtitleId(it.url)!)
      .filter(Boolean)
    const { fileLines } = this._found!
    return {
      others,
      picked: Boolean(this._choice),
      known: fileLines ? { fileLines } : {},
    }
  }
  /** Another one of the language takes its place, already in time. */
  private _replaceSubtitle({ subtitle, url, sure }: AnotherFound) {
    const before = this._shown()
    const other = this._listed.find((it) => subtitleId(it.url) === subtitle)
    if (!before || !other) return
    const own = ownTime(other)
    const synced = sure ? (true as const) : undefined
    const after = { ...other, url, raw: own, synced }
    this._retime(other, after, REPLACED, () => {
      this._replaced = { own, before: ownTime(before) }
    })
  }
  /** Whether the one on took the place of another by itself. */
  private _isReplaced() {
    const track = this._shown()
    const { own, before } = this._replaced ?? {}
    return (
      Boolean(track) &&
      own === ownTime(track!) &&
      this._listed.some((it) => ownTime(it) === before)
    )
  }
  /** The same subtitle in another time, between two lines. The one on stays
   * when it does not come. */
  private _retime(
    before: ExternalSubtitle,
    after: ExternalSubtitle,
    told: string,
    then?: () => void,
  ) {
    this._slow?.hold()
    const at = this._listed.indexOf(before)
    const file = this._found
    const request = ++this._subtitleRequest
    let applied = false
    this._player.subtitles(
      after.url,
      (ok, reason) => {
        if (file !== this._found || request !== this._subtitleRequest) return
        if (applied) return this._subtitleLost(at + 1, after, undefined, reason)
        if (!ok) return this._subtitleTrouble(reason)
        applied = true
        this._listed = this._listed.map((it) => (it === before ? after : it))
        then?.()
        this._subtitleApplied(true, at + 1, undefined)
        this._tellSubtitle(told)
      },
      this._choice === undefined && !signs({ label: after.release }),
      true,
      after.language,
    )
  }
  /** Desfazer: the one before it, for as long as this title plays, or the time
   * it came with, also when the file is opened again. */
  undoSubtitle = () => {
    const track = this._shown()
    const before =
      this._isReplaced() &&
      this._listed.findIndex((it) => ownTime(it) === this._replaced!.before) + 1
    if (before) {
      this._replaced = undefined
      // By her own hand: it is not changed again.
      this._applySubtitle(before, true)
      return this._tellSubtitle(BEFORE)
    }
    const own = this._fits.undo(track)
    if (own) this._retime(track!, own, OWN_TIME)
    else this._changed()
  }
  /** Until when the key that undoes does it. */
  private _undoes = 0
  private _undoByKey = () => {
    if (this._undoes > Date.now()) this.undoSubtitle()
  }
  private _tellSubtitle(told: string) {
    const undoes = (told === SYNCED || told === REPLACED) && !this._casting
    const notice =
      told === REPLACED && !undoes
        ? switchNotice({ kind: 'another-subtitle' })
        : told
    this._notify(undoes ? told + BY_KEY : notice)
    this._undoes = undoes ? this._notice : 0
    // A remote would go on saying it.
    const message = this._pick
    setTimeout(() => {
      if (this._pick !== message) return
      this._pick = undefined
      this._changed()
    }, NOTICE_MS)
  }
  private _subtitleTrouble(reason = 'media_error') {
    this._files!.trouble('subtitle', { reason })
  }
  /** It did not load, or its lines do not show. */
  private _subtitleLost(
    value: number,
    track: ExternalSubtitle | undefined,
    choice: ExternalSubtitle | null | undefined,
    reason?: string,
  ) {
    this._subtitleTrouble(reason)
    // One that she chose is not changed for another.
    const automatic = choice === undefined && this._choice === undefined
    if (automatic && track && this._recovery.reject(track.raw ?? track.url))
      return this._subtitle()
    this._subtitleApplied(false, value, choice)
  }
  private _subtitleApplied(
    ok: boolean,
    value: number,
    choice: ExternalSubtitle | null | undefined,
  ) {
    this._subtitleFailed = !ok
    if (ok) {
      this._selectedSubtitles = value
      if (value && this._delay) this._player.delaySubtitles(this._delay)
      if (choice !== undefined) this._choice = choice
      const id = subtitleId(this._shown()?.url ?? '')
      if (id) this._another.begin(id)
      else this._another.end()
    }
    this._changed()
  }
  private _applySubtitle(value: number, explicit = false) {
    this._slow?.hold()
    const track = this._listed[value - 1]
    const mine = this._turn
    const request = ++this._subtitleRequest
    const choice = explicit ? (track ?? null) : undefined
    const watch =
      !explicit &&
      this._choice === undefined &&
      !signs({ label: track?.release })
    this._player.subtitles(
      track?.url,
      (ok, reason) => {
        if (mine !== this._turn || request !== this._subtitleRequest) return
        if (!ok) return this._subtitleLost(value, track, choice, reason)
        this._subtitleApplied(ok, value, choice)
        if (track) void this._fitSubtitle(track, request)
      },
      watch,
      false,
      track?.language,
    )
  }
  subtitles(value: number) {
    if (this._view.at !== 'playing' || !this._listed.length) return
    if (Number.isInteger(value) && value >= 0 && value <= this._listed.length) {
      return this._applySubtitle(value, true)
    }
    this._changed()
  }
  private _settings() {
    return {
      scale: this.subtitleScale ?? appearanceOf(this._tastes).subtitleScale,
      delay: this._delay,
    }
  }
  adjustSubtitle(
    type: 'subtitleScale' | 'subtitleDelay' | 'subtitleReset',
    by?: number,
  ) {
    if (!this._casting || this._view.at !== 'playing') return
    // A command spends the report even if the track has since been turned off.
    if (!this._selectedSubtitles) return this._changed()
    if (type === 'subtitleReset') {
      this.subtitleScale = undefined
      this._setDelay(0)
    } else if (by === 1 || by === -1) {
      if (type === 'subtitleDelay')
        this._setDelay(steppedDelay(this._delay, by))
      else this.subtitleScale = steppedScale(this._settings().scale, by)
    }
    this._changed()
  }
  private _setDelay(delay: number) {
    this._slow?.hold()
    this._delay = delay
    const file = this._found
    if (file)
      this._delays.set(subtitleDelayKey(file.detail.fileId, file.url), delay)
    this._player.delaySubtitles(delay)
  }
  private _subtitleOptions() {
    if (!this._listed.length) return {}
    return {
      subtitles: this._listed.map((_, index) => index + 1),
      subtitleNames: this._listed.map(({ language }) => languageName(language)),
      selectedSubtitles: this._selectedSubtitles,
      ...(this._selectedSubtitles && {
        subtitleSettings: {
          ...this._settings(),
          ...((this._isReplaced() || this._fits.undoes(this._shown())) && {
            synced: true as const,
          }),
          ...(this._isReplaced() && { replaced: true as const }),
        },
      }),
      ...(this._subtitleFailed && {
        pick: 'Não foi possível carregar a legenda.',
      }),
    }
  }
  private _scope() {
    const { film, episodeId } = this._title
    return JSON.stringify([
      this._who.household,
      this._given.profile.person,
      film,
      episodeId,
    ])
  }
  /** Only for a resume in her own languages. */
  private _resumed = () => this._resumeAt > 0 && !this._accepted
  /** A quality she picked is no automatic resume (#4669). */
  private _resumedByItself = () => this._resumed() && !this._held
  private _observed() {
    if (!this._resumed()) return
    return this._given.openings.of(this._scope())
  }
  private _remember({ film, detail }: Found, how: Opened) {
    const file = detail.fileId
    if (film || !file || !/^[a-f0-9]{64}$/.test(file)) return
    this._given.openings.saw(this._scope(), file, how)
  }
  /** How the file opened, for the server's anonymous counts. */
  private _tell(file: Found, asked: number, reason?: string) {
    if (!reason && this._player.confirm)
      return this._player.confirm((failure) =>
        this._outcome(file, asked, failure),
      )
    this._outcome(file, asked, reason)
  }

  private _outcome(file: Found, asked: number, reason?: string) {
    const { provider } = file
    const after = Date.now() - asked
    void this._given.ask('desfecho', {
      provider,
      route: 'debrid',
      context: CONTEXT,
      played: reason === undefined,
      ...(reason === undefined
        ? { firstFrame: after }
        : { reason, failedAfter: after }),
    })
  }

  private async _open() {
    const mine = ++this._turn
    this._answer = undefined
    this._life = new PlaybackLifecycle()
    this._crossed = false
    this._found = undefined
    this._show({ at: 'loading', tried: 0 })
    void this._name(mine)
    const { ask, capabilities } = this._given
    const { episodeId, position } = this._title
    const place = new Place(ask, this._who, {
      ...this._named(),
      ...(episodeId !== undefined && { episodeId }),
    })
    this._place = place
    const progress = this._starts?.stage('progress')
    const [read, opens] = await Promise.all([
      this._read(place, mine).then((read) => (progress?.(), read)),
      capabilities(),
    ])
    if (mine !== this._turn) return
    if (typeof read === 'string') return this._fails({ error: read, tried: 0 })
    this._opens = opens
    this._seen = this._observed()
    this._network = new PlayNetwork(browserStorage())
    this._files = this._listing()
    this._pressed = false
    this._beganAt = performance.now()
    this._slow = new SlowSource({
      read: this._given.readAlignment ?? readAlignment,
      alone: this._slow?.alone,
      holdsTwo: () => this._holdsTwo(),
      spent: () => this._rescues >= CHANGES,
      mayRise: (film) => film !== this._chosen,
      comparable: () => this._comparable(),
      drawnTrack: this._player.drawnTrack,
      caption: () => {
        const track = this._shown()
        return (
          track && {
            url: track.url,
            language: track.language,
            delay: this._delay,
          }
        )
      },
      hers: () => ({ fileId: this._source, quality: this._held?.quality }),
      output: () => outputResolution(this._player.video?.()),
      files: () => this._files!,
      blocked: this._blocked,
      maxResolution: this._tastes.maxResolution,
      now: this.now,
      measures: (now, film) =>
        !this._casting && this._network.almost(now, film),
      takes: (ready, told) => this._takeOver(ready, told),
    })
    // Where the sender stopped is newer than what was saved.
    const begins = position ?? read
    this._proof.begins(begins)
    return this._play(begins)
  }
  /** Nothing of it plays. */
  private _fails(why: NoSource) {
    // Not aired yet: nothing broke, and there was nothing to start.
    if (why.notAired) this._starts?.asks()
    else this._starts?.fails(whyFailed(why))
    this._given.over(why)
  }
  /** Where it was, asked again when no answer came; or why it did not say. */
  private async _read(place: Place, mine: number): Promise<number | string> {
    let why = 'place'
    for (const again of AGAIN_MS) {
      if (again) await wait(again)
      if (mine !== this._turn) break
      const read = await place.read()
      if (typeof read === 'number') {
        this._resumeAt = this._title.position ?? read
        return read
      }
      why = placeRefusal(read.status, read.error)
      if (!passing(read.status)) break
    }
    return why
  }
  /** Its files in their order, from the first. */
  private _listing() {
    const { ask, sources = titleSources } = this._given
    const request = this._request(this._opens)
    if (this._held) return sources(ask, this._heldRequest(this._held, request))
    const voice = this._voice
    if (!voice || voice === this._accepted?.code) return sources(ask, request)
    return sources(ask, {
      ...request,
      audio: voice,
      fallback: voice,
      requestedAudio: voice,
      acceptedAudio: undefined,
      avoidAudio: undefined,
    })
  }
  /** The voice a pick of another quality keeps: hers, or for an episode the one
   * that plays. */
  private _keptVoice() {
    if (this._voice !== undefined) return this._voice
    return this._title.episodeId !== undefined && this._found
      ? this._language()
      : undefined
  }
  /** The files of the quality she picked, without the ones it went through. */
  private _heldRequest(
    { quality, language }: QualityPick,
    request: ReturnType<Viewing['_request']>,
  ) {
    const search = (this._search ??= new QualitySearch())
    const { spent } = this._tried.known()
    const failed = [
      ...new Set([...this._broken, ...spent, ...search.known()]),
    ].filter(Boolean)
    const voice = language ? undefined : this._keptVoice()
    const { listed: sourceDetails, converts } = this._found ?? {}
    const listed = { sourceDetails, originalAudio: converts?.original }
    const held = { quality, voice, failed, search, listed }
    const { acceptedAudio: hers, fallback } = request
    return {
      ...request,
      audio: language || voice || request.audio,
      fallback: voice || fallback,
      acceptedAudio: voice ? undefined : withPicked(language, hers),
      held,
    }
  }
  private _output() {
    return this._casting ? undefined : outputResolution(this._player.video?.())
  }
  private _request(capabilities: object) {
    const { person, playbackProfile: tastes } = this._given.profile
    const play = this._playId ?? playId()
    // Another opening of the title is another play.
    this._playId = undefined
    return {
      ...playRequest({
        household: this._who.household,
        person,
        title: this._title,
        tastes,
        accepted: this._accepted,
        capabilities,
        resumed: this._resumedByItself(),
        play,
      }),
      ...(!this._casting &&
      this._title.episodeId &&
      this._episodeTap !== undefined &&
      !this._held
        ? {
            startupMs: Math.max(0, Math.floor(startClock() - this._episodeTap)),
          }
        : {}),
      restricted: this._blocked,
      memory: this._conversions,
      observed: this._seen,
      // Nobody sees how a Chromecast reads, and its first request is the server's.
      ...(!this._casting && {
        networkSpeed: this._network.speed,
        outputResolution: this._output(),
      }),
      pressed: this._pressed,
      ...this._given.openings.pickOf(this._scope()),
    }
  }
  private _loadingFile(tried: number) {
    this._show({ at: 'loading', tried })
    if (tried) this._starts?.retry()
  }
  /** Whether the files that are not above the quality she picked have one more
   * turn before `opened`, which is: they failed only for now. */
  private _goesBelow(opened: Found) {
    const left = (opened.listed ?? []).filter(
      (detail) =>
        this._slow!.isStale(detail.fileId) ||
        (!this._tried.spent(detail) &&
          (this._search?.mayOpen(detail.fileId) ??
            this._broken.has(detail.fileId ?? ''))),
    )
    return this._slow!.goesBelow(opened, left)
  }
  /** The files from the next one on, until one opens at `position`. */
  private async _play(position: number, original?: string) {
    const mine = ++this._turn
    this._slow!.cancel()
    this._life.replace()
    this._leaveTimes()
    this._found = undefined
    this._abortPick()
    this._pick = undefined
    let below = false
    for (let tried = 0; ; tried++) {
      this._loadingFile(tried)
      const next = await this._ready(tried, mine)
      if (!next || mine !== this._turn) return
      if ('error' in next) return this._offer(next, position)
      if (this._otherVoice(next, original)) {
        this._files!.trouble('source', { reason: 'voice_unavailable' })
        continue
      }
      const buffered = this._starts?.stage('buffering')
      const opened = await this._startFile(next, position, mine)
      if (mine !== this._turn) return
      if (opened && !below && this._goesBelow(opened)) {
        below = true
        continue
      }
      if (opened) {
        this._episodeTap = undefined
        this._useFile(opened, mine)
        this._tellQuality(opened)
        await this._begin()
        return buffered?.()
      }
    }
  }
  /** Whether it is heard in another language than the voice she picked, which
   * the quality she picked after it keeps. */
  private _otherVoice(file: Found, original?: string) {
    const heard = file.film ? file.film.voices.language() : file.audio
    if (original) return !heard || !speaks([heard], original)
    if (!this._held || this._held.language || !this._voice) return false
    return namesLanguage(heard) && !speaks([heard!], this._voice)
  }
  /** Once for each quality that plays for want of the one she picked. */
  private _tellQuality(file: Found) {
    if (!this._held) return
    const height = this._height(file)
    const other = qualityNotice(this._held.quality, height, 'hers')
    if (other && height !== this._told) this._notify(other)
    this._told = height
  }
  /** The title sent again goes on with a search that ended by time. */
  private _keepSearch() {
    const { unfinished } = this._given
    if (!unfinished || !this._held || !this._search?.unfinished) return
    unfinished.search = {
      of: this._scope(),
      held: this._held,
      voice: this._voice,
      accepted: this._accepted,
      search: this._search,
      broken: this._broken,
      tried: this._tried,
      blocked: this._blocked,
      conversions: this._conversions,
    }
  }
  /** Whatever title comes next, the search is no longer kept. */
  private _takeSearch() {
    const { unfinished } = this._given
    const kept = unfinished?.search
    if (unfinished) unfinished.search = undefined
    if (kept?.of !== this._scope()) return
    this._held = kept.held
    this._voice = kept.voice
    this._accepted = kept.accepted
    this._broken = kept.broken
    this._tried = kept.tried
    this._blocked = kept.blocked
    this._conversions = kept.conversions
    this._search = kept.search
    this._search.again()
  }

  private _offer(next: NoSource, position: number) {
    const { asks, notAired: { message = '', last } = {} } = next
    if (!asks && last) {
      this._starts?.asks()
      return this._show({
        at: 'ask',
        asks: { message, languages: [last] },
        last,
      })
    }
    if (!asks) {
      if (this._offerRecordings(next, position)) return
      this._keepSearch()
      return this._fails(next)
    }
    this._starts?.asks()
    // The language she takes goes on from here.
    this._title = { ...this._title, position }
    return this._show({ at: 'ask', asks, retry: this._casting })
  }
  /** Only recordings are left: she picks one, or none plays. */
  private _offerRecordings(
    { recordings = [], tried }: NoSource,
    position: number,
    again?: { why: StartFailure; message: string },
  ) {
    const left = recordings
      .filter(
        (file) =>
          !this._unopened.has(file.next) && !this._blocked.excludes(file),
      )
      .slice(0, MOST_RECORDINGS)
    if (!left.length) return false
    // Nothing plays by itself: what she picks here is another start.
    this._starts?.fails(again?.why ?? 'no-source')
    this._title = { ...this._title, position }
    const message =
      again?.message ??
      recoveryFallback('camera_only', {
        episode: this._title.episodeId !== undefined,
        tried: tried + this._unopened.size,
      })
    const languages = left.map((file) => ({ label: sourceSummary(file) }))
    this._show({ at: 'ask', asks: { message, languages }, recordings: left })
    return true
  }
  /** The recordings she picked that did not open. */
  private readonly _unopened = new Set<number>()
  private async _playRecording(file: SourceDetail, recordings: SourceDetail[]) {
    const mine = ++this._turn
    this._starts?.begin({ trigger: 'file-confirmed' })
    const prepared = this._starts?.stage('preparation')
    this._show({ at: 'loading', tried: 0 })
    const stop = new AbortController()
    const cancel = () => stop.abort()
    this._cancelOpening = cancel
    const gone = () => mine !== this._turn || stop.signal.aborted
    const found = await this._recording(file, stop, gone)
    prepared?.()
    if (this._cancelOpening === cancel) this._cancelOpening = undefined
    if (gone()) return
    const position = this._title.position ?? 0
    if (typeof found === 'string' && NOT_ITS_FAULT.includes(found)) {
      const said =
        found === 'preparing' ? 'ainda está sendo preparada' : 'não respondeu'
      const message = `A Fonte ${file.next} ${said}. Tente de novo ou escolha outra.`
      const why = whyFailed({ error: found, tried: 0 })
      this._offerRecordings({ error: found, recordings, tried: 0 }, position, {
        why,
        message,
      })
      return
    }
    this._unopened.add(file.next)
    if (typeof found === 'object') this._spare = found
    return this._play(position)
  }
  /** The recording she picked, waited for as the files that play by
   * themselves are; or the last word on it. */
  private async _recording(
    file: SourceDetail,
    stop: AbortController,
    gone: () => boolean,
  ) {
    const retryAfter = recordingRetries()
    for (;;) {
      const found = await this._files!.pick(file, undefined, stop, true)
      if (gone() || typeof found !== 'string') return found
      const again = retryAfter(found, this._files!.look?.())
      if (again === undefined) return found
      if (found === 'preparing') {
        await this._waitsToLook(0, {})
        if (gone()) return
        continue
      }
      this._show({ at: 'loading', tried: 0, preparing: undefined })
      await wait(again)
      if (gone()) return
    }
  }
  private _cancelOpening?: () => void
  private _openingFailed?: (reason: string) => void
  private _episodeTap?: number

  private _opensBeside({ resolution }: Partial<SourceDetail>, first: Found) {
    const enough = neededHeight(undefined, this._tastes.maxResolution)
    return mayOpenBeside(resolution, first.detail.resolution, enough)
  }

  private _matchesChallenger(file: Found, first: Found, original?: string) {
    const { resolution = 0 } = file.detail
    if (!this._opensBeside(file.detail, first)) return false
    // A film that stopped goes on below the quality that she picked.
    if (
      this._held &&
      (original
        ? resolution > this._held.quality
        : resolution !== this._held.quality)
    )
      return false
    return !original || (!!file.audio && speaks([file.audio], original))
  }

  /** A hidden direct file at the opening position, or the current one
   * during a stall. The conversion and stall paths share the probe budget. */
  private _challenger(
    first: Found,
    position?: number,
    original?: string,
    fits?: (detail: SourceDetail) => boolean,
  ) {
    const files = this._files!
    const deadline = Date.now() + FIRST_MS
    // Only a film that stopped has a link waiting.
    let link = original ? this._slow?.takeLink() : undefined
    return {
      next: async (stop: AbortController) => {
        if (first.detail.camera || Date.now() >= deadline) return
        if (link) {
          const { found } = link
          link = undefined
          const ready = await found.catch(() => undefined)
          if (stop.signal.aborted) return
          if (ready && this._matchesChallenger(ready, first, original))
            return [ready]
        }
        const file = await files.beside?.(first, stop, fits)
        if (!file) return file
        return this._matchesChallenger(file, first, original) ? [file] : null
      },
      key: (file: Found) => file.detail.fileId ?? file.detail.next!,
      prepare: (file: Found, signal: AbortSignal) =>
        this._probe(
          file,
          position ?? this.now().position,
          signal,
          deadline,
          original ? this.now().duration : undefined,
        ),
      rejected: (_: Found, error: unknown) => {
        files.trouble('source', { reason: errorCode((error as Error).name) })
        return true
      },
      discard: ({ probe }: Prepared) => probe.close(),
    }
  }

  /** Why the file does not play, when it is not of the height it was picked for. The nearest height
   * plays too, but not a file that lies about its own. */
  private _wrongHeight({ detail }: Found) {
    if (this._title.episodeId === undefined || !this._held) return undefined
    const height = detail.resolution ?? this._held.quality
    return this._player.height(height) === height ? undefined : 'source_changed'
  }

  /** When she asked for the episode, if other copies may race its opening. */
  private _raceSince(first: Found) {
    const races =
      this._title.episodeId &&
      !this._held &&
      !first.detail.camera &&
      this._player.promote &&
      this._files!.beside
    return races ? this._episodeTap : undefined
  }

  /** Whether another copy may open beside a film that needs no conversion and
   * says nothing. Not on a Chromecast, which has one decoder and gets no 4K. */
  private _mayRaceSilence(first: Found) {
    return Boolean(
      !this._casting &&
      this._title.episodeId === undefined &&
      !first.film &&
      !this._isChosen(first) &&
      !first.detail.camera &&
      this._player.promote &&
      this._files!.beside &&
      holdsTwo() &&
      this._slow?.holdsTwo,
    )
  }

  /** Whether she picked `file`. By its ID: another link, or its other way to
   * play, makes another object of the same file. */
  private _isChosen(file: Found) {
    const { fileId } = file.detail
    return (
      file === this._chosen ||
      (fileId !== undefined && fileId === this._chosen?.detail.fileId)
    )
  }

  /** What opens beside a film that says nothing: a file as high as the play
   * needs. No link of another is asked for. */
  private _besideSilence(first: Found, position: number, needed: number) {
    const fits = (detail: Partial<SourceDetail>) =>
      isEnough(detail.resolution, needed) &&
      !(detail.fileId && this._broken.has(detail.fileId)) &&
      this._opensBeside(detail, first)
    const { next } = this._challenger(first, position, undefined, fits)
    return async (stop: AbortController) => {
      const files = await next(stop)
      return files?.every(({ detail }) => fits(detail)) === false ? null : files
    }
  }

  /** Tells `attempt` of the data that arrives for the file in the foreground, and
   * gives what stops that. */
  private _hearsArrival({
    progress,
    hold,
  }: Pick<
    ReturnType<typeof playbackAttempt<Found, Prepared, string>>,
    'progress' | 'hold'
  >) {
    const video = this._player.video?.()
    if (!video) return
    const came = () => progress(secondsHeld(video))
    const stopGesture = hearsGesture(video, hold)
    video.addEventListener('progress', came)
    return () => {
      stopGesture()
      video.removeEventListener('progress', came)
    }
  }

  private async _startFile(first: Found, position: number, mine: number) {
    const files = this._files!
    const asked = Date.now()
    let why: string | undefined
    const tap = this._raceSince(first)
    const needed = neededHeight(this._held?.quality, this._tastes.maxResolution)
    const confirms = tap !== undefined && this._player.confirm
    let awaitingMotion = false
    const silent = this._mayRaceSilence(first)
      ? this._besideSilence(first, position, needed)
      : undefined
    let stopHearing: (() => void) | undefined
    const finished = () => {
      stopHearing?.()
      this._cancelOpening = undefined
      this._openingFailed = undefined
    }
    const winner = await new Promise<Found | undefined>((resolve) => {
      const attempt = playbackAttempt<Found, Prepared, string>({
        ...this._challenger(first, position),
        silent,
        episode:
          tap === undefined
            ? undefined
            : {
                elapsed: () => startClock() - tap,
                foreground: first.detail.resolution,
                height: (file) => file.detail.resolution,
                needed,
              },
        won: ({ file, probe, began }) => {
          finished()
          files.take?.(file)
          this._starts?.retry()
          this._player.promote!(probe)
          this._tell(file, began)
          if (!awaitingMotion) return resolve(file)
          this._useFile(file, ++this._turn)
          void this._begin()
        },
        playing: () => {
          finished()
          resolve(first)
        },
      })
      this._cancelOpening = () => {
        attempt.cancel()
        finished()
        resolve(undefined)
      }
      attempt.converting(Boolean(first.film && this._player.promote))
      if (silent) stopHearing = this._hearsArrival(attempt)
      const began = performance.now()
      const converted = first.film && this._starts?.stage('conversion')
      void openAt(this._player, first, position).then((failed) => {
        converted?.()
        if (mine !== this._turn || !this._cancelOpening) return
        const reason = failed || this._wrongHeight(first)
        if (this._slow!.expired(first, reason)) {
          why = reason
          files.trouble('source', { reason: why! })
          attempt.cancel()
          return resolve(undefined)
        }
        this._remember(first, reason ? 'failed' : performance.now() - began)
        if (!reason && confirms) {
          // Let _begin start playback, keeping the probe until frames advance.
          awaitingMotion = true
          attempt.ready(false)
          this._openingFailed = (failure) => {
            void attempt.failed(failure, () => {
              finished()
              this._recover(failure)
            })
          }
          this._player.confirm!((failure) => {
            this._outcome(first, asked, failure)
            if (!failure && mine === this._turn) attempt.ready()
          })
          return resolve(first)
        }
        this._tell(first, asked, reason)
        why = reason
        if (reason) void attempt.failed(reason, () => resolve(undefined))
        else attempt.ready()
      })
    })
    if (mine !== this._turn) return
    if (!awaitingMotion) finished()
    if (winner) return winner
    if (this._slow!.expired(first, why)) {
      const stop = new AbortController()
      this._cancelOpening = () => stop.abort()
      this._spare = await this._slow!.renewed(first, stop)
      if (mine !== this._turn) return
      this._cancelOpening = undefined
      if (this._spare) return
    }
    this._slow!.failed(first, why, Date.now() - asked)
    this._failedFile(first, why)
    return undefined
  }

  /** Whether another copy may be opened now, beside the film that stops. */
  private _mayRescue(first: Found) {
    return (
      this._found === first &&
      this._view.at === 'playing' &&
      !this._pending &&
      // Past the limit, back to one that was better or to one whose turn came.
      (this._rescues < CHANGES || this._opensAlone(first)) &&
      !this._cancelOpening &&
      Boolean(this._slow?.canRescue)
    )
  }

  /** Opens another copy beside `first`, and gives what stops that. */
  private _rescue(first: Found, original: string) {
    this._rescues++
    const attempt = playbackAttempt<Found, Prepared, string>({
      ...this._challenger(first, undefined, original),
      idle: () => {
        this._rescuing = false
        this._cancelOpening = undefined
      },
      won: (ready) => {
        // While the film moves again, the copy waits for its next stop.
        const since = performance.now()
        const looks = () => {
          const now = this.now()
          if (now.playing && !now.buffering) {
            if (performance.now() - since >= RESCUE_WAITS_MS) cancel()
            else holdReading(ready.probe.video(), true)
            return
          }
          clearInterval(waiting)
          this._rescuing = false
          this._cancelOpening = undefined
          this._rescued(first, ready, original)
        }
        copy = ready.probe
        waiting = setInterval(looks, LOOKS_MS)
        looks()
      },
      playing: () => {},
    })
    this._rescuing = true
    let copy: VideoPlayer | undefined
    let waiting: ReturnType<typeof setInterval> | undefined
    const cancel = () => {
      attempt.cancel()
      clearInterval(waiting)
      this._rescuing = false
      copy?.close()
      this._cancelOpening = undefined
    }
    this._cancelOpening = cancel
    void attempt.probe()
    return cancel
  }

  private _opensAlone(film: Found) {
    return this._slow!.opensAlone(film, this._heardIn())
  }

  /** With room for one film, the next file plays once its link is there. */
  private _followsLink(film: Found) {
    const slow = this._slow!
    const voice = this._heardIn()
    if (!slow.hasLink) {
      slow.borrow(film, voice)
      return false
    }
    const told = slow.followsLink(film, voice)
    this._rescues++
    this._failedFile(film, 'media_stalled')
    void this.save()
    this._starts?.retry()
    const { position } = this.now()
    void this._play(position, voice).then(() => {
      if (this._found && this._found.detail.fileId !== film.detail.fileId)
        this._notify(told)
    })
    return true
  }

  /** The copy opened beside a film that stands takes its place. */
  private _rescued(
    first: Found,
    { file, probe, began }: Prepared,
    original: string,
  ) {
    const { playing, position } = this.now()
    const video = probe.video()
    holdReading(video, false)
    if (!resumes(probe.now(), position)) probe.seek(position)
    const reason = video.error
      ? videoFailure(video.error.code)
      : this._slow!.refusal(first, file, probe, original)
    if (reason) this._files!.trouble('source', { reason })
    if (reason || !playing) return probe.close()
    this._slow!.rescued(first, file, original)
    this._failedFile(first, 'media_stalled')
    this._files!.take?.(file)
    this._player.promote!(probe)
    this._tell(file, began)
    this._useFile(file, ++this._turn)
    void this._begin()
  }

  /** The voice a copy must have to take the place of `first`. */
  private _voiceOf(first: Found) {
    return this._title.episodeId === undefined
      ? first.converts.original[0]
      : (this._voice ?? this._language())
  }

  /** Borrow at most three direct copies, just as during conversion startup. */
  private _watchStops(first: Found) {
    this._stopSampling?.()
    this._resetStops = undefined
    const original = this._voiceOf(first)
    if (
      !original ||
      !this._files!.beside ||
      !this._player.promote ||
      first.detail.camera
    )
      return
    let cancel: (() => void) | undefined
    const givesTurn = () =>
      this._found === first &&
      Boolean(this._slow?.givesTurn(first, this._heardIn()))
    const sample = recentStops(
      () => {
        if (!this._mayRescue(first)) return false
        if (this._opensAlone(first)) return this._followsLink(first)
        cancel = this._rescue(first, original)
        return true
      },
      (span) => {
        if (givesTurn()) return span < STOPS_LONG_MS ? Infinity : STOPS_TURN_MS
        return this._slow?.hasLink ? STOPS_LINKED_MS : STOPS_MS
      },
      givesTurn,
    )
    this._resetStops = () => sample(performance.now(), false, true)
    const video = this._player.video?.()
    const unwatch =
      video &&
      watchWaits(video, sample, () => {
        if (cancel && this._cancelOpening === cancel) cancel()
      })
    let from: number | undefined
    let moved = false
    const timer = setInterval(() => {
      if (this._found !== first || this._view.at !== 'playing' || this._pending)
        return
      const now = this.now()
      // One that plays in bits from its start is never seen without a wait.
      from ??= now.position
      const starts = !moved && now.position > from
      if (starts) moved = true
      sample(
        performance.now(),
        now.buffering && !starts,
        !now.playing || !!video?.seeking || document.hidden,
      )
    }, 500)
    this._stopSampling = () => {
      clearInterval(timer)
      unwatch?.()
      this._stopSampling = undefined
    }
  }

  private async _probe(
    file: Found,
    position: number,
    signal: AbortSignal,
    deadline: number,
    duration?: number,
  ) {
    const began = Date.now()
    if (began >= deadline) return
    const probe = videoPlayer().player
    const close = () => probe.close()
    signal.addEventListener('abort', close)
    let prepared = false
    try {
      const reason = await openAt(probe, file, position, deadline - began)
      if (signal.aborted) return
      if (reason) {
        this._files!.trouble('source', { reason })
        this._failedFile(file, reason)
        return
      }
      if (
        duration !== undefined &&
        lastsOther(probe.now().duration, duration || undefined, position)
      ) {
        this._files!.trouble('source', { reason: 'wrong_length' })
        return
      }
      prepared = true
      return { file, probe, began }
    } finally {
      signal.removeEventListener('abort', close)
      if (!prepared && !signal.aborted) close()
    }
  }

  /** Her answer, by the words of the button. */
  choose = (label: string) => {
    const view = this._view
    if (view.at !== 'ask') return
    if (this._answer) return this._answer(label)
    if (view.last) return void this._goOn(view.last, 'play')
    if (view.recordings) {
      const file = view.recordings.find((d) => sourceSummary(d) === label)
      return void (file && this._playRecording(file, view.recordings))
    }
    this._episodeTap = startClock()
    this._starts?.begin({ trigger: 'play' })
    this._pressed = true
    this._search = undefined
    if (view.retry && label === RETRY) {
      this._broken.clear()
      this._blocked.clear()
      this._tried.clear()
      this._conversions = conversionMemory()
    } else {
      this._accepted = view.asks.languages.find((each) => each.label === label)
      this._voice = this._accepted?.code
    }
    void this._open()
  }
  private async _nextFile(slower = true) {
    const stop = new AbortController()
    const cancel = () => stop.abort()
    this._cancelOpening = cancel
    const next = await this._slow!.next(stop, slower)
    if (this._cancelOpening === cancel) this._cancelOpening = undefined
    if (!stop.signal.aborted) return next
  }

  private _fileStage(tried: number, asked: number) {
    // The first answer includes both the list and its file.
    return this._starts?.stage(tried || asked ? 'preparation' : 'list')
  }

  /** The next file, waited for while the debrid downloads it (#4669); none when
   * something else is on by then. */
  private async _ready(tried: number, mine: number) {
    const looks = new Looks()
    for (let asked = 0; ; asked++) {
      const answered = this._fileStage(tried, asked)
      looks.asks()
      const next = this._spare ?? (await this._nextFile())
      answered?.()
      if (!next || mine !== this._turn) return
      this._spare = undefined
      const look = lookAt(looks, next)
      if (!look) return next
      if (!(await this._waitForPreparation(tried, look, mine))) return
      if (mine !== this._turn) return
    }
  }
  /** Time the preparation separately from the time she takes to answer. */
  private async _waitForPreparation(
    tried: number,
    look: Preparing,
    mine: number,
  ) {
    if (look.unknown && !(await this._askOf(look, mine))) return false
    const prepared = this._starts?.stage('preparation')
    await this._waitsToLook(tried, look)
    prepared?.()
    return true
  }
  /** At once after her answer. */
  private async _waitsToLook(tried: number, { unknown }: Preparing) {
    const preparing = this._title.episodeId === undefined ? 'film' : 'episode'
    this._show({ at: 'loading', tried, preparing })
    if (!unknown) await wait(LOOK_MS)
  }
  private _answer?: (label: string) => void
  /** Whether what opens now is what she pressed for: a title sent to this TV is, and
   * an episode that the count starts is not. */
  private _pressed = true
  /** Nobody can tell how the download goes: she waits again, or asks for what comes
   * after it, in any language that may play. Whether she did, and nothing else is
   * on. */
  private async _askOf({ fileId }: Preparing, mine: number) {
    const { again, next } = PREPARATION_CHOICES
    const languages = [again, next].map((label) => ({ label }))
    const answered = new Promise<string>((resolve) => {
      this._answer = resolve
    })
    this._show({
      at: 'ask',
      asks: { message: UNKNOWN_PREPARATION, languages },
    })
    this._starts?.asks()
    const label = await answered
    this._answer = undefined
    if (mine !== this._turn) return false
    this._episodeTap = startClock()
    this._starts?.begin({ trigger: 'play' })
    this._files!.again?.(label === next ? fileId : undefined)
    return true
  }
  private _resumePlay() {
    return this._life.resume(
      () => this._player.play(),
      () => this._player.pause(),
    )
  }
  private async _begin() {
    const mine = this._turn
    const result = await this._resumePlay()
    if (!result || mine !== this._turn) return
    const sounds = result.paused || result.answer
    if (sounds === 'media_error') return this._stopped(sounds)
    if (sounds) this._pictured()
    const camera = this._found!.detail.camera
    this._show(
      sounds !== false
        ? { at: 'playing', ...(camera && { camera }) }
        : { at: 'sound' },
    )
  }

  private _heard(event: PlayerEvent) {
    if (this._opening) {
      if (typeof event === 'object') this._failure = event.failed
      return
    }
    if (!this._found || this._view.at === 'loading') return
    this._playingEvent(event)
  }

  private _playingEvent(event: PlayerEvent) {
    if (event === 'seeked') {
      if (this._life.settle(this.now().position, (at) => this._player.seek(at)))
        this._changed()
      return
    }
    if (event === 'changed') {
      // The other language may not have come, and the one before is back.
      if (this._spoken !== this._language()) this._subtitle()
      this._changed()
    } else if (event !== 'ended') void this._stopped(event.failed)
    else if (this._view.at !== 'next') this._finish()
  }
  /** It played, and then the file failed: the next one goes on from there. */
  private _stopped(reason = 'media_error') {
    this._files!.trouble('file_stopped', { reason })
    this._remember(this._found!, 'broke')
    if (this._openingFailed) return this._openingFailed(reason)
    if (reason === 'media_silent') {
      // Keep a manual choice or the last available picture (#4599).
      const hers = this._chosen === this._found || this._found!.detail.camera
      if (hers || this._pending || this._cancelOpening) return
      return this._replaceSilent(this._turn)
    }
    const beside = this._rescuing
    this._cancelOpening?.()
    // The one that got ready beside it may be what broke it: it opens again.
    const film = this._found!
    const ready = this._slow!.broke(film, reason, beside)
    if (ready === 'again') this._spare = film
    else if (ready) {
      this._failedFile(film, reason)
      void this.save()
      return this._takeOver(ready.ready, ready.told, true)
    }
    this._recover(reason)
  }
  private async _replaceSilent(mine: number) {
    // Without sound the picture still moves, and one that was slow stops.
    const next = await this._nextFile(false)
    if (!next || 'error' in next || mine !== this._turn) return
    if (this._pending || this._view.at !== 'playing') return
    this._spare = next
    this._recover('media_silent')
  }
  private _delivery(file: Found | undefined, deliveryResult: DeliveryResult) {
    const report = deliveryOutcome(
      file?.deliveryAttempt,
      deliveryResult,
      file?.film ? 'conversion' : 'direct',
    )
    if (report) void this._given.ask('desfecho', report)
  }
  private _failedFile(file: Found, reason?: string) {
    if (lostMedia(reason))
      this._delivery(file, reason === 'media_stalled' ? 'stalled' : 'failed')
    const { detail } = file
    this._tried.failed(detail, reason)
    if (!detail.fileId) return
    this._broken.add(detail.fileId)
    this._search?.had(detail.fileId, lostMedia(reason))
  }
  private _recover(reason: string) {
    this._failedFile(this._found!, reason)
    if (this._held && this._relists) this._files = this._listing()
    if (this._found === this._chosen) this._files!.resumePick?.(this._found!)
    this._relists = false
    const { position } = this.now()
    this._proof.spoil()
    void this.save()
    this._opening = undefined
    this._starts?.retry()
    const original =
      reason === 'media_stalled' || reason === 'media_first_frame'
        ? this._title.episodeId !== undefined
          ? (this._voice ?? this._language())
          : this._found!.converts.original[0]
        : undefined
    void this._play(position, original)
  }
  private _next() {
    const episode = this._found?.nextEpisode
    return episode?.season && episode.number ? episode : undefined
  }
  private _finish() {
    this._delivery(this._found, 'completed')
    this._slow?.end()
    this._cancelOpening?.()
    this._life.finish()
    const episode = this._next()
    if (episode) return this._offerNext(episode)
    const withheld = this._found!.stillToAir
    if (!withheld) return this._given.over()
    void this.save()
    void this._decide(withheld)
  }
  /** Whether the episode withheld as this one opened airs today by now
   * (#4691). Unless she went back into this one meanwhile. */
  private async _decide(withheld: string) {
    const mine = this._turn
    const answer = await this._files!.atTheEnd(AIRED_WAIT_MS)
    const ended = this._view.at === 'playing' && this._life.hasEnded
    if (mine !== this._turn || !ended) return
    this._found!.nextEpisode = airedByNow(withheld, answer)
    const episode = this._next()
    if (episode) this._offerNext(episode)
    else this._given.over()
  }
  private _offerNext(episode: Episode) {
    void this.save()
    // It jumps no episode by itself.
    const { autoplay } = this._tastes
    const counts = autoplay && !episode.missing
    this._show({ at: 'next', episode, ...(counts && { seconds: COUNTDOWN }) })
    if (!counts) return
    this._countdown = setInterval(() => this._count(), 1000)
    if (episode.airDate) return
    // Nobody knew its day as this one opened (#4413): the count stops when
    // the site by now says that it is still to air.
    const mine = this._turn
    void this._files!.atTheEnd().then((answer) => {
      if (answer?.stillToAir === episode.episode && mine === this._turn)
        this.cancel()
    })
  }
  private _count() {
    const view = this._view
    if (view.at !== 'next' || view.seconds === undefined) this._stopCount()
    else if (view.seconds > 1)
      this._show({ ...view, seconds: view.seconds - 1 })
    else this._advance('countdown-ended')
  }
  private _stopCount() {
    clearInterval(this._countdown)
    this._countdown = undefined
  }
  private async _goOn(
    { episode, season, number, code }: Episode,
    trigger: StartTrigger,
  ) {
    this._episodeTap = startClock()
    this._starts?.begin({ trigger })
    this._pressed = trigger !== 'countdown-ended'
    this._stopCount()
    this._cancelOpening?.()
    this._slow!.end()
    this._spare = this._chosen = this._source = undefined
    this._held = this._told = this._voice = this._search = undefined
    this._broken.clear()
    this._leaveTimes()
    // What she undid, was told or had no time for is of the episode that ends.
    this._fits = new SubtitleFits()
    this._another = this._watchesTime()
    this._replaced = undefined
    const mine = ++this._turn
    this._life.replace()
    this._player.pause()
    const saved = this.save()
    this._opening = undefined
    this._show({ at: 'loading', tried: 0 })
    await saved
    if (mine !== this._turn) return
    this._title = {
      film: this._title.film,
      episodeId: episode,
      season: season!,
      episode: number!,
    }
    if (this._called) this._called = { title: this._called.title, code }
    this._blocked.clear()
    this._conversions = conversionMemory()
    this._jumpedAt = -Infinity
    this._tried.clear()
    this._unopened.clear()
    this._accepted = undefined
    this._choice = undefined
    this.subtitleScale = undefined
    this._delay = 0
    this._delays.clear()
    this._view = { at: 'loading', tried: 0 }
    this._rescues = 0
    this._given.advanced(this._title)
    return this._open()
  }

  play = () => {
    this._life.intend(true)
    if (this._opening) {
      this._opening.playing = true
      return this._changed()
    }
    if (this._view.at === 'next') this.next()
    else if (this._found) void this._begin()
  }
  pause = () => {
    if (this._view.at !== 'playing') return
    if (!this._opening) this._cancelOpening?.()
    this._slow?.hold(true)
    this._resetStops?.()
    this._life.intend(false)
    if (this._opening) {
      this._opening.playing = false
      this._changed()
    }
    this._player.pause()
    void this.save()
  }
  private _advance(trigger: StartTrigger) {
    const episode = this._next()
    if (episode) void this._goOn(episode, trigger)
  }
  next = () => {
    const view = this._view
    const counts = view.at === 'next' && view.seconds !== undefined
    this._advance(counts ? 'wait-skipped' : 'play')
  }
  private _pickClock?: ReturnType<typeof pickClock>
  private _abortPick() {
    this._pickClock?.end()
    this._pending?.abort()
    this._pending = undefined
    // It did not fail: she left it.
    if (this._trying) this._broken.delete(this._trying)
    this._trying = undefined
  }
  /** Stops the count; the episode is still offered. */
  cancel = () => {
    if (this._pending?.picks && this._view.at === 'playing') {
      this._abortPick()
      this._search = undefined
      return void this._finishSwitch(undefined, 'Troca cancelada.')
    }
    this._stopCount()
    if (this._view.at === 'next')
      this._show({ at: 'next', episode: this._view.episode })
  }
  seek(position: number) {
    if (this._view.at !== 'playing') return
    if (!this._opening) this._cancelOpening?.()
    this._slow?.hold(true)
    this._resetStops?.()
    const { position: from, duration } = this.now()
    const to = this._life.seek(position, duration)
    this._jumpedAt = performance.now()
    this._proof.jumps(to - from)
    if (this._opening) this._opening.position = to
    else this._player.seek(to)
    clearTimeout(this._settling)
    this._settling = setTimeout(() => void this.save(), SETTLES_MS)
    this._changed()
  }
  private _options() {
    const file = this._found!
    return castSources(
      file,
      this._tastes,
      this._playingHeight(),
      this._blocked,
      this._tried,
      this._asked(),
    )
  }
  /** The language she asks for: the voice she picked, else the profile's. */
  private _asked() {
    const { original } = this._found!.converts
    const wanted = this._voice ?? this._tastes.preferredAudioLanguage
    const known = wanted && (wanted !== 'original' || original.length)
    return { languages: known ? [wanted] : [], original }
  }
  /** The language an episode goes on in, once she picks a quality. */
  private _dialogue(language: string | undefined, spoken: string | undefined) {
    if (this._title.episodeId === undefined) return undefined
    return (
      language ?? this._voice ?? (namesLanguage(spoken) ? spoken : undefined)
    )
  }

  /** `left`: the files that may take over once she picks a quality, all in one
   * language before the next. When nobody knows which language is hers, the
   * voice that plays stays. */
  private _qualityTiers(
    { quality, language }: QualityPick,
    left: SourceDetail[],
  ) {
    const { languages, original } = this._asked()
    const spoken = this._language()
    const dialogue = this._dialogue(language, spoken)
    const picked = dialogue || language
    const marked = picked ? [picked] : languages
    const kept = marked.length || !namesLanguage(spoken) ? marked : [spoken!]
    const only =
      Boolean(dialogue) ||
      (!language && (!languages.length || this._voice !== undefined))
    const hers = ([] as string[]).concat(
      ...kept.map((tag) => (tag === 'original' ? original : tag)),
    )
    const aimOf = (detail: SourceDetail) =>
      hers.find((tag) => speaks(detail.audio, tag)) ??
      (only || namesNone(detail) ? hers[0] : undefined)
    const mayPlay = (detail: SourceDetail) =>
      !hers.length ||
      hers.some((tag) => speaks(detail.audio, tag)) ||
      namesNone(detail) ||
      (!only && acceptsAudio(this._tastes, detail.audio ?? [], original))
    const film = this._found!
    const playing = { ...playingNow(film), resolution: this._playingHeight() }
    const asked = { picked: quality, languages: kept, original }
    const tiers = fallbackTiers(
      left.filter(
        (detail) =>
          detail.resolution &&
          replacesFilm(asked, detail, playing) &&
          mayPlay(detail) &&
          (detail.resolution === quality ||
            mayStandIn(
              detail,
              language ?? this._voice ?? this._tastes.preferredAudioLanguage,
              original,
            )),
      ),
      asked,
    )
    return { tiers, aimOf }
  }

  select(kind: 'quality' | 'source', value: number) {
    if (!this._casting || !this._found) return
    const options = this._options()
    if (options.report[kind] === value)
      return this._keepFilm(
        kind === 'quality'
          ? { quality: value, language: options.marks.get(value) }
          : undefined,
      )
    if (!value) return
    if (kind === 'source')
      return this._switchFile([
        options.choices.filter((detail) => detail.next === value),
      ])
    return this._selectQuality(value, options)
  }
  /** What plays already ends the pick of another, and is what she picked. */
  private _keepFilm(picked?: QualityPick) {
    if (this._pending?.picks) this.cancel()
    if (!picked) this._chosen = this._found
    this._slow?.cancel()
    this._hold(this._found!, undefined, picked)
  }
  private _selectQuality(
    value: number,
    options: ReturnType<Viewing['_options']>,
  ) {
    const left = options.choices.filter(
      (detail) =>
        !detail.camera &&
        !sameFile(this._found!, detail) &&
        !this._tried.spent(detail),
    )
    // The row alone asks for it, whatever voice she picked before.
    const picked = { quality: value, language: options.marks.get(value) }
    if (!left.some(({ resolution }) => resolution === value)) return
    const { tiers, aimOf } = this._searchTiers(picked, left)
    // Nothing keeps the voice: the film stays, and it is said.
    if (!tiers.length)
      return this._notify(this._refused('voice_unavailable', '', value))
    return this._switchFile(tiers, { picked, aimOf })
  }

  /** `_qualityTiers`, from where the last try of the same pick ended by time:
   * the files that had no turn, and then the ones that may open by now. */
  private _searchTiers(picked: QualityPick, left: SourceDetail[]) {
    const of = JSON.stringify([picked.quality, picked.language, this._voice])
    const last = this._search
    if (last?.unfinished && last.of === of) {
      last.again()
      const had = new Set(last.known())
      const back = new Set(last.back())
      const among = (files: (id: string) => boolean) =>
        this._qualityTiers(
          picked,
          left.filter(({ fileId = '' }) => files(fileId)),
        )
      const { tiers, aimOf } = among((id) => !had.has(id))
      const all = tiers.concat(among((id) => back.has(id)).tiers)
      if (all.length) return { tiers: all, aimOf }
    }
    this._search = new QualitySearch(of)
    return this._qualityTiers(picked, left)
  }

  private _mismatch(file: Found, wanted?: string, quality?: number) {
    if (quality && file.detail.resolution !== quality) return 'source_changed'
    if (!wanted) return
    const heard = file.film
      ? file.film.voices.language()
      : file.detail.assumedAudio
        ? ''
        : file.audio
    if (!heard || !speaks([heard], wanted)) return 'voice_unavailable'
  }

  private async _tryChoice(
    detail: SourceDetail,
    current: () => boolean,
    {
      language,
      wanted,
      quality,
      pressed,
    }: {
      language?: string
      wanted?: string
      quality?: number
      pressed?: boolean
    },
  ) {
    this._failure = undefined
    const file = await this._files!.pick(
      detail,
      language,
      this._pending!,
      pressed,
    )
    if (!current()) return
    this._pending!.waiting = false
    if (typeof file !== 'object') return file
    // It is there: opening it is in her minute.
    this._pickClock?.go()
    const id = file.detail.fileId ?? ''
    this._trying = this._broken.has(id) ? undefined : id
    const opened = await this._openWays(file, current, {
      language,
      wanted,
      quality,
    })
    if (current()) this._trying = undefined
    return opened
  }

  /** `file` as it came. One of a quality she picked has its other way too, in
   * the same turn, before the next file. Each has its whole time (#4669). */
  private async _openWays(
    file: Found,
    current: () => boolean,
    {
      language,
      wanted,
      quality,
    }: { language?: string; wanted?: string; quality?: number },
  ) {
    const { besidesThis } = this._files!
    let way = file
    for (let turn = 0; turn < 3; turn++) {
      const opened = await this._openChoice(way, wanted, quality)
      if (opened || this._failure === 'source_changed' || !current())
        return opened
      if (!hasAnotherWay(way, turn, quality)) return
      const other = await besidesThis?.(way, language, this._pending!)
      if (!current()) return
      if (typeof other !== 'object') return other
      way = other
    }
  }

  private async _openChoice(file: Found, wanted?: string, quality?: number) {
    const reason = this._mismatch(file, wanted, quality)
    if (reason) {
      this._files!.trouble('source', { reason })
      return reason === 'voice_unavailable' ? reason : undefined
    }
    // A single video element serves all candidates. Keep the last good
    // position for the sender and progress writes until one takes over.
    if (!this._opening) {
      this._filmHeight = this._playingHeight()
      this._opening = { ...this.now() }
      this._life.intend(this._opening.playing)
      this._turn++
    }
    // Until it opens: the time of the pick may end with this one.
    const id = file.detail.fileId ?? ''
    this._broken.add(id)
    if (!(await this._replace(file, this._turn, quality))) return
    this._broken.delete(id)
    return (this._chosen = file)
  }

  private async _resolvePick(
    current: () => boolean,
    queues: SourceDetail[][],
    pick: (detail: SourceDetail) => Promise<PickResult>,
  ): Promise<{ result: PickResult; over?: boolean }> {
    let asked: PickResult
    for (const [at, queue] of queues.entries()) {
      const { result, over } = await this._resolveQueue(current, queue, pick)
      // Why none of what she asked for opened.
      if (at === 0) asked = result
      if (over || typeof result === 'object' || !current())
        return { result, over }
    }
    return { result: asked }
  }
  /** One of `queue`; `over` when no other file may be tried. */
  private async _resolveQueue(
    current: () => boolean,
    queue: SourceDetail[],
    pick: (detail: SourceDetail) => Promise<PickResult>,
  ): Promise<{ result: PickResult; over?: boolean }> {
    const retry = new PickRecovery(this._pending!.signal, this._blocked)
    let result: PickResult = 'voice_unavailable'
    const recheck = () =>
      retry.recheck(() => {
        this._pending!.waiting = true
        const over = this.now().playing ? 'playing' : 'paused'
        this._notify(preparingNote(over, this._title.episodeId !== undefined))
      })
    const waitsFor = async (detail: SourceDetail, reason?: string) =>
      retry.holds(detail, reason) && (await recheck()) !== undefined
    const lookAt = this._looksAt()
    while (current()) {
      const detail = queue.shift() ?? (await recheck())
      if (!detail || !current()) return { result }
      // The time of the pick may end with this one.
      this._hadTurn(detail, true)
      result = await pick(detail)
      if (!current() || typeof result === 'object') return { result }
      const { look, ...said } = lookAt(detail, result)
      result = said.result
      const ends = this._endsPick(detail, result, retry, look)
      if (ends) return ends
      if (await waitsFor(detail, result)) queue.unshift(detail)
    }
    return { result, over: true }
  }

  /** What each look of a pick says of the download that it waits for: one that got no
   * answer says nothing of it, and the wait goes on. */
  private _looksAt() {
    const looks = new Looks()
    let waited: string | undefined
    return (
      { fileId }: SourceDetail,
      result: Exclude<PickResult, Found>,
    ): { result: Exclude<PickResult, Found>; look?: Preparing } => {
      const said =
        result === 'preparing'
          ? (this._files!.look?.() ?? { unsure: true as const })
          : undefined
      const lost = fileId === waited && isPassing(result ?? '')
      const look = looks.after(said, lost)
      waited = look && fileId
      return look ? { result: 'preparing', look } : { result }
    }
  }

  /** What the pick comes to when no other file has its turn after this one. */
  private _endsPick(
    detail: SourceDetail,
    result: Exclude<PickResult, Found>,
    retry: PickRecovery,
    look?: Preparing,
  ): { result: PickResult; over: true } | undefined {
    this._failedPick(detail, result)
    // Only what the debrid says it downloads is left out of her minute.
    if (look && !look.unsure && !look.unknown) this._pickClock?.hold()
    else this._pickClock?.go()
    // Nobody can tell: the film goes on, and she picks again, or another.
    if (look?.unknown) return { result: 'preparing_unknown', over: true }
    if (!retry.refused(detail, result)) return { result, over: true }
    if (result === 'file_restricted') this._invalidateChoices()
    return undefined
  }
  /** With no word of the server, the player may have one. */
  private _failedPick(detail: SourceDetail, said?: string) {
    const lost = !said && lostMedia(this._failure)
    if (!lost) this._tried.failed(detail, said)
    // One that the debrid downloads is waited for, and has its turn after that.
    if (said === 'preparing') this._search?.waits(detail.fileId)
    else this._hadTurn(detail, said ? passes(said) : lost)
  }
  private _hadTurn({ fileId = '' }: SourceDetail, passing: boolean) {
    this._search?.had(fileId, passing)
  }
  private _searchEnds(byTime: boolean) {
    if (this._search) this._search.unfinished = byTime
  }

  /** Another pick takes the place of the one under way: a file of that one
   * that opens late takes no place. */
  private _mayPick() {
    if (this._view.at !== 'playing') return false
    if (!this._pending) return true
    if (!this._pending.picks) return false
    this._abortPick()
    if (this._opening) this._turn++
    return true
  }

  /** `tiers`: the files that may take over, each whole before the next. */
  private async _switchFile(
    tiers: SourceDetail[][],
    {
      picked,
      voice,
      // An explicit source can change what is heard.
      aimOf = () => this._language(),
    }: {
      picked?: QualityPick
      voice?: VoicePick
      aimOf?: (detail: SourceDetail) => string | undefined
    } = {},
  ) {
    const first = tiers[0]?.[0]
    if (!first || !this._mayPick()) return
    this._starts?.change()
    this._slow?.end()
    this._cancelOpening?.()
    const attempt = Object.assign(new AbortController(), {
      picks: true as const,
    })
    this._pending = attempt
    const failed = this._announceSwitch(first, picked?.quality, voice)
    const current = () =>
      attempt === this._pending && this._view.at === 'playing'
    let covered: SourceDetail | undefined
    this._pickClock?.end()
    const clock = pickClock(PICK_LIMIT_MS, () => {
      if (!current()) return
      this._files!.cutShort?.()
      attempt.abort()
      this._searchEnds(true)
      this._files!.trouble('source', { reason: 'no_answer' })
      void this._finishSwitch(
        this._pending?.waiting ? 'preparing' : undefined,
        failed,
        picked,
      )
    })
    this._pickClock = clock
    const { result: next, over = false } = await this._resolvePick(
      current,
      tiers.map((files) =>
        pickQueue(files, this._blocked, voice && picksVoice(voice)),
      ),
      (detail) => {
        const language = aimOf(detail)
        covered ??= detail
        return this._tryChoice(detail, current, {
          language,
          // A voice or quality pick must confirm the language before it takes
          // the place of the picture.
          wanted: voice || picked ? knownBase(language) : undefined,
          quality: picked && detail.resolution,
          // The ones it goes on to by itself are none that she pressed for.
          pressed: covered === detail,
        })
      },
    )
    clock.end()
    if (!current()) return
    this._searchEnds(over)
    if (typeof next === 'object') this._hold(next, voice, picked)
    return this._finishSwitch(next, failed, picked)
  }

  /** The quality she picked is the one that opened (#3916), and a source of her
   * own ends it. */
  private _hold(file: Found, voice?: VoicePick, picked?: QualityPick) {
    const { resolution } = file.detail
    this._source = picked || voice ? undefined : file.detail.fileId
    this._slow?.picked(file.detail.fileId)
    if (picked)
      this._held = { ...picked, quality: resolution ?? picked.quality }
    // A source of her own says what is heard too.
    else {
      this._holdVoice(voice)
      if (!voice) this._held = undefined
    }
    this._told = this._held?.quality
    this._search = undefined
    this._relists = true
  }

  /** The voice she picked is what she asks for from now on. */
  private _holdVoice(voice?: VoicePick) {
    this._voice = voice && picksVoice(voice)
    if (this._held) this._held = { quality: this._held.quality }
  }

  private _refused(
    reason: string | undefined,
    failed: string,
    quality?: number,
  ) {
    if (reason === 'preparing_unknown')
      return `${UNKNOWN_PREPARATION} ${failed}`
    if (reason === 'no_source' || reason === 'file_stalled')
      return 'Esta fonte não está disponível. Escolha outra.'
    if (reason && reason !== 'voice_unavailable')
      return (
        this._given.readMessages().shared[reason] ?? recoveryFallback(reason)
      )
    return quality && reason
      ? 'Não dá para manter a voz atual em ' + resolutionLabel(quality) + '.'
      : failed
  }

  /** Show the pending choice and prepare the message if it fails. */
  private _announceSwitch(
    first: SourceDetail,
    quality?: number,
    voice?: VoicePick,
  ) {
    // A pick of another kind ends the search for a quality.
    if (!quality) this._search = undefined
    const label = quality
      ? 'qualidade ' + resolutionLabel(quality)
      : 'Fonte ' + first.next
    this._subtitleFailed = false
    this._pick = 'Mudando para ' + (voice ? voice.name : 'a ' + label) + '…'
    this._changed()
    const why = voice
      ? 'Não foi possível mudar para ' + voice.name + '.'
      : 'A ' + label + ' não abriu.'
    return why + ' Continua na Fonte ' + this._found!.detail.next + '.'
  }

  /** The picture of the file on now came. */
  private _pictured() {
    const file = this._found!
    this._tried.shown(file.detail, this._height(file))
  }

  private _playingHeight() {
    return this._opening ? this._filmHeight : this._height(this._found!)
  }
  private _height(file: Found) {
    const { resolution } = file.detail
    return this._player.height(resolution) || resolution
  }

  private async _finishSwitch(
    result: PickResult,
    failed: string,
    picked?: QualityPick,
  ) {
    const quality = picked?.quality
    const next = typeof result === 'object'
    if (!next && !this._opening) {
      this._pending = undefined
      return this._notify(this._refused(result, failed, quality))
    }
    const file = next ? result : this._found!
    const turn = ++this._turn
    this._pending = new AbortController()
    const restored = next || (await this._replace(file, turn))
    if (turn !== this._turn) return
    this._pending = undefined
    if (!restored) return this._lost(picked)
    this._opening = undefined
    this._useFile(file, turn)
    this._pictured()
    this._pick = next ? this._switched(file, quality) : failed
    this._show({ at: 'playing', camera: file.detail.camera })
  }

  private _switched({ detail }: Found, quality?: number) {
    if (!quality) return 'Tocando na Fonte ' + detail.next + '.'
    return (
      qualityNotice(quality, detail.resolution, 'hers') ??
      'Tocando em ' + resolutionLabel(quality) + '.'
    )
  }

  /** The film did not come back after the pick failed: from its place, what is
   * left of the quality she asked for, and then the ones below. */
  private _lost(picked?: QualityPick) {
    if (picked) {
      this._source = undefined
      this._slow?.picked()
      this._held = picked
      this._told = undefined
      this._relists = true
    }
    return this._stopped(this._failure)
  }

  private _useFile(file: Found, turn: number) {
    if (file === this._found && this._listed.length) return this._subtitle()
    this._invalidateChoices()
    this._leaveTimes()
    this._found = file
    this._delay =
      this._delays.get(subtitleDelayKey(file.detail.fileId, file.url)) ?? 0
    this._watchStops(file)
    const { camera, fileId } = file.detail
    const { openings } = this._given
    if (!camera) openings.unpicked(this._scope())
    else if (fileId) openings.picked(this._scope(), fileId)
    this._recovery = new SubtitleRecovery()
    this._listed = []
    this._selectedSubtitles = 0
    this._subtitleFailed = false
    this._spoken = this._language()
    void this._subtitles(file, turn)
  }

  private _hasQuality(file: Found, quality: number) {
    return this._title.episodeId === undefined
      ? matchesQuality(quality, this._height(file))
      : this._player.height(quality) === quality
  }

  private async _replace(file: Found, turn: number, quality?: number) {
    this._life.replace()
    const player = this._player
    const opening = this._opening!
    const { position } = opening
    const asked = Date.now()
    this._failure = undefined
    const failure = await player.open(
      file.url,
      position,
      file.film,
      file === this._found ? undefined : PICK_FILE_LIMIT_MS,
    )
    if (turn !== this._turn) return false
    this._failure ||= failure
    if (quality && !this._hasQuality(file, quality))
      this._failure ||= 'source_changed'
    const reason = await this._resume(opening, position)
    if (turn !== this._turn) return false
    return this._reportSwitch(file, asked, this._failure || reason)
  }

  private async _resume(opening: Playing, position: number) {
    if (this._failure) return
    const player = this._player
    const resume = () => {
      if (position !== opening.position)
        player.seek(this._life.seek(opening.position, opening.duration))
      position = opening.position
      return resumes(player.now(), position)
    }
    if (!resume()) return 'media_seek'
    const result = await this._resumePlay()
    if (!result) return
    if (!result.paused && result.answer !== true) return 'media_error'
    if (opening === this._opening && position !== opening.position && !resume())
      return 'media_seek'
  }

  private _reportSwitch(file: Found, asked: number, reason?: string) {
    this._tell(file, asked, reason)
    if (reason) this._files!.trouble('source', { reason })
    this._failure = reason
    return !reason
  }

  /** Another language, by its number in the report. */
  hear(value: number) {
    if (this._view.at !== 'playing') return
    if (!this._casting) {
      this._starts?.change()
      this._found!.film?.voices.hear(value - 1)
      return this._heard('changed')
    }
    this._castVoice(value)
  }
  private _castVoice(value: number) {
    if (!this._found) return
    const previous = this._found
    const row = this._options().voices[value - 1]
    if (this._pending || row?.selected) return
    if (!row) {
      this._pick = 'Esta voz não está disponível.'
      return this._changed()
    }
    const other = () =>
      void this._switchFile([row.choices], {
        voice: row,
        aimOf: () => row.language,
      })
    const { name, tracks } = row
    const voices = previous.film?.voices
    if (!tracks.length || !voices) return other()
    const mine = this._turn
    this._pending = new AbortController()
    this._starts?.change()
    this._pick = `Mudando para ${name}…`
    this._changed()
    const applied = (ok: boolean) => {
      if (mine !== this._turn) return
      if (!ok && tracks.length) return voices.hear(tracks.shift()!, applied)
      this._pending = undefined
      if (!ok && row.choices.length) return other()
      if (ok) this._holdVoice(row)
      this._pick = ok
        ? undefined
        : `Não foi possível mudar para ${name}. Continua na voz anterior.`
      this._heard('changed')
    }
    applied(false)
  }
  private _choices() {
    if (this._casting) return this._options().report
    const voices = this._found!.film?.voices
    return voices && voices.names.length > 1
      ? {
          audio: voices.names.map((_, index) => index + 1),
          audioNames: voices.names,
          selectedAudio: voices.on() + 1,
        }
      : {}
  }
  private _toggle = () => (this.now().playing ? this.pause() : this.play())
  private _back = () => this.seek(this.now().position - STEP_MS)
  private _forth = () => this.seek(this.now().position + STEP_MS)
  private readonly _keys: Partial<Record<TvKey, () => void>> = {
    ok: this._toggle,
    playpause: this._toggle,
    play: this.play,
    pause: this.pause,
    next: this.next,
    left: this._back,
    rewind: this._back,
    right: this._forth,
    forward: this._forth,
    down: this._undoByKey,
  }
  /** A key while it plays, of the TV or of the phone. */
  key(key: TvKey) {
    this._keys[key]?.()
  }

  report(): PlayerReport {
    const view = this._view
    if (view.at === 'loading') return 'loading'
    if (view.at === 'ask') {
      const choices = view.asks.languages.map(({ label }) => label)
      if (view.retry) choices.unshift(RETRY)
      return { choices, pick: view.asks.message }
    }
    return {
      ...this.now(),
      hasNext: this._next() !== undefined,
      ...this._choices(),
      ...(this._pick && { pick: this._pick }),
      ...this._subtitleOptions(),
      ...(this._pending?.picks && { waiting: true }),
      ...(view.at === 'next' && { countdown: view.seconds !== undefined }),
    }
  }
  /** Pauses and says whether the place is kept. */
  leave() {
    this._starts?.left()
    this._life.intend(false)
    this._slow?.end()
    this._cancelOpening?.()
    this._stopCount()
    this._player.pause()
    return this.save()
  }
  /** Ends it, and resolves once nothing of it is left to say. */
  async close() {
    this._starts?.left()
    this._life.replace()
    this._cancelOpening?.()
    this._cancelOpening = undefined
    this._turn += 1
    this._abortPick()
    this._stopCount()
    clearInterval(this._clock)
    this._stopSampling?.()
    clearInterval(this._looks)
    this._slow?.end()
    const player = this._player
    player.heard = () => undefined
    player.watched = undefined
    player.pause()
    // Read before the file is taken out.
    const last = { ...this.now(), completed: this._completed() }
    const ends = this._found !== undefined && last.completed
    const kept = this.save()
    player.close()
    this._found = undefined
    if (await kept) return
    for (const again of LAST_AGAIN_MS) {
      await wait(again)
      if (await this._place!.save(ends ? last : undefined)) return
    }
  }
}
