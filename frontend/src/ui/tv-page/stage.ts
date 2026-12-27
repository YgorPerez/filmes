import type { TestedTvKind } from '@filmes/engine/tv-kinds'
import type { TvFrame, TvTitle } from '@filmes/finder/live'
import { pinRefusal } from '@filmes/finder/pin-wait'
import type { Action, Question, Receiver, Step } from '@filmes/finder/receiver'
import type { Taker, TvKey } from './keys'
import type { Player, Playing } from './player'
import type { Casa, Profile, TvSite } from './site'
import type { Listing } from './converted-sources'
import type { NoSource } from './sources'
import { type Named, type View, Viewing } from './viewing'
import { whyNot, type Words } from './words'

// What the page of a TV does with what the receiver heard and with the keys
// (#4025): the question before a title, the title itself, and why one did not
// play. It draws nothing: `shown` is what is on, and the buttons on it.

export type Button = { label: string; press: () => void }
export type Shown = {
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
  receiver: Receiver
  say: (frames: TvFrame[]) => void
  site: Pick<TvSite, 'casa' | 'unlock' | 'lock' | 'asking'>
  player: Player
  capabilities: () => Promise<object>
  /** What a title watched whole here proves (#4028); none when the TV does not
   * say what it is. */
  kind?: TestedTvKind
  sources?: Listing
  /** What it says otherwise of a title that does not play (#4029). */
  words?: Words
  /** The title's name, when whoever sent it said it. */
  named?: Named
  changed: () => void
}

const REPORT_MS = 2500
const BAR_MS = 4000
const DIGITS = 4
const LEAVES: readonly TvKey[] = ['back', 'home', 'stop']

/** Why nobody plays as `person` in this answer of the site. */
function refusal(read: Casa | 'out' | null, person: string) {
  if (read === null) return 'network_error'
  if (read === 'out') return 'unauthorized'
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
  readonly #given: Given
  #casa: Casa | undefined
  #session: Viewing | undefined
  #profile: Profile | undefined
  #failure: string | undefined
  /** A PIN taken opened a profile, until the last viewing ends. */
  #opened = false
  #typed = ''
  #trouble: string | undefined
  #checking = false
  #bar: ReturnType<typeof setTimeout> | undefined
  #at = 0
  /** Of what the arrows are in: another starts from its first button. */
  #place = ''
  readonly #pulse: ReturnType<typeof setInterval>
  readonly #clock: ReturnType<typeof setInterval>

  constructor(given: Given) {
    this.#given = given
    this.#pulse = setInterval(() => this.#report(), REPORT_MS)
    this.#clock = setInterval(() => {
      if (this.#session) given.changed()
    }, 1000)
  }

  #question = () => this.#given.receiver.state().question
  #report() {
    const { receiver, say } = this.#given
    if (this.#session) say(receiver.report(this.#session.report()))
  }
  #run({ say: frames, act: action }: Step) {
    this.#given.say(frames)
    if (action) this.act(action)
    this.#given.changed()
  }
  /** What a PIN opened is closed once nothing plays by it. */
  #relock() {
    if (!this.#opened || this.#session || this.#checking || this.#question())
      return
    this.#opened = false
    void this.#given.site.lock()
  }
  #end = async (why?: string) => {
    const ending = this.#session
    if (!ending) return
    this.#session = undefined
    this.#failure = why
    this.#run(this.#given.receiver.stopped())
    await ending.close()
    this.#relock()
  }

  async #look(person: string) {
    this.#typed = ''
    this.#trouble = undefined
    const { receiver, site } = this.#given
    const read = await site.casa()
    const error = refusal(read, person)
    if (error === undefined) this.#casa = read as Casa
    else if (!this.#session) this.#failure = this.#whyNot({ error, tried: 0 })
    this.#run(
      receiver.known(error === undefined ? this.#profileOf(person) : undefined),
    )
  }
  #whyNot = (why: NoSource, episode = false) =>
    whyNot(why, { episode, words: this.#given.words })
  #profileOf = (person: string) =>
    this.#casa?.profiles.find((each) => each.person === person)
  async #leave() {
    const kept = this.#session ? await this.#session.leave() : true
    this.#run(this.#given.receiver.left(kept))
    this.#relock()
  }
  #start(title: TvTitle, person: string) {
    const { receiver, site, changed, ...given } = this.#given
    const profile = this.#profileOf(person)!
    // It paused, and its place is kept already.
    void this.#session?.close()
    this.#failure = undefined
    const episode = title.episodeId !== undefined
    const session: Viewing = new Viewing({
      ...given,
      ask: site.asking,
      household: this.#casa!.household,
      profile,
      title,
      changed: () => {
        if (this.#session !== session) return
        changed()
        this.#report()
      },
      advanced: (next) => receiver.advanced(next),
      over: (why?: NoSource) => {
        if (this.#session === session)
          void this.#end(why && this.#whyNot(why, episode))
      },
    })
    this.#session = session
    this.#profile = profile
    session.start()
    this.#report()
  }

  async #submit() {
    const question = this.#question()
    const pin = this.#typed
    if (!question?.pin || this.#checking || pin.length < DIGITS) return
    const { receiver, site } = this.#given
    this.#typed = ''
    this.#trouble = undefined
    this.#checking = true
    const said = await site.unlock(receiver.asks()!, pin)
    this.#checking = false
    if (said === 'opened') this.#opened = true
    // The title may have been taken back meanwhile.
    if (this.#question() !== question) return this.#relock()
    if (said === 'opened') return this.#run(receiver.accept())
    this.#trouble = pinRefusal(said)
    this.#given.changed()
  }
  #type(value: string) {
    if (this.#checking) return
    this.#typed = value.replace(/\D/g, '').slice(0, DIGITS)
    this.#trouble = undefined
    this.#given.changed()
    if (this.#typed.length === DIGITS) void this.#submit()
  }
  #erase = () => this.#type(this.#typed.slice(0, -1))
  #accept = () => this.#run(this.#given.receiver.accept())
  #decline = () => this.#run(this.#given.receiver.decline())
  #dismiss = () => {
    this.#failure = undefined
    this.#given.changed()
  }

  act(action: Action): void {
    switch (action.do) {
      case 'look':
        return void this.#look(action.person)
      case 'leave':
        return void this.#leave()
      case 'start':
        return this.#start(action.title, action.person)
      case 'close':
        return void this.#end()
      case 'submit':
        return void this.#submit()
      case 'type':
        return this.#type(action.value)
      case 'key':
        return void this.key(action.key)
      default:
        return this.#play(action)
    }
  }
  /** What only a title that is on hears. */
  #play(action: Action) {
    switch (action.do) {
      case 'seek':
        return this.#session?.seek(action.position)
      case 'source':
        return void this.#session?.source(action.value)
      case 'audio':
        return this.#session?.hear(action.value)
      case 'subtitleScale':
      case 'subtitleDelay':
        return this.#session?.adjustSubtitle(action.do, action.value)
      case 'subtitleReset':
        return this.#session?.adjustSubtitle(action.do)
      case 'subtitles':
        return this.#session?.subtitles(action.value)
      case 'choose':
        return this.#session?.choose(action.value)
      case 'cancel':
        return this.#session?.cancel()
      case 'play':
      case 'pause':
      case 'next':
        return this.#session?.[action.do]()
    }
  }

  /** The buttons on the screen, which the pointer of a TV also reaches. */
  #panel(): Panel {
    const question = this.#question()
    if (question) return question.pin ? this.#pad() : this.#choice()
    if (this.#session) return this.#over(this.#session)
    if (this.#failure === undefined) return { name: '', row: 1, buttons: [] }
    const back = { label: 'Voltar', press: this.#dismiss }
    return { name: 'failure', row: 1, buttons: [back] }
  }
  #pad(): Panel {
    const digit = (each: string) => ({
      label: each,
      press: () => this.#type(this.#typed + each),
    })
    const buttons = [
      ...'123456789'.split('').map(digit),
      { label: 'Cancelar', press: this.#decline },
      digit('0'),
      { label: 'Apagar', press: this.#erase },
    ]
    return { name: 'pin', row: 3, buttons }
  }
  #choice(): Panel {
    const buttons = [
      { label: 'Assistir', press: this.#accept },
      { label: 'Agora não', press: this.#decline },
    ]
    return { name: 'replace', row: 2, buttons }
  }
  /** Over what plays. */
  #over({ view, play, next, choose }: Viewing): Panel {
    const now = view()
    const leaves = (label: string) => ({ label, press: () => void this.#end() })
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

  #showBar() {
    clearTimeout(this.#bar)
    this.#bar = setTimeout(() => {
      this.#bar = undefined
      this.#given.changed()
    }, BAR_MS)
  }
  /** Back takes the last digit first, and then what is on the top. */
  #goBack(key: TvKey) {
    const question = this.#question()
    if (question?.pin && this.#typed && key === 'back') this.#erase()
    else if (question) this.#decline()
    else if (this.#session) void this.#end()
    else this.#dismiss()
  }
  /** A key of the TV, or of the phone. False when it is the browser's. */
  key(key: TvKey): boolean {
    const { name, row, buttons } = this.#panel()
    if (!name) return false
    if (name !== this.#place) this.#at = 0
    this.#place = name
    if (LEAVES.includes(key)) this.#goBack(key)
    else if (buttons.length > 0 && isArrow(key))
      this.#at = moved(this.#at, key, row, buttons.length)
    else if (buttons.length > 0 && key === 'ok') buttons[this.#at]!.press()
    else if (!this.#question()) this.#session?.key(key)
    this.#showBar()
    this.#given.changed()
    return true
  }
  /** A digit of a remote that has them. */
  digit(value: string) {
    if (this.#question()?.pin) this.#type(this.#typed + value)
  }

  #viewed(session: Viewing) {
    const view = { ...session.view(), playing: session.now() }
    const quiet = this.#bar === undefined && view.playing.playing
    return { view, bar: view.at === 'playing' && !quiet }
  }
  shown(): Shown {
    const question = this.#question()
    const { name, row, buttons } = this.#panel()
    return {
      ...(question && {
        question: {
          ...question,
          typed: this.#typed.length,
          trouble: this.#trouble,
        },
      }),
      ...(this.#session ? this.#viewed(this.#session) : { bar: false }),
      failure: this.#failure,
      buttons,
      at: name === this.#place ? this.#at : 0,
      row,
    }
  }
  /** Whether something is on. */
  busy = () => this.#panel().name !== ''
  /** Whoever watches, for the look of the subtitles. */
  profile = () => {
    const profile = this.#profile
    const subtitleScale = this.#session?.subtitleScale
    if (!profile || subtitleScale === undefined) return profile
    return {
      ...profile,
      playbackProfile: { ...profile.playbackProfile, subtitleScale },
    }
  }
  /** The page may be going away. */
  keep = () => void this.#session?.save()
  /** Resolves once the place of what played is kept. */
  close() {
    clearInterval(this.#pulse)
    clearInterval(this.#clock)
    return this.#end()
  }
}
