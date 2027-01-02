import { ratingAtStart } from '../opening-rating'
import type { TestedTvKind } from '@filmes/engine/tv-kinds'
import type { TvFrame, TvTitle } from '@filmes/finder/live'
import { pinRefusal } from '@filmes/finder/pin-wait'
import type { PlaybackStarts } from '@filmes/finder/playback-start-gather'
import { startClock } from '@filmes/finder/start-intent'
import type { Action, Question, Receiver, Step } from '@filmes/finder/receiver'
import type { Taker, TvKey } from './keys'
import type { Player, Playing } from './player'
import type { Casa, NoCasa, Profile, TvSite } from './site'
import type { Listing } from './converted-sources'
import type { NoSource } from './sources'
import { Openings } from './openings'
import { type Named, type Unfinished, type View, Viewing } from './viewing'
import { whyNot, type Messages, type Words } from './words'

// What the page of a TV does with what the receiver heard and with the keys
// (#4025): the question before a title, the title itself, and why one did not
// play. It draws nothing: `shown` is what is on, and the buttons on it.

export type Button = { label: string; press: () => void }
export type Shown = {
  rating?: Viewing['brazilianRating']
  /** Over what plays, when something does. */
  question?: Question & { typed: number; trouble?: string }
  view?: View & { playing: Playing }
  /** The place in the film shows over the picture. */
  bar: boolean
  failure?: string
  /** The one the arrows are on is `at`, in rows of `row`. */
  buttons: Button[]
  at: number
  row: number
}
/** `name` is empty with nothing on. */
type Panel = { name: string; row: number; buttons: Button[] }

type Given = {
  /** Of whoever has a stage for each title; else they are of this one. */
  openings?: Openings
  receiver: Receiver
  say: (frames: TvFrame[]) => void
  site: Pick<TvSite, 'casa' | 'unlock' | 'lock' | 'asking'>
  player: Player
  capabilities: () => Promise<object>
  /** What a title watched whole here proves (#4028); none when the TV does not
   * say what it is. */
  kind?: TestedTvKind
  sources?: Listing
  unfinished?: Unfinished
  readMessages: Messages
  /** What it says otherwise of a title that does not play (#4029). */
  words?: Words
  /** The title's name, when whoever sent it said it. */
  named?: Named
  /** Of its first play, when the server gave one (#4334). */
  play?: string
  /** What measures its starts (#4326); without it, nothing does. */
  starts?: PlaybackStarts
  openedProfile?: (person: string) => void
  changed: () => void
}

const REPORT_MS = 2500
const BAR_MS = 4000
const DIGITS = 4
const LEAVES: readonly TvKey[] = ['back', 'home', 'stop']

/** Why nobody plays as `person` in this answer of the site. */
function refusal(read: Casa | 'out' | NoCasa, person: string) {
  if (read === 'out') return 'unauthorized'
  if ('error' in read) return read.error
  if (!read.profiles.some((each) => each.person === person)) return 'unknown'
  if (!read.playback) return 'playback_off'
  if (read.playbackTerms?.pending.includes(person)) return 'playback_terms'
  return undefined
}
/** Where an arrow goes from `at`, among `count` buttons in rows of `row`. */
function moved(at: number, key: TvKey, row: number, count: number) {
  const by: Partial<Record<TvKey, number>> = {
    left: at % row > 0 ? -1 : 0,
    right: at % row < row - 1 ? 1 : 0,
    up: -row,
    down: row,
  }
  const to = at + (by[key] ?? 0)
  return to < 0 || to >= count ? at : to
}
const isArrow = (key: TvKey) => ['left', 'right', 'up', 'down'].includes(key)

export class Stage implements Taker {
  private readonly _given: Given
  private _casa: Casa | undefined
  private readonly _openings: Openings
  private _session: Viewing | undefined
  private _rating = ratingAtStart()
  private _profile: Profile | undefined
  private _failure: string | undefined
  /** A PIN taken opened a profile, until the last viewing ends. */
  private _opened = false
  private _typed = ''
  private _trouble: string | undefined
  private _checking = false
  /** The last title sent: what was asked for one of before counts no more. */
  private _asked = 0
  /** When it arrived, or when the PIN it waited for was in. */
  private _intent: number | undefined
  private _bar: ReturnType<typeof setTimeout> | undefined
  private _at = 0
  /** Of what the arrows are in: another starts from its first button. */
  private _place = ''
  private readonly _pulse: ReturnType<typeof setInterval>
  private readonly _clock: ReturnType<typeof setInterval>

  constructor(given: Given) {
    this._given = given
    this._openings = given.openings ?? new Openings()
    this._pulse = setInterval(() => this.report(), REPORT_MS)
    this._clock = setInterval(() => {
      if (this._session) given.changed()
    }, 1000)
  }

  private _question = () => this._given.receiver.state().question
  report() {
    const { receiver, say } = this._given
    if (!this._session) return false
    say(receiver.report(this._session.report()))
    return true
  }
  private _run({ say: frames, act: action }: Step) {
    this._given.say(frames)
    if (action) this.act(action)
    this._given.changed()
  }
  /** What a PIN opened is closed once nothing plays by it. */
  private _relock() {
    if (!this._opened || this._session || this._checking || this._question())
      return
    this._opened = false
    void this._given.site.lock()
  }
  private _end = async (why?: string) => {
    const ending = this._session
    if (!ending) return
    this._session = undefined
    this._failure = why
    this._run(this._given.receiver.stopped())
    await ending.close()
    this._relock()
  }

  private async _look(person: string) {
    this._typed = ''
    this._trouble = undefined
    const { receiver, site } = this._given
    const asked = ++this._asked
    this._intent = startClock()
    const read = await site.casa()
    if (asked !== this._asked) return
    const error = refusal(read, person)
    if (error === undefined) this._casa = read as Casa
    else if (!this._session) this._failure = this._whyNot({ error, tried: 0 })
    this._run(
      receiver.known(error === undefined ? this._profileOf(person) : undefined),
    )
  }
  private _whyNot = (why: NoSource, episode = false) =>
    whyNot(why, this._given.readMessages, { episode, words: this._given.words })
  private _profileOf = (person: string) =>
    this._casa?.profiles.find((each) => each.person === person)
  private async _leave() {
    const asked = ++this._asked
    const kept = this._session ? await this._session.leave() : true
    if (asked !== this._asked) return
    this._run(this._given.receiver.left(kept))
    this._relock()
  }
  private _start(title: TvTitle, person: string) {
    const { receiver, site, changed, ...given } = this._given
    const profile = this._profileOf(person)!
    // It paused, and its place is kept already.
    void this._session?.close()
    this._failure = undefined
    const episode = title.episodeId !== undefined
    const session: Viewing = new Viewing({
      ...given,
      ask: site.asking,
      openings: this._openings,
      household: this._casa!.household,
      profile,
      title,
      asked: this._intent,
      changed: () => {
        if (this._session !== session) return
        changed()
        this.report()
      },
      advanced: (next) => receiver.advanced(next),
      invalidateChoices: receiver.invalidateChoices,
      over: (why?: NoSource) => {
        if (this._session === session)
          void this._end(why && this._whyNot(why, episode))
      },
    })
    this._rating = ratingAtStart()
    this._intent = undefined
    this._session = session
    this._profile = profile
    this._given.openedProfile?.(person)
    session.start()
    this.report()
  }

  private async _submit() {
    const question = this._question()
    const pin = this._typed
    if (!question || this._checking || pin.length < DIGITS) return
    const { receiver, site } = this._given
    this._typed = ''
    this._trouble = undefined
    this._checking = true
    this._intent = startClock()
    const said = await site.unlock(receiver.asks()!, pin)
    this._checking = false
    if (said === 'opened') this._opened = true
    // The title may have been taken back meanwhile.
    if (this._question() !== question) return this._relock()
    if (said === 'opened') return this._run(receiver.accept())
    this._trouble = pinRefusal(said)
    this._given.changed()
  }
  private _type(value: string) {
    if (this._checking) return
    this._typed = value.replace(/\D/g, '').slice(0, DIGITS)
    this._trouble = undefined
    this._given.changed()
    if (this._typed.length === DIGITS) void this._submit()
  }
  private _erase = () => this._type(this._typed.slice(0, -1))
  private _decline = () => this._run(this._given.receiver.decline())
  private _dismiss = () => {
    this._failure = undefined
    this._given.changed()
  }

  act(action: Action): void {
    switch (action.do) {
      case 'look':
        return void this._look(action.person)
      case 'leave':
        return void this._leave()
      case 'start':
        return this._start(action.title, action.person)
      case 'close':
        return void this._end()
      case 'submit':
        return void this._submit()
      case 'type':
        return this._type(action.value)
      case 'key':
        return void this.key(action.key)
      default:
        return this._play(action)
    }
  }
  /** What only a title that is on hears. */
  private _play(action: Action) {
    const session = this._session
    if (!session) return
    switch (action.do) {
      case 'seek':
        return session.seek(action.position)
      case 'cancel':
      case 'play':
      case 'pause':
      case 'next':
        return session[action.do]()
      default:
        return this._pick(session, action)
    }
  }

  private _pick(session: Viewing, action: Action) {
    switch (action.do) {
      case 'quality':
      case 'source':
        return void session.select(action.do, action.value)
      case 'audio':
        return session.hear(action.value)
      case 'choose':
        return session.choose(action.value)
      default:
        return this._subtitle(session, action)
    }
  }
  private _subtitle(session: Viewing, action: Action) {
    switch (action.do) {
      case 'subtitleScale':
      case 'subtitleDelay':
        return session.adjustSubtitle(action.do, action.value)
      case 'subtitleReset':
        return session.adjustSubtitle(action.do)
      case 'subtitleUndo':
        return session.undoSubtitle()
      case 'subtitles':
        return session.subtitles(action.value)
    }
  }

  /** The buttons on the screen, which the pointer of a TV also reaches. */
  private _panel(): Panel {
    const question = this._question()
    if (question) return this._pad()
    if (this._session) return this._over(this._session)
    if (this._failure === undefined) return { name: '', row: 1, buttons: [] }
    const back = { label: 'Voltar', press: this._dismiss }
    return { name: 'failure', row: 1, buttons: [back] }
  }
  private _pad(): Panel {
    const digit = (each: string) => ({
      label: each,
      press: () => this._type(this._typed + each),
    })
    const buttons = [
      ...'123456789'.split('').map(digit),
      { label: 'Cancelar', press: this._decline },
      digit('0'),
      { label: 'Apagar', press: this._erase },
    ]
    return { name: 'pin', row: 3, buttons }
  }
  /** Over what plays. */
  private _over({ view, play, next, choose }: Viewing): Panel {
    const now = view()
    const leaves = (label: string) => ({ label, press: () => void this._end() })
    const asked = 'asks' in now ? now.asks.languages : []
    const choices = asked
      .map(({ label }) => ({ label, press: () => choose(label) }))
      .concat(leaves('Cancelar'))
    const all: Record<View['at'], Button[]> = {
      loading: choices,
      sound: [{ label: 'Começar', press: play }],
      next: [{ label: 'Assistir agora', press: next }, leaves('Voltar')],
      playing: [],
      ask: choices,
    }
    // They wrap as they fit: left and right go through them all.
    return { name: now.at, row: asked.length + 2, buttons: all[now.at] }
  }

  private _showBar() {
    clearTimeout(this._bar)
    this._bar = setTimeout(() => {
      this._bar = undefined
      this._given.changed()
    }, BAR_MS)
  }
  /** Back takes the last digit first, and then what is on the top. */
  private _goBack(key: TvKey) {
    const question = this._question()
    if (question && this._typed && key === 'back') this._erase()
    else if (question) this._decline()
    else if (this._session) void this._end()
    else this._dismiss()
  }
  /** A key of the TV, or of the phone. False when it is the browser's. */
  key(key: TvKey): boolean {
    const { name, row, buttons } = this._panel()
    if (!name) return false
    if (name !== this._place) this._at = 0
    this._place = name
    if (LEAVES.includes(key)) this._goBack(key)
    else if (buttons.length > 0 && isArrow(key))
      this._at = moved(this._at, key, row, buttons.length)
    else if (buttons.length > 0 && key === 'ok') buttons[this._at]!.press()
    else if (!this._question()) this._session?.key(key)
    this._showBar()
    this._given.changed()
    return true
  }
  /** A digit of a remote that has them. */
  digit(value: string) {
    if (this._question()) this._type(this._typed + value)
  }

  private _viewed(session: Viewing) {
    const view = { ...session.view(), playing: session.now() }
    const quiet = this._bar === undefined && view.playing.playing
    const playing =
      view.at === 'playing' && view.playing.playing && !view.playing.buffering
    const rating = session.brazilianRating
    const clear = quiet && !view.pick && !this._question() && Boolean(rating)
    return {
      view,
      bar: view.at === 'playing' && !quiet,
      rating: this._rating(playing, clear) ? rating : undefined,
    }
  }
  shown(): Shown {
    const question = this._question()
    const { name, row, buttons } = this._panel()
    return {
      ...(question && {
        question: {
          ...question,
          typed: this._typed.length,
          trouble: this._trouble,
        },
      }),
      ...(this._session ? this._viewed(this._session) : { bar: false }),
      failure: this._failure,
      buttons,
      at: name === this._place ? this._at : 0,
      row,
    }
  }
  /** Whether something is on. */
  busy = () => this._panel().name !== ''
  /** Whoever watches, for the look of the subtitles. */
  profile = () => {
    const profile = this._profile
    const subtitleScale = this._session?.subtitleScale
    if (!profile || subtitleScale === undefined) return profile
    return {
      ...profile,
      playbackProfile: { ...profile.playbackProfile, subtitleScale },
    }
  }
  /** The page may be going away. */
  keep = () => void this._session?.save()
  /** Resolves once the place of what played is kept. */
  close() {
    clearInterval(this._pulse)
    clearInterval(this._clock)
    return this._end()
  }
}
