import { AIRED_WAIT_MS, airedByNow } from '@filmes/finder/dates'
import type { LastAired } from '@filmes/finder/not-aired'
import type { PlaybackStarts } from '@filmes/finder/playback-start-gather'
import type { StartTrigger } from '@filmes/finder/playback-start'
import { movesByItself } from '@filmes/finder/playback-start-watch'
import { errorCode } from '@filmes/finder/failure-report'
import {
  PlaybackLifecycle,
  speaks,
  subtitleTrack,
} from '@filmes/finder/playback-lifecycle'
import { playbackAttempt } from '@filmes/finder/playback-attempt'
import { requestFailure } from './trouble'
import {
  PICK_LIMIT_MS,
  PICK_FILE_LIMIT_MS,
  PickRecovery,
  RestrictedFiles,
  matchesQuality,
  pickQueue,
} from '@filmes/finder/player-pick'
import type { Messages } from './words'
import { JUMP_MS, recoveryFallback } from '@filmes/finder/playback-recovery'
import { appearanceOf, steppedScale } from '@filmes/finder/subtitle-appearance'
import { steppedDelay } from '@filmes/finder/subtitle-delay'
import type { TestedTvKind } from '@filmes/engine/tv-kinds'
import type { TvTitle } from '@filmes/finder/live'
import type {
  AskedLanguage,
  OfferedLanguage,
} from '@filmes/finder/ask-language'
import type { PlayerReport } from '@filmes/finder/receiver'
import { languageName, type ExternalSubtitle } from '@filmes/finder/subtitles'
import {
  resolutionLabel,
  sourceSummary,
  type SourceDetail,
} from '@filmes/finder/source-details'
import {
  acceptsSubtitle,
  languageBase,
  namesLanguage,
} from '@filmes/finder/language-lists'
import { castSources, sameFile } from './cast-files'
import { type Listing, titleSources } from './converted-sources'
import type { TvKey } from './keys'
import type { Opened, Openings } from './openings'
import { passing, Place } from './place'
import {
  FIRST_MS,
  videoPlayer,
  type VideoPlayer,
  type Player,
  type PlayerEvent,
  type Playing,
} from './player'
import { Proof } from './proof'
import { CONTEXT, playId, playRequest } from './request'
import type { Asking, Profile } from './site'
import { type SlowReady, SlowSource } from './slow-source'
import {
  type Episode,
  type Found,
  type NoSource,
  type PickResult,
  type Sources,
} from './sources'
import { whyFailed } from './starts'
import type { StartFailure } from '@filmes/finder/playback-start'
import { wait } from './wait'

// One title sent to the page of a TV (#4025), from its place to its end: it
// goes through the files until one opens, keeps the place, and offers the
// next episode. What is on the screen is `view`, and the page draws it.

type Now =
  /** `tried`: the files that did not open. */
  | { at: 'loading'; tried: number; camera?: true; preparing?: true }
  /** Whether another language than hers plays (#3940), or the `last` Episódio
   * that aired in the place of one that has not (#4920). */
  | {
      at: 'ask'
      asks: AskedLanguage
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
export type View = { name?: string; pick?: string } & Now
/** The title as its sender names it, and which episode. */
export type Named = { title: string; code?: string }

type Prepared = { file: Found; probe: VideoPlayer; began: number }

type VoicePick = { name: string; language: string }

type Given = {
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

const COUNTDOWN = 10
const STEP_MS = 10_000
/** How often it looks at how the film arrives (#5001). */
const LOOKS_MS = 500
/** A TV is turned off at the wall, which says nothing to the page. */
const SAVES_MS = 60_000
/** How long after a jump the place is where she wants it. */
const SETTLES_MS = 1500
const AGAIN_MS = [0, 2000, 5000]
/** The debrid has nothing ready: how often it is asked again, and until when
 * (#4174). */
const PREPARING_MS = 10_000
const PREPARING_TIMES = 12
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
function placeRefusal(status: number, error = '') {
  if (PLACE_ERRORS.includes(error)) return error
  return status === 401 ? 'unauthorized' : 'place'
}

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
  let prepares = 0
  let asked = 0
  return (reason: string) => {
    if (reason === 'preparing')
      return prepares++ < PREPARING_TIMES ? PREPARING_MS : undefined
    if (NO_ANSWER.includes(reason)) return AGAIN_MS[++asked]
  }
}

function stillPreparing(next: Found | NoSource, asked: number) {
  return (
    'error' in next && next.error === 'preparing' && asked < PREPARING_TIMES
  )
}

export class Viewing {
  private readonly _given: Given
  private readonly _who: { household: string; attendees: string[] }
  private _title: TvTitle
  private _called: Named | undefined
  private _playId: string | undefined
  private _view: View = { at: 'loading', tried: 0 }
  private _resumeAt = 0
  private _place: Place | undefined
  private _files: Sources | undefined
  /** What she took in this title when it had none of her languages. */
  private _accepted: OfferedLanguage | undefined
  private _found: Found | undefined
  private readonly _blocked = new RestrictedFiles()
  /** The file she picked by hand. */
  private _chosen: Found | undefined
  /** The file that takes over from a silent one, already asked for. */
  private _spare: Found | undefined
  // A cancelled pick must not complete over a new one on the same file.
  private _pending?: AbortController & { waiting?: boolean }
  private _pick: string | undefined
  private _opening?: Playing
  private _failure?: string
  /** The subtitles for it, and the language it was heard in as one was chosen. */
  private _listed: ExternalSubtitle[] = []
  private readonly _casting: boolean
  subtitleScale?: number
  private _delay = 0
  private _selectedSubtitles = 0
  private _subtitleFailed = false
  /** Undefined follows the profile, null is explicitly off. */
  private _choice: Pick<ExternalSubtitle, 'language' | 'id'> | null | undefined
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
  private _clock: ReturnType<typeof setInterval> | undefined
  private _looks: ReturnType<typeof setInterval> | undefined
  private _slow: SlowSource | undefined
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
  }

  /** Whoever has it hears of it from here on. */
  start() {
    this._player.heard = (event) => this._heard(event)
    const { asked, starts } = this._given
    if (starts) {
      this._player.watched = starts.watch
      const trigger = this._title.position ? 'resume' : 'play'
      starts.begin({ trigger, at: asked })
      starts.stage('player', asked)()
    }
    this._clock = setInterval(() => this._tick(), 5000)
    // A Chromecast has one decoder, and little room (#5001).
    if (!this._casting) this._looks = setInterval(() => this._look(), LOOKS_MS)
    void this._open()
  }

  get brazilianRating() {
    return this._found?.brazilianRating
  }

  private _notice = 0
  view = () =>
    this._notice > Date.now() ? { ...this._view, pick: this._pick } : this._view
  private _notify(message: string) {
    this._pick = message
    this._notice = Date.now() + 6000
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
    const late = Date.now() - this._savedAt >= SAVES_MS
    if (late || (!this._crossed && this._completed())) void this.save()
  }

  private _look() {
    const { video } = this._player
    if (!video || !this._slow || !this._found) return
    const counts =
      this._view.at === 'playing' &&
      !this._cancelOpening &&
      performance.now() - this._jumpedAt >= JUMP_MS
    this._slow.look(video(), this._found, this._heardIn(), counts)
  }
  /** With nobody knowing what the film is heard in, it is what she asked for. */
  private _heardIn() {
    const language = this._language()
    if (language && namesLanguage(language)) return language
    const first = this._accepted?.code || this._tastes.preferredAudioLanguage
    return first === 'original' ? this._found!.converts.original[0] : first
  }
  /** Another file takes the place of a slow one, at the same point. */
  private _takeOver({ file, probe }: SlowReady, told: string) {
    const { position } = this.now()
    const mine = ++this._turn
    this._proof.spoil()
    this._life.replace()
    this._starts?.replace()
    this._player.promote!(probe)
    // Not hers: the start would take it for a jump.
    movesByItself(this._player.video!())
    this._player.seek(position)
    this._useFile(file, mine)
    void this._given.ask('desfecho', {
      client: 'site',
      route: 'debrid',
      context: CONTEXT,
      stages: { slow: Math.round(performance.now() - this._beganAt) },
    })
    this._notify(told)
    void this._begin()
  }

  private async _name(mine: number) {
    if (this._called) {
      const { title, code } = this._called
      this._view = { ...this._view, name: code ? `${title} · ${code}` : title }
      return this._changed()
    }
    const { film, episodeId } = this._title
    const answer = await this._given.ask('transmitir', { ...this._who, film })
    if (mine !== this._turn || answer?.status !== 200) return
    const told = (answer.body as Told[]).find(
      ({ item }) => item?.episode === episodeId,
    )
    if (told) this._view = { ...this._view, name: nameOf(told) }
    this._changed()
  }
  private async _subtitles({ release }: Found, mine: number) {
    const tastes = this._tastes
    const { subtitleLanguage, subtitleFallbacks } = tastes
    const answer = await this._given.ask('legendas', {
      ...this._who,
      ...this._named(),
      language: subtitleLanguage,
      subtitleFallbacks,
      autosync: tastes.subtitleAutosync,
      release,
    })
    if (mine !== this._turn) return
    if (answer?.status !== 200)
      return this._files!.trouble('subtitle', requestFailure(answer))
    const { subtitles } = answer.body as { subtitles: ExternalSubtitle[] }
    this._listed = this._casting
      ? subtitles.filter(({ language }) => acceptsSubtitle(tastes, language))
      : subtitles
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
    const track = subtitleTrack(
      this._listed,
      this._choice,
      this._spoken,
      // Only a title known to be an anime follows that preference (#4207).
      { ...this._tastes, animeAudio: undefined },
      ({ language, match }) => ({ language, origin: match }),
    )
    this._applySubtitle(track ? this._listed.indexOf(track) + 1 : 0)
  }
  private _applySubtitle(value: number, explicit = false) {
    const track = this._listed[value - 1]
    const mine = this._turn
    this._player.subtitles(track?.url, (ok) => {
      if (mine !== this._turn) return
      if (!ok) this._files!.trouble('subtitle', { reason: 'media_error' })
      if (!this._casting) return
      this._subtitleFailed = !ok
      if (ok) {
        this._selectedSubtitles = value
        if (value && this._delay) this._player.delaySubtitles(this._delay)
        if (explicit) this._choice = track ?? null
      }
      this._changed()
    })
  }
  subtitles(value: number) {
    if (!this._casting || this._view.at !== 'playing' || !this._listed.length)
      return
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
    this._delay = delay
    this._player.delaySubtitles(delay)
  }
  private _subtitleOptions() {
    if (!this._casting || !this._listed.length) return {}
    return {
      subtitles: this._listed.map((_, index) => index + 1),
      subtitleNames: this._listed.map(({ language }) => languageName(language)),
      selectedSubtitles: this._selectedSubtitles,
      ...(this._selectedSubtitles && { subtitleSettings: this._settings() }),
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
    this._life = new PlaybackLifecycle()
    this._crossed = false
    this._found = undefined
    this._show({ at: 'loading', tried: 0 })
    void this._name(mine)
    const { ask, capabilities, sources = titleSources } = this._given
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
    const files = sources(ask, this._request(opens))
    this._files = files
    this._beganAt = performance.now()
    this._slow = new SlowSource({
      files,
      blocked: this._blocked,
      maxResolution: this._tastes.maxResolution,
      now: this.now,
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
        resumed: this._resumed(),
        play,
      }),
      restricted: this._blocked,
      observed: this._observed(),
      ...this._given.openings.pickOf(this._scope()),
    }
  }
  /** The files from the next one on, until one opens at `position`. */
  private async _play(position: number) {
    const mine = ++this._turn
    this._slow!.cancel()
    this._life.replace()
    this._found = undefined
    this._abortPick()
    this._pick = undefined
    for (let tried = 0; ; tried++) {
      this._show({ at: 'loading', tried })
      if (tried) this._starts?.retry()
      const next = await this._ready(tried, mine)
      if (!next || mine !== this._turn) return
      if ('error' in next) return this._offer(next, position)
      const buffered = this._starts?.stage('buffering')
      const opened = await this._startFile(next, position, mine)
      if (mine !== this._turn) return
      if (opened) {
        this._useFile(opened, mine)
        await this._begin()
        return buffered?.()
      }
    }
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
      return this._fails(next)
    }
    this._starts?.asks()
    // The language she takes goes on from here.
    this._title = { ...this._title, position }
    return this._show({ at: 'ask', asks })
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
      const found = await this._files!.pick(file, undefined, stop)
      if (gone() || typeof found !== 'string') return found
      const preparing = found === 'preparing'
      const again = retryAfter(found)
      if (again === undefined) return found
      this._show({ at: 'loading', tried: 0, preparing: preparing || undefined })
      await wait(again)
      if (gone()) return
    }
  }
  private _cancelOpening?: () => void

  private async _startFile(first: Found, position: number, mine: number) {
    const files = this._files!
    const asked = Date.now()
    const deadline = asked + FIRST_MS
    const winner = await new Promise<Found | undefined>((resolve) => {
      const attempt = playbackAttempt<Found, Prepared, string>({
        next: async (stop) => {
          // Nothing takes the place of the recording she picked.
          if (first.detail.camera || Date.now() >= deadline) return
          const file = await files.beside?.(first, stop)
          return file ? [file] : file
        },
        key: (file) => file.detail.fileId ?? file.detail.next!,
        prepare: (file, signal) =>
          this._probe(file, position, signal, deadline),
        rejected: (_, error) => {
          files.trouble('source', { reason: errorCode((error as Error).name) })
          return true
        },
        discard: ({ probe }) => probe.close(),
        won: ({ file, probe, began }) => {
          this._cancelOpening = undefined
          files.take?.(file)
          this._starts?.retry()
          this._player.promote!(probe)
          this._tell(file, began)
          resolve(file)
        },
        playing: () => resolve(first),
      })
      this._cancelOpening = () => {
        attempt.cancel()
        resolve(undefined)
      }
      attempt.converting(Boolean(first.film && this._player.promote))
      const began = performance.now()
      const converted = first.film && this._starts?.stage('conversion')
      void openAt(this._player, first, position).then((reason) => {
        if (converted) converted()
        if (mine !== this._turn || !this._cancelOpening) return
        this._remember(first, reason ? 'failed' : performance.now() - began)
        this._tell(first, asked, reason)
        if (reason) void attempt.failed(reason, () => resolve(undefined))
        else attempt.ready()
      })
    })
    if (mine !== this._turn) return
    this._cancelOpening = undefined
    return winner
  }

  private async _probe(
    file: Found,
    position: number,
    signal: AbortSignal,
    deadline: number,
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
    if (view.last) return void this._goOn(view.last, 'play')
    if (view.recordings) {
      const file = view.recordings.find((d) => sourceSummary(d) === label)
      return void (file && this._playRecording(file, view.recordings))
    }
    this._starts?.begin({ trigger: 'play' })
    this._accepted = view.asks.languages.find((each) => each.label === label)
    void this._open()
  }
  private async _nextFile() {
    const stop = new AbortController()
    const cancel = () => stop.abort()
    this._cancelOpening = cancel
    const next = await this._slow!.next(stop)
    if (this._cancelOpening === cancel) this._cancelOpening = undefined
    if (!stop.signal.aborted) return next
  }

  private _fileStage(tried: number, asked: number) {
    // The first answer includes both the list and its file.
    return this._starts?.stage(tried || asked ? 'preparation' : 'list')
  }

  /** The next file, waited for while the debrid prepares it; none when
   * something else is on by then. */
  private async _ready(tried: number, mine: number) {
    for (let asked = 0; ; asked++) {
      const answered = this._fileStage(tried, asked)
      const next = this._spare ?? (await this._nextFile())
      answered?.()
      if (!next || mine !== this._turn) return
      this._spare = undefined
      if (!stillPreparing(next, asked)) return next
      this._show({ at: 'loading', tried, preparing: true })
      const prepared = this._starts?.stage('preparation')
      await wait(PREPARING_MS)
      prepared?.()
      if (mine !== this._turn) return undefined
    }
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
  private _stopped(reason: string) {
    this._files!.trouble('file_stopped', { reason })
    this._remember(this._found!, 'broke')
    if (reason === 'media_silent') {
      // Keep a manual choice or the last available picture (#4599).
      const hers = this._chosen === this._found || this._found!.detail.camera
      if (hers || this._pending || this._cancelOpening) return
      return this._replaceSilent(this._turn)
    }
    this._cancelOpening?.()
    // The one that got ready beside it may be what broke it: it opens again.
    if (this._slow!.broke(this._found!, reason)) this._spare = this._found
    this._recover()
  }
  private async _replaceSilent(mine: number) {
    const next = await this._nextFile()
    if (!next || 'error' in next || mine !== this._turn) return
    if (this._pending || this._view.at !== 'playing') return
    this._spare = next
    this._recover()
  }
  private _recover() {
    const { position } = this.now()
    this._proof.spoil()
    void this.save()
    this._opening = undefined
    this._starts?.retry()
    void this._play(position)
  }
  private _next() {
    const episode = this._found?.nextEpisode
    return episode?.season && episode.number ? episode : undefined
  }
  private _finish() {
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
    this._starts?.begin({ trigger })
    this._stopCount()
    this._cancelOpening?.()
    this._slow!.cancel()
    this._spare = this._chosen = undefined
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
    this._unopened.clear()
    this._accepted = undefined
    this._choice = undefined
    this.subtitleScale = undefined
    this._delay = 0
    this._view = { at: 'loading', tried: 0 }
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
  private _abortPick() {
    this._pending?.abort()
    this._pending = undefined
  }
  /** Stops the count; the episode is still offered. */
  cancel = () => {
    if (this._pending?.waiting && this._view.at === 'playing') {
      this._abortPick()
      return void this._finishSwitch(undefined, 'Troca cancelada.')
    }
    this._stopCount()
    if (this._view.at === 'next')
      this._show({ at: 'next', episode: this._view.episode })
  }
  seek(position: number) {
    if (this._view.at !== 'playing') return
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
    return castSources(file, this._tastes, this._height(file), this._blocked)
  }

  select(kind: 'quality' | 'source', value: number) {
    if (!this._casting || !this._found) return
    const options = this._options()
    if (options.report[kind] === value || !value) return
    const quality = kind === 'quality'
    const choices = (quality ? options.copies : options.choices).filter(
      (detail) =>
        quality
          ? detail.resolution === value && !sameFile(this._found!, detail)
          : detail.next === value,
    )
    return this._switchFile(choices, quality ? value : undefined)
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
    language?: string,
    wanted?: string,
    quality?: number,
  ) {
    const file = await this._files!.pick(detail, language, this._pending!)
    if (!current()) return
    this._pending!.waiting = false
    if (typeof file !== 'object') return file
    const reason = this._mismatch(file, wanted, quality)
    if (reason) {
      this._files!.trouble('source', { reason })
      return reason === 'voice_unavailable' ? reason : undefined
    }
    // A single video element serves all candidates. Keep the last good
    // position for the sender and progress writes until one takes over.
    if (!this._opening) {
      this._opening = { ...this.now() }
      this._life.intend(this._opening.playing)
      this._turn++
    }
    if (await this._replace(file, this._turn, quality))
      return (this._chosen = file)
  }

  private async _resolvePick(
    current: () => boolean,
    queue: SourceDetail[],
    pick: (detail: SourceDetail) => Promise<PickResult>,
  ): Promise<PickResult> {
    const retry = new PickRecovery(this._pending!.signal, this._blocked)
    let result: PickResult = 'voice_unavailable'
    const recheck = () =>
      retry.recheck((file) => {
        this._pending!.waiting = true
        this._notify('Preparando a Fonte ' + file.next + '…')
      })
    while (current()) {
      const detail = queue.shift() ?? (await recheck())
      if (!detail || !current()) return result
      result = await pick(detail)
      if (!current() || typeof result === 'object') return result
      if (!retry.refused(detail, result)) return result
      if (result === 'file_restricted') this._invalidateChoices()
    }
  }

  /** A voice or quality pick must confirm the language before replacing the
   * picture. An explicit source can instead change what is heard. */
  private _switchLanguage(quality?: number, voice?: VoicePick) {
    const language = voice ? voice.language : this._language()
    const wanted =
      (voice || quality) && namesLanguage(language)
        ? languageBase(language!)
        : undefined
    return { language, wanted }
  }

  private async _switchFile(
    choices: SourceDetail[],
    quality?: number,
    voice?: VoicePick,
  ) {
    const first = choices[0]
    if (!first || this._pending || this._view.at !== 'playing') return
    this._starts?.change()
    this._cancelOpening?.()
    const attempt = new AbortController()
    this._pending = attempt
    const failed = this._announceSwitch(first, quality, voice)
    const { language, wanted } = this._switchLanguage(quality, voice)
    const current = () =>
      attempt === this._pending && this._view.at === 'playing'
    const timer = setTimeout(() => {
      if (!current()) return
      attempt.abort()
      this._files!.trouble('source', { reason: 'no_answer' })
      void this._finishSwitch(
        this._pending?.waiting ? 'preparing' : undefined,
        failed,
        quality,
      )
    }, PICK_LIMIT_MS)
    const next = await this._resolvePick(
      current,
      pickQueue(choices, this._blocked, wanted),
      (detail) => this._tryChoice(detail, current, language, wanted, quality),
    )
    clearTimeout(timer)
    if (current()) return this._finishSwitch(next, failed, quality)
  }

  private _refused(
    reason: string | undefined,
    failed: string,
    quality?: number,
  ) {
    if (reason === 'no_source')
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

  private _height(file: Found) {
    const { resolution } = file.detail
    return this._player.height(resolution) || resolution
  }

  private async _finishSwitch(
    result: PickResult,
    failed: string,
    quality?: number,
  ) {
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
    if (!restored) return this._stopped('media_error')
    this._opening = undefined
    this._useFile(file, turn)
    this._pick = !next
      ? failed
      : quality
        ? 'Tocando em ' + resolutionLabel(quality) + '.'
        : 'Tocando na Fonte ' + file.detail.next + '.'
    this._show({ at: 'playing', camera: file.detail.camera })
  }

  private _useFile(file: Found, turn: number) {
    if (file === this._found && this._listed.length) return this._subtitle()
    this._invalidateChoices()
    this._found = file
    const { camera, fileId } = file.detail
    const { openings } = this._given
    if (!camera) openings.unpicked(this._scope())
    else if (fileId) openings.picked(this._scope(), fileId)
    this._listed = []
    this._selectedSubtitles = 0
    this._subtitleFailed = false
    this._spoken = this._language()
    void this._subtitles(file, turn)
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
    if (
      quality &&
      !matchesQuality(quality, this._height(file)) &&
      !this._failure
    )
      this._failure = 'source_changed'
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
    const other = () => void this._switchFile(row.choices, undefined, row)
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
  }
  /** A key while it plays, of the TV or of the phone. */
  key(key: TvKey) {
    this._keys[key]?.()
  }

  report(): PlayerReport {
    const view = this._view
    if (view.at === 'loading') return 'loading'
    if (view.at === 'ask')
      return {
        choices: view.asks.languages.map(({ label }) => label),
        pick: view.asks.message,
      }
    return {
      ...this.now(),
      hasNext: this._next() !== undefined,
      ...this._choices(),
      ...(this._pick && { pick: this._pick }),
      ...this._subtitleOptions(),
      ...(this._pending?.waiting && { waiting: true }),
      ...(view.at === 'next' && { countdown: view.seconds !== undefined }),
    }
  }
  /** Pauses and says whether the place is kept. */
  leave() {
    this._starts?.left()
    this._life.intend(false)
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
    clearInterval(this._looks)
    this._slow?.cancel()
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
