import { type Receiver, receiver } from '@filmes/finder/receiver'
import type { TvFrame, TvReply, TvTitle } from '@filmes/finder/live'
import { CAST_CHANNEL, CAST_RECEIVER } from '#/content/cast'
import { CAST_CAPABILITIES, CAST_HEIGHT, castPlays } from './cast-files'
import { titleSources } from './converted-sources'
import type { Player } from './player'
import { asker, askingBy, type Casa } from './site'
import { Stage } from './stage'
import type { Named } from './viewing'
import { wait } from './wait'

// Finder's receiver on a Chromecast (#4029): the page of a TV with the Cast
// channel in place of the socket, no remote of its own, and the grant of each
// title in place of a pairing. `main.ts` starts it only on the receiver's page.
// Google's script comes in the page (`platform/tv-page.ts`).

/** What this uses of `cast.framework.CastReceiverContext`. */
export type CastReceiver = {
  start: (options: object) => void
  stop: () => void
  addCustomMessageListener: (
    channel: string,
    heard: (event: { data: unknown }) => void,
  ) => void
  /** With no sender named, to all of them. */
  sendCustomMessage: (
    channel: string,
    sender: undefined,
    message: object,
  ) => void
  addEventListener: (type: string, heard: () => void) => void
}

/** The one remote there is: whoever is in the Cast session. */
const SENDER = 'site'
/** What the site hears; the rest is for the server of the live connection. */
const TOLD: readonly string[] = ['title', 'screen', 'state', 'idle']
/** What the site may say while a title is on. */
const HEARD: readonly string[] = [
  'play',
  'pause',
  'seek',
  'next',
  'cancel',
  'quality',
  'source',
  'audio',
  'subtitles',
  'subtitleScale',
  'subtitleDelay',
  'subtitleReset',
  'key',
  'choose',
]
/** With nothing on for this long, the TV goes back to its own screen. */
const IDLE_MS = 5 * 60_000
/** A place that does not get through does not hold the next title longer. */
const LAST_PLACE_MS = 5000

const WORDS = {
  unauthorized:
    'A transmissão terminou. No Finder, transmita o título de novo.',
  unknown: 'A transmissão terminou. No Finder, transmita o título de novo.',
}

type Sent = TvTitle & { code?: string; named?: Named }
type Show = {
  casting: (opening?: boolean) => void
  stage: (shown: ReturnType<Stage['shown']>) => void
}
type Given = {
  context: CastReceiver
  player: Player
  show: Show
  /** The subtitles are drawn by this profile's look. */
  dress: (profile: Casa['profiles'][number]) => void
  /** What plays a converted file; a test brings its own. */
  film?: Parameters<typeof titleSources>[2]
  request?: typeof fetch
}

/** The title is resolved for this device, whatever the profile asks for. */
function forDevice(casa: Casa): Casa {
  const within = (height: number) =>
    height > 0 ? Math.min(height, CAST_HEIGHT) : CAST_HEIGHT
  const profiles = casa.profiles.map((profile) => ({
    ...profile,
    playbackProfile: {
      ...profile.playbackProfile,
      maxResolution: within(profile.playbackProfile.maxResolution),
    },
  }))
  return { ...casa, profiles }
}

class CastTv {
  private readonly _given: Given
  private readonly _ask: ReturnType<typeof asker>
  private _on: { stage: Stage; tv: Receiver } | undefined
  /** What it plays, or played last. */
  private _title: TvTitle | undefined
  /** What a site that comes back is told. */
  private _frame: TvFrame = { type: 'idle' }
  // A new grant creates another receiver on the same channel.
  private _generation = 0
  private _screen: TvFrame | undefined
  /** One title at a time, each with its own grant. */
  private _turn: Promise<void> = Promise.resolve()
  private _idle: ReturnType<typeof setTimeout> | undefined

  constructor(given: Given) {
    this._given = given
    this._ask = asker(CAST_RECEIVER, given.request)
  }

  start() {
    const { context, show } = this._given
    context.addCustomMessageListener(CAST_CHANNEL, ({ data }) =>
      this._heard(data),
    )
    // A site that came back, as after a reload, hears where it is.
    context.addEventListener('senderconnected', () =>
      this._heard({ type: 'hello' }),
    )
    context.addEventListener('shutdown', () => void this._leave())
    context.start({
      // The page has its own `<video>`, which Google's player does not touch.
      skipPlayersLoad: true,
      // Google counts only what its own player plays.
      disableIdleTimeout: true,
      customNamespaces: { [CAST_CHANNEL]: 'JSON' },
    })
    show.casting()
    this._rest(false)
  }

  private _say = (frames: TvFrame[]) => {
    for (const each of frames) {
      const nothing = each.type === 'viewing' && each.attendees.length === 0
      const said: TvFrame = nothing ? this._nothing() : each
      if (TOLD.indexOf(said.type) < 0) continue
      this._remember(said)
      this._given.context.sendCustomMessage(CAST_CHANNEL, undefined, said)
    }
  }
  /** Invitations are answered once. A reconnect replays the screen and playback. */
  private _remember(said: TvFrame) {
    if (said.type === 'state') this._generation = said.generation
    if (said.type === 'idle' && said.loading) {
      const { choices: _, ...title } = said.loading
      this._title = title
    }
    if (said.type === 'screen') this._screen = said
    else if (said.type !== 'title') this._frame = said
  }
  /** Nothing is on; when a title did not open, which and why (#4174). */
  private _nothing(): TvFrame {
    const why = this._on?.stage.shown().failure
    if (why === undefined || !this._title) return { type: 'idle' }
    return { type: 'idle', failed: { ...this._title, why } }
  }
  private _refuse() {
    this._given.show.casting()
    this._rest(false)
    this._say([
      { type: 'title', controller: SENDER, answer: 'declined' },
      { type: 'idle' },
    ])
  }

  private _rest(playing: boolean) {
    if (playing) {
      clearTimeout(this._idle)
      this._idle = undefined
    } else
      this._idle = this._idle ?? setTimeout(() => void this._over(), IDLE_MS)
  }
  private _draw = () => {
    if (!this._on) return
    const { stage } = this._on
    const { show, dress } = this._given
    const shown = stage.shown()
    this._rest(shown.view !== undefined)
    if (!stage.busy()) return show.casting()
    const profile = stage.profile()
    if (profile) dress(profile)
    // There is no remote for them: the site has its own.
    show.stage({ ...shown, buttons: [] })
  }
  private _hear(message: TvReply) {
    if (!this._on) return
    const { tv, stage } = this._on
    const step = tv.receive(message)
    this._say(step.say)
    if (step.act) stage.act(step.act)
    this._draw()
  }

  /** Ends what plays, its place kept, and the grant it had. */
  private async _leave() {
    const ending = this._on
    if (!ending) return
    const kept = ending.stage.close()
    this._on = undefined
    await Promise.race([kept, wait(LAST_PLACE_MS)])
    await this._ask('sair')
  }
  /** Nothing plays here any more: the device takes the page away. */
  private async _over() {
    await this._leave()
    this._given.context.stop()
  }

  private async _play({ code, named, ...title }: Sent) {
    this._given.show.casting(true)
    this._rest(true)
    await this._leave()
    const answer = await this._ask('receber', { body: { code } })
    if (answer?.status !== 200) {
      console.warn('Cast: code', answer?.status ?? 'no answer')
      return this._refuse()
    }
    const casa = forDevice(answer.body as Casa)
    const tv = receiver(casa.household, Date.now, this._generation)
    this._on = { stage: this._staged(casa, tv, named), tv }
    const remotes = [{ id: SENDER, name: '', connected: true }]
    this._hear({ type: 'opened', id: CAST_RECEIVER, remotes })
    const [{ person }] = casa.profiles as [Casa['profiles'][number]]
    this._hear({ ...title, type: 'title', chooser: person, controller: SENDER })
  }
  private _staged(casa: Casa, tv: Receiver, named?: Named) {
    const { player, film } = this._given
    const ask = askingBy(this._ask)
    return new Stage({
      receiver: tv,
      say: this._say,
      site: {
        casa: () => Promise.resolve(casa),
        // Whoever sent it opened the profile there, and no PIN is asked here.
        unlock: () => Promise.resolve(null),
        lock: () => Promise.resolve(null),
        // A late result from the previous title must never make a follow-up
        // request with the new grant's cookie.
        asking: (action, body, cancel) =>
          this._on?.tv === tv
            ? ask(action, body, cancel)
            : Promise.resolve(null),
      },
      player,
      capabilities: () => Promise.resolve(CAST_CAPABILITIES),
      sources: (asking, body) => titleSources(asking, body, film, castPlays),
      kind: CAST_RECEIVER,
      words: WORDS,
      named,
      changed: this._draw,
    })
  }

  private _heard(data: unknown) {
    const message = data as { type: string }
    if (message.type === 'hello')
      return this._say(
        this._screen ? [this._screen, this._frame] : [this._frame],
      )
    if (message.type === 'title') {
      const sent = message as unknown as Sent
      this._turn = this._turn.then(() => this._play(sent))
    } else if (HEARD.indexOf(message.type) >= 0) this._hear(message as TvReply)
  }
}
export const castTv = (given: Given) => new CastTv(given).start()
