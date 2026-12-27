import type { TestedTvKind } from '@filmes/engine/tv-kinds'
import type { TvTitle } from '@filmes/finder/live'
import type {
  AskedLanguage,
  OfferedLanguage,
} from '@filmes/finder/ask-language'
import type { PlayerReport } from '@filmes/finder/receiver'
import {
  chooseSubtitle,
  languageName,
  type ExternalSubtitle,
} from '@filmes/finder/subtitles'
import {
  resolutionLabel,
  type SourceDetail,
} from '@filmes/finder/source-details'
import {
  acceptsSubtitle,
  languageBase,
  namesLanguage,
} from '@filmes/finder/language-lists'
import { castSources, castVoices } from './cast-files'
import { type Listing, titleSources } from './converted-sources'
import type { TvKey } from './keys'
import { Place } from './place'
import type { Player, PlayerEvent, Playing } from './player'
import { Proof } from './proof'
import type { Asking, Profile } from './site'
import {
  type Episode,
  type Found,
  type NoSource,
  type Sources,
} from './sources'
import { type Troubles, troubles } from './trouble'
import { wait } from './wait'

// One title sent to the page of a TV (#4025), from its place to its end: it
// goes through the files until one opens, keeps the place, and offers the
// next episode. What is on the screen is `view`, and the page draws it.

type Now =
  /** `tried`: the files that did not open. */
  | { at: 'loading'; tried: number; camera?: true; preparing?: true }
  /** Whether another language than hers plays (#3940). */
  | { at: 'ask'; asks: AskedLanguage }
  /** The browser waits for a key of the TV to start. */
  | { at: 'sound' }
  /** `camera`: it was recorded in a cinema. */
  | { at: 'playing'; camera?: true }
  /** `seconds` until it goes by itself. */
  | { at: 'next'; episode: Episode; seconds?: number }
export type View = { name?: string } & Now
/** The title as its sender names it, and which episode. */
export type Named = { title: string; code?: string }

type Given = {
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
  /** The view or the player is another. */
  changed: () => void
  /** The next episode took the place of this one. */
  advanced: (title: TvTitle) => void
  /** It is over by itself; `why` when nothing played. */
  over: (why?: NoSource) => void
}

const COUNTDOWN = 10
const STEP_MS = 10_000
/** A TV is turned off at the wall, which says nothing to the page. */
const SAVES_MS = 60_000
/** How long after a jump the place is where she wants it. */
const SETTLES_MS = 1500
const AGAIN_MS = [0, 2000, 5000]
/** The debrid has nothing ready: how often it is asked again, and until when
 * (#4174). */
const PREPARING_MS = 10_000
const PREPARING_TIMES = 12
const LAST_AGAIN_MS = [5000, 15_000, 60_000]

const CONTEXT = { device: 'tv', network: 'unknown' }
/** `crypto.randomUUID` came after these browsers. */
const playId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')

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
/** No answer, or a server that may answer later. */
const mayPass = (status: number) =>
  status === 0 || status === 429 || status >= 500

export class Viewing {
  readonly #given: Given
  readonly #who: { household: string; attendees: string[] }
  #title: TvTitle
  #called: Named | undefined
  #view: View = { at: 'loading', tried: 0 }
  #place: Place | undefined
  #files: Sources | undefined
  /** What she took in this title when it had none of her languages. */
  #accepted: OfferedLanguage | undefined
  #found: Found | undefined
  #pending = false
  #pick: string | undefined
  #opening: Playing | undefined
  /** The subtitles for it, and the language it was heard in as one was chosen. */
  #listed: ExternalSubtitle[] = []
  readonly #casting: boolean
  #selectedSubtitles = 0
  #subtitleFailed = false
  /** Undefined follows the profile, null is explicitly off. */
  #choice: Pick<ExternalSubtitle, 'language' | 'id'> | null | undefined
  #spoken: string | undefined
  #ended = false
  #closed = false
  /** Past the end already saved, so that it is not said each time. */
  #crossed = false
  readonly #proof: Proof
  /** Each title tells its own. */
  #trouble: Troubles
  /** Changes with each title and each file, so that what comes late is
   * dropped. */
  #turn = 0
  #savedAt = Date.now()
  #settling: ReturnType<typeof setTimeout> | undefined
  #countdown: ReturnType<typeof setInterval> | undefined
  #clock: ReturnType<typeof setInterval> | undefined

  constructor(given: Given) {
    this.#given = given
    this.#casting = given.kind === 'chromecast'
    this.#title = given.title
    this.#called = given.named
    this.#proof = new Proof(given.ask, given.kind)
    this.#trouble = troubles(given.ask)
    const { household, profile } = given
    this.#who = { household, attendees: [profile.person] }
  }

  /** Whoever has it hears of it from here on. */
  start() {
    this.#given.player.heard = (event) => this.#heard(event)
    this.#clock = setInterval(() => this.#tick(), 5000)
    void this.#open()
  }

  view = () => this.#view
  now = () => this.#opening ?? this.#given.player.now()

  #show(next: Now) {
    this.#view = { name: this.#view.name, ...next }
    this.#given.changed()
  }
  #named() {
    const { film, season, episode, episodeId } = this.#title
    return episodeId === undefined ? { film } : { film, season, episode }
  }
  #completed() {
    const { position, duration } = this.now()
    return this.#ended || (duration > 0 && position > duration * 0.9)
  }

  /** Whether nothing is left to save. */
  async save(): Promise<boolean> {
    this.#savedAt = Date.now()
    clearTimeout(this.#settling)
    if (!this.#place) return true
    // With no file open there is no other place than what waits.
    if (!this.#found) return this.#place.save()
    const { position, duration } = this.now()
    this.#crossed = this.#completed()
    if (this.#crossed) void this.#proof.ends(duration)
    return this.#place.save({ position, duration, completed: this.#crossed })
  }
  #tick() {
    if (this.#view.at !== 'playing' || !this.now().playing) return
    const late = Date.now() - this.#savedAt >= SAVES_MS
    if (late || (!this.#crossed && this.#completed())) void this.save()
  }

  async #name(mine: number) {
    if (this.#called) {
      const { title, code } = this.#called
      this.#view = { ...this.#view, name: code ? `${title} · ${code}` : title }
      return this.#given.changed()
    }
    const { film, episodeId } = this.#title
    const answer = await this.#given.ask('transmitir', { ...this.#who, film })
    if (mine !== this.#turn || answer?.status !== 200) return
    const told = (answer.body as Told[]).find(
      ({ item }) => item?.episode === episodeId,
    )
    if (told) this.#view = { ...this.#view, name: nameOf(told) }
    this.#given.changed()
  }
  async #subtitles({ release }: Found, mine: number) {
    const tastes = this.#given.profile.playbackProfile
    const { subtitleLanguage, subtitleFallbacks } = tastes
    const answer = await this.#given.ask('legendas', {
      ...this.#who,
      ...this.#named(),
      language: subtitleLanguage,
      subtitleFallbacks,
      autosync: tastes.subtitleAutosync,
      release,
    })
    if (mine !== this.#turn) return
    if (answer?.status !== 200)
      return console.warn('TV page: subtitles', answer?.status ?? 'no answer')
    const { subtitles } = answer.body as { subtitles: ExternalSubtitle[] }
    this.#listed = this.#casting
      ? subtitles.filter(({ language }) => acceptsSubtitle(tastes, language))
      : subtitles
    this.#subtitle()
  }
  #language = () => this.#found?.film?.voices.language() ?? this.#found?.audio
  /** The one for the language it is heard in now. */
  #subtitle() {
    this.#spoken = this.#language()
    const choice = this.#choice
    if (choice === null) return this.#applySubtitle(0)
    if (choice) {
      const matches = (track: ExternalSubtitle) =>
        track.language === choice.language
      const exact = this.#listed.findIndex(
        (track) => matches(track) && track.id === choice.id,
      )
      const compatible = exact < 0 ? this.#listed.findIndex(matches) : exact
      if (compatible >= 0) return this.#applySubtitle(compatible + 1)
    }
    const tastes = this.#given.profile.playbackProfile
    const at = chooseSubtitle(
      this.#listed.map(({ language, match }) => ({ language, origin: match })),
      {
        audio: this.#spoken,
        subtitleLanguage: tastes.subtitleLanguage,
        subtitleFallbacks: tastes.subtitleFallbacks,
        onlyWhenAudioDiffers: tastes.subtitlesOnlyWhenAudioDiffers,
      },
    )
    this.#applySubtitle(at === null ? 0 : at + 1)
  }
  #applySubtitle(value: number, explicit = false) {
    const track = this.#listed[value - 1]
    const mine = this.#turn
    this.#given.player.subtitles(track?.url, (ok) => {
      if (mine !== this.#turn || !this.#casting) return
      this.#subtitleFailed = !ok
      if (ok) {
        this.#selectedSubtitles = value
        if (explicit)
          this.#choice = track
            ? { id: track.id, language: track.language }
            : null
      }
      this.#given.changed()
    })
  }
  subtitles(value: number) {
    if (!this.#casting || this.#view.at !== 'playing' || !this.#listed.length)
      return
    if (Number.isInteger(value) && value >= 0 && value <= this.#listed.length) {
      return this.#applySubtitle(value, true)
    }
    this.#given.changed()
  }
  #subtitleOptions() {
    if (!this.#casting || !this.#listed.length) return {}
    return {
      subtitles: this.#listed.map((_, index) => index + 1),
      subtitleNames: this.#listed.map(({ language }) => languageName(language)),
      selectedSubtitles: this.#selectedSubtitles,
      ...(this.#subtitleFailed && {
        pick: 'Não foi possível carregar a legenda.',
      }),
    }
  }
  /** How the file opened, for the server's anonymous counts. */
  #tell({ provider }: Found, asked: number, reason?: string) {
    const after = Date.now() - asked
    void this.#given.ask('desfecho', {
      provider,
      route: 'debrid',
      context: CONTEXT,
      played: reason === undefined,
      ...(reason === undefined
        ? { firstFrame: after }
        : { reason, failedAfter: after }),
    })
  }

  async #open() {
    const mine = ++this.#turn
    this.#ended = false
    this.#crossed = false
    this.#found = undefined
    this.#show({ at: 'loading', tried: 0 })
    void this.#name(mine)
    const { ask, capabilities, sources = titleSources } = this.#given
    const { episodeId, position } = this.#title
    const place = new Place(ask, this.#who, {
      ...this.#named(),
      ...(episodeId !== undefined && { episodeId }),
    })
    this.#place = place
    const [read, opens] = await Promise.all([
      this.#read(place, mine),
      capabilities(),
    ])
    if (mine !== this.#turn) return
    if (typeof read === 'string')
      return this.#given.over({ error: read, tried: 0 })
    this.#trouble = troubles(ask)
    this.#files = sources(ask, this.#request(opens))
    // Where the sender stopped is newer than what was saved.
    const begins = position ?? read
    this.#proof.begins(begins)
    return this.#play(begins)
  }
  /** Where it was, asked again when no answer came; or why it did not say. */
  async #read(place: Place, mine: number): Promise<number | string> {
    let why = 'place'
    for (const again of AGAIN_MS) {
      if (again) await wait(again)
      if (mine !== this.#turn) break
      const read = await place.read()
      if (typeof read === 'number') return read
      why = placeRefusal(read.status, read.error)
      if (!mayPass(read.status)) break
    }
    return why
  }
  #request(capabilities: object) {
    const { person, playbackProfile: tastes } = this.#given.profile
    const { preferredAudioLanguage: first, audioLanguages = [] } = tastes
    const code = this.#accepted?.code
    // Any other plays: no list, and hers goes behind.
    const any = this.#accepted !== undefined && !code
    return {
      ...this.#who,
      ...this.#named(),
      chooser: person,
      browser: true,
      sources: true,
      ...(this.#title.episodeId === undefined
        ? { title: true }
        : { successor: true }),
      audio: code || first,
      fallback: tastes.fallbackAudioLanguage,
      acceptedAudio:
        tastes.onlyAudioLanguages && !any
          ? (code ? [code] : []).concat(audioLanguages)
          : undefined,
      avoidAudio: any ? first : undefined,
      maxResolution: tastes.maxResolution,
      pickedQuality: false,
      play: playId(),
      context: CONTEXT,
      capabilities,
    }
  }
  /** The files from the next one on, until one opens at `position`. */
  async #play(position: number) {
    const mine = ++this.#turn
    this.#found = undefined
    this.#pending = false
    this.#pick = undefined
    for (let tried = 0; ; tried++) {
      this.#show({ at: 'loading', tried })
      const next = await this.#ready(tried, mine)
      if (!next || mine !== this.#turn) return
      if ('error' in next) {
        const { asks } = next
        if (!asks) return this.#given.over(next)
        // The language she takes goes on from here.
        this.#title = { ...this.#title, position }
        return this.#show({ at: 'ask', asks })
      }
      const { camera } = next.detail
      if (camera) this.#show({ at: 'loading', tried, camera })
      const asked = Date.now()
      const reason = await this.#given.player.open(
        next.url,
        position,
        next.film,
      )
      if (mine !== this.#turn) return
      this.#tell(next, asked, reason)
      if (reason === undefined) {
        this.#found = next
        this.#listed = []
        this.#selectedSubtitles = 0
        this.#subtitleFailed = false
        this.#spoken = this.#language()
        void this.#subtitles(next, mine)
        return this.#begin()
      }
      console.warn('TV page: a file did not open', reason)
    }
  }
  /** Her answer, by the words of the button. */
  choose = (label: string) => {
    const view = this.#view
    if (view.at !== 'ask') return
    this.#accepted = view.asks.languages.find((each) => each.label === label)
    void this.#open()
  }
  /** The next file, waited for while the debrid prepares it; none when
   * something else is on by then. */
  async #ready(tried: number, mine: number) {
    for (let asked = 0; ; asked++) {
      const next = await this.#files!.next()
      if (mine !== this.#turn) return undefined
      const waits = 'error' in next && next.error === 'preparing'
      if (!waits || asked >= PREPARING_TIMES) return next
      this.#show({ at: 'loading', tried, preparing: true })
      await wait(PREPARING_MS)
      if (mine !== this.#turn) return undefined
    }
  }
  async #begin() {
    const mine = this.#turn
    const sounds = await this.#given.player.play()
    if (mine !== this.#turn) return
    const camera = this.#found?.detail.camera
    this.#show(
      sounds ? { at: 'playing', ...(camera && { camera }) } : { at: 'sound' },
    )
  }

  #heard(event: PlayerEvent) {
    if (
      this.#closed ||
      this.#opening ||
      !this.#found ||
      this.#view.at === 'loading'
    )
      return
    if (event === 'changed') {
      // The other language may not have come, and the one before is back.
      if (this.#spoken !== this.#language()) this.#subtitle()
      this.#given.changed()
    } else if (event !== 'ended') this.#stopped(event.failed)
    else if (this.#view.at !== 'next') this.#finish()
  }
  /** It played, and then the file failed: the next one goes on from there. */
  #stopped(reason: string) {
    this.#trouble('file_stopped', { reason })
    const { position } = this.now()
    this.#proof.spoil()
    void this.save()
    void this.#play(position)
  }
  #next() {
    const episode = this.#found?.nextEpisode
    return episode?.season && episode.number ? episode : undefined
  }
  #finish() {
    this.#ended = true
    const episode = this.#next()
    if (!episode) return this.#given.over()
    void this.save()
    // It jumps no episode by itself.
    const { autoplay } = this.#given.profile.playbackProfile
    const counts = autoplay && !episode.missing
    this.#show({ at: 'next', episode, ...(counts && { seconds: COUNTDOWN }) })
    if (counts) this.#countdown = setInterval(() => this.#count(), 1000)
  }
  #count() {
    const view = this.#view
    if (view.at !== 'next' || view.seconds === undefined) this.#stopCount()
    else if (view.seconds > 1)
      this.#show({ ...view, seconds: view.seconds - 1 })
    else this.next()
  }
  #stopCount() {
    clearInterval(this.#countdown)
    this.#countdown = undefined
  }
  async #goOn({ episode, season, number, code }: Episode) {
    this.#stopCount()
    const mine = ++this.#turn
    this.#given.player.pause()
    const saved = this.save()
    this.#opening = undefined
    this.#show({ at: 'loading', tried: 0 })
    await saved
    if (mine !== this.#turn) return
    this.#title = {
      film: this.#title.film,
      episodeId: episode,
      season: season!,
      episode: number!,
    }
    if (this.#called) this.#called = { title: this.#called.title, code }
    this.#accepted = undefined
    this.#choice = undefined
    this.#view = { at: 'loading', tried: 0 }
    this.#given.advanced(this.#title)
    return this.#open()
  }

  play = () => {
    if (this.#opening) {
      this.#opening.playing = true
      return this.#given.changed()
    }
    if (this.#view.at === 'next') this.next()
    else if (this.#found) void this.#begin()
  }
  pause = () => {
    if (this.#view.at !== 'playing') return
    if (this.#opening) {
      this.#opening.playing = false
      this.#given.changed()
    }
    this.#given.player.pause()
    void this.save()
  }
  next = () => {
    const episode = this.#next()
    if (episode) void this.#goOn(episode)
  }
  /** Stops the count; the episode is still offered. */
  cancel = () => {
    this.#stopCount()
    if (this.#view.at === 'next')
      this.#show({ at: 'next', episode: this.#view.episode })
  }
  seek(position: number) {
    if (this.#view.at !== 'playing') return
    const { position: from, duration } = this.now()
    const to = Math.max(0, Math.min(position, duration || position))
    this.#proof.jumps(to - from)
    if (this.#opening) this.#opening.position = to
    else this.#given.player.seek(to)
    clearTimeout(this.#settling)
    this.#settling = setTimeout(() => void this.save(), SETTLES_MS)
    this.#given.changed()
  }
  #options() {
    if (!this.#casting || !this.#found) return
    const profile = this.#given.profile.playbackProfile
    const sources = castSources(
      this.#found,
      profile.maxResolution,
      this.#given.player.height?.(),
    )
    const voices = castVoices(this.#found, sources.choices, profile)
    return {
      choices: sources.choices,
      voices: voices.rows,
      report: { ...sources.report, ...voices.report },
    }
  }

  quality(value: number) {
    const options = this.#options()
    if (!options || options.report.quality === value) return
    const choices = options.choices.filter(
      ({ resolution, next }) =>
        resolution === value && next !== options.report.source,
    )
    return this.#switchFile(choices, value)
  }

  source(value: number) {
    const detail = this.#options()?.choices.find(({ next }) => next === value)
    if (detail && this.#found?.detail.next !== value)
      return this.#switchFile([detail])
  }

  async #resolvePick(
    choices: SourceDetail[],
    language?: string,
    wanted?: string,
    quality?: number,
  ): Promise<Found | 'incompatible' | undefined> {
    const mine = this.#turn
    const matches = (tag: string) => languageBase(tag) === wanted
    const rank = (detail: SourceDetail) => Number(!detail.audio?.some(matches))
    if (wanted) choices.sort((a, b) => rank(a) - rank(b))
    let incompatible = false
    for (const detail of choices) {
      if (
        wanted &&
        detail.audio?.some(namesLanguage) &&
        !detail.audio.some(matches)
      ) {
        incompatible = true
        continue
      }
      const file = await this.#files!.pick!(detail, language)
      if (mine !== this.#turn || this.#view.at !== 'playing') return
      if (!file) continue
      if (quality && file.detail.resolution !== quality) {
        this.#trouble('source', { reason: 'source_changed' })
        continue
      }
      const direct = file.detail.assumedAudio ? undefined : file.audio
      const heard = file.film?.voices.language() ?? direct
      if (wanted && (!heard || !matches(heard))) {
        this.#trouble('source', { reason: 'voice_unavailable' })
        incompatible = true
        continue
      }
      return file
    }
    return incompatible ? 'incompatible' : undefined
  }

  /** A voice or quality pick must confirm the language before replacing the
   * picture. An explicit source can instead change what is heard. */
  async #switchFile(
    choices: SourceDetail[],
    quality?: number,
    voice?: { name: string; language: string },
  ) {
    const previous = this.#found
    const first = choices[0]
    if (
      !first ||
      !previous ||
      !this.#files?.pick ||
      this.#pending ||
      this.#view.at !== 'playing'
    )
      return
    const mine = this.#turn
    const label = quality
      ? 'qualidade ' + resolutionLabel(quality)
      : 'Fonte ' + first.next
    this.#pending = true
    this.#pick = 'Mudando para ' + (voice?.name ?? 'a ' + label) + '…'
    this.#given.changed()
    const language = voice?.language ?? this.#language()
    const wanted =
      (voice || quality) && language && namesLanguage(language)
        ? languageBase(language)
        : undefined
    const next = await this.#resolvePick(choices, language, wanted, quality)
    if (mine !== this.#turn || this.#view.at !== 'playing') return
    const why = voice
      ? 'Não foi possível mudar para ' + voice.name + '.'
      : 'A ' + label + ' não abriu.'
    const failed = why + ' Continua na Fonte ' + previous.detail.next + '.'
    if (!next || next === 'incompatible') {
      this.#pending = false
      this.#pick =
        quality && next
          ? 'Não dá para manter a voz atual em ' +
            resolutionLabel(quality) +
            '.'
          : failed
      return this.#given.changed()
    }
    const turn = ++this.#turn
    this.#opening = { ...this.now() }
    const opened = await this.#replace(next, turn)
    if (turn !== this.#turn) return
    const restored = opened || (await this.#replace(previous, turn))
    if (turn !== this.#turn) return
    this.#opening = undefined
    this.#pending = false
    if (!restored) return this.#stopped('media_error')
    const file = opened ? next : previous
    this.#found = file
    this.#pick = !opened
      ? failed
      : quality
        ? 'Tocando em ' +
          resolutionLabel(
            this.#given.player.height?.() || file.detail.resolution,
          ) +
          '.'
        : 'Tocando na Fonte ' + file.detail.next + '.'
    this.#listed = []
    this.#selectedSubtitles = 0
    this.#subtitleFailed = false
    this.#spoken = this.#language()
    void this.#subtitles(file, turn)
    this.#show({ at: 'playing', camera: file.detail.camera })
  }

  async #replace(file: Found, turn: number) {
    const { player } = this.#given
    const opening = this.#opening!
    const { position } = opening
    const asked = Date.now()
    const reason = await player.open(file.url, position, file.film)
    if (turn !== this.#turn) return false
    this.#tell(file, asked, reason)
    if (reason !== undefined) {
      this.#trouble('source', { reason })
      return false
    }
    if (position !== opening.position) player.seek(opening.position)
    if (!opening.playing) return true
    const played = await player.play()
    if (!played && turn === this.#turn)
      this.#trouble('source', { reason: 'media_error' })
    return played
  }

  /** Another language, by its number in the report. */
  hear(value: number) {
    if (this.#view.at !== 'playing') return
    if (!this.#casting) {
      this.#found?.film?.voices.hear(value - 1)
      return this.#heard('changed')
    }
    const previous = this.#found
    const row = this.#options()?.voices[value - 1]
    if (!previous || this.#pending || row?.selected) return
    if (!row) {
      this.#pick = 'Esta voz não está disponível.'
      return this.#given.changed()
    }
    if (row.other)
      return void this.#switchFile([row.other.detail], undefined, {
        name: row.name,
        language: row.other.language,
      })
    if (row.track === undefined || !previous.film) return
    const mine = this.#turn
    this.#pending = true
    this.#pick = `Mudando para ${row.name}…`
    this.#given.changed()
    return previous.film.voices.hear(row.track, (ok) => {
      if (mine !== this.#turn) return
      this.#pending = false
      this.#pick = ok
        ? undefined
        : `Não foi possível mudar para ${row.name}. Continua na voz anterior.`
      this.#heard('changed')
    })
  }
  #voices() {
    if (this.#casting) return
    const voices = this.#found?.film?.voices
    return voices && voices.names.length > 1
      ? {
          audio: voices.names.map((_, index) => index + 1),
          audioNames: voices.names,
          selectedAudio: voices.on() + 1,
        }
      : {}
  }
  #toggle = () => (this.now().playing ? this.pause() : this.play())
  #back = () => this.seek(this.now().position - STEP_MS)
  #forth = () => this.seek(this.now().position + STEP_MS)
  readonly #keys: Partial<Record<TvKey, () => void>> = {
    ok: this.#toggle,
    playpause: this.#toggle,
    play: this.play,
    pause: this.pause,
    next: this.next,
    left: this.#back,
    rewind: this.#back,
    right: this.#forth,
    forward: this.#forth,
  }
  /** A key while it plays, of the TV or of the phone. */
  key(key: TvKey) {
    this.#keys[key]?.()
  }

  report(): PlayerReport {
    const view = this.#view
    if (view.at === 'loading') return 'loading'
    if (view.at === 'ask')
      return { choices: view.asks.languages.map(({ label }) => label) }
    return {
      ...this.now(),
      hasNext: this.#next() !== undefined,
      ...this.#voices(),
      ...this.#options()?.report,
      ...(this.#pick && { pick: this.#pick }),
      ...this.#subtitleOptions(),
      ...(view.at === 'next' && { countdown: view.seconds !== undefined }),
    }
  }
  /** Pauses and says whether the place is kept. */
  leave() {
    this.#stopCount()
    this.#given.player.pause()
    return this.save()
  }
  /** Ends it, and resolves once nothing of it is left to say. */
  async close() {
    this.#closed = true
    this.#turn += 1
    this.#stopCount()
    clearInterval(this.#clock)
    const { player } = this.#given
    player.pause()
    // Read before the file is taken out.
    const last = { ...this.now(), completed: this.#completed() }
    const ends = this.#found !== undefined && last.completed
    const kept = this.save()
    player.heard = () => undefined
    player.close()
    this.#found = undefined
    if (await kept) return
    for (const again of LAST_AGAIN_MS) {
      await wait(again)
      if (await this.#place!.save(ends ? last : undefined)) return
    }
  }
}
