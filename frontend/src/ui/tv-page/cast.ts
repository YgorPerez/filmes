import { type Receiver, receiver } from '@filmes/finder/receiver'
import { measure } from '@filmes/finder/playback-start-guard'
import { isTold, startOutbox } from '@filmes/finder/playback-start-report'
import { startClock } from '@filmes/finder/start-intent'
import {
  sameTitle,
  type TvFrame,
  type TvReply,
  type TvTitle,
} from '@filmes/finder/live'
import { motorReceiver } from './cast-motor'
import { CAST_CHANNEL, CAST_RECEIVER, type MotorReply } from '#/content/cast'
import { CAST_CAPABILITIES, castPlays } from './cast-files'
import { titleSources } from './converted-sources'
import type { Player } from './player'
import { castHeight } from './request'
import {
  type Answer,
  answered,
  asker,
  askingBy,
  type Casa,
  isRead,
} from './site'
import { receiverStarts, type Got } from './receiver-starts'
import type { StartStamp } from '../cast-start'
import { Stage } from './stage'
import type { Named, Unfinished } from './viewing'
import { Openings } from './openings'
import type { Messages } from './words'
import { wait } from './wait'

// Finder's receiver on a Chromecast (#4029): the page of a TV with the Cast
// channel in place of the socket, no remote of its own, and the grant of each
// title in place of a pairing. `main.ts` loads it only on the receiver's page.
// Google's script comes in the page (`platform/tv-page.ts`).

/** What this uses of `cast.framework.CastReceiverContext`. */
export type CastReceiver = {
  start: (options: object) => void
  stop: () => void
  addCustomMessageListener: (
    channel: string,
    heard: (event: { data: unknown; senderId?: string }) => void,
  ) => void
  /** With no sender named, to all of them. */
  sendCustomMessage: (
    channel: string,
    sender: string | undefined,
    message: object,
  ) => void
  addEventListener: (
    type: string,
    heard: (event?: { senderId?: string }) => void,
  ) => void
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
  'subtitleUndo',
  'key',
  'choose',
]
/** With nothing on for this long, the TV goes back to its own screen. */
const IDLE_MS = 5 * 60_000
/** A place that does not get through does not hold the next title longer. */
const LAST_PLACE_MS = 5000

const ENDED = 'A transmissão terminou. No Finder, transmita o título de novo.'
const WORDS = { unauthorized: ENDED, unknown: ENDED }

/** `replace`: whether its sender said yes to replacing what is on (#4921). A
 * page from before asked too, and does not say it. */
type Sent = TvTitle & {
  motor?: boolean
  code?: string
  named?: Named
  replace?: boolean
  start?: StartStamp
}
type Show = {
  casting: (opening?: boolean) => void
  stage: (shown: ReturnType<Stage['shown']>) => void
}
type Given = {
  readMessages: Messages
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
function forDevice(casa: Casa) {
  // This grant is fresh JSON, owned only by this receiver.
  for (const { playbackProfile } of casa.profiles)
    playbackProfile.maxResolution = castHeight(playbackProfile.maxResolution)
  return casa
}

export function castTv({
  readMessages,
  context,
  show,
  dress,
  request,
  player,
  film,
}: Given) {
  const grant = asker(CAST_RECEIVER, request)
  const ask = askingBy(grant)
  let motor: ReturnType<typeof motorReceiver> | undefined
  const openings = new Openings()
  const noAnswer = () => Promise.resolve(null)
  let on: { stage: Stage; tv: Receiver } | undefined
  /** What it plays, or played last. */
  let lastTitle: TvTitle | undefined
  /** What a site that comes back is told. */
  let frame: TvFrame = { type: 'idle' }
  // A new grant creates another receiver on the same channel.
  let generation = 0
  let screen: TvFrame | undefined
  /** For as long as this page is open. */
  const unfinished: Unfinished = {}
  /** One title at a time, each with its own grant. */
  let turn: Promise<void> = Promise.resolve()
  /** The last title sent, while it has the TV: whose it is, and whether it is
   * still on its way to the stage. */
  let holder:
    | {
        sent: Sent
        sender?: string
        coming: boolean
        got: Got | undefined
      }
    | undefined
  /** Calls off the code of a title that gave its place meanwhile. */
  let claiming: AbortController | undefined
  let idle: ReturnType<typeof setTimeout> | undefined

  function say(frames: TvFrame[]) {
    for (const each of frames) {
      const empty = each.type === 'viewing' && each.attendees.length === 0
      const said: TvFrame = empty ? nothing() : each
      if (!TOLD.includes(said.type)) continue
      remember(said)
      // The other senders did not ask.
      tell(said, said.type === 'title' ? holder?.sender : undefined)
    }
  }
  const tell = (message: object, sender?: string) =>
    context.sendCustomMessage(CAST_CHANNEL, sender, message)
  /** Invitations are answered once. A reconnect replays the screen and playback. */
  function remember(said: TvFrame) {
    if (said.type === 'state') generation = said.generation
    if (said.type === 'idle' && said.loading) {
      const { choices: _, pick: __, ...loading } = said.loading
      lastTitle = loading
    }
    if (said.type === 'screen') screen = said
    else if (said.type !== 'title') frame = said
  }
  /** Nothing is on; when a title did not open, which and why (#4174). */
  function nothing(): TvFrame {
    const why = on?.stage.shown().failure
    if (why === undefined || !lastTitle) return { type: 'idle' }
    return { type: 'idle', failed: { ...lastTitle, why } }
  }
  function refuse() {
    show.casting()
    rest(false)
    say([
      { type: 'title', controller: SENDER, answer: 'declined' },
      { type: 'idle' },
    ])
    holder = undefined
  }

  function rest(playing: boolean) {
    if (playing) {
      clearTimeout(idle)
      idle = undefined
    } else if (idle === undefined) idle = setTimeout(() => void over(), IDLE_MS)
  }
  function draw() {
    if (!on) return
    const { stage } = on
    const shown = stage.shown()
    rest(shown.view !== undefined)
    if (!stage.busy()) return show.casting()
    const profile = stage.profile()
    if (profile) dress(profile)
    // There is no remote for them: the site has its own.
    show.stage({ ...shown, buttons: [] })
  }
  function hear(message: TvReply) {
    if (!on) return
    const { tv, stage } = on
    const step = tv.receive(message)
    say(step.say)
    if (step.act) stage.act(step.act)
    draw()
  }

  /** Ends what plays, its place kept, and the grant it had. */
  async function leave() {
    if (!on) return
    const kept = on.stage.close()
    motor?.close()
    motor = undefined
    on = undefined
    await Promise.race([kept, wait(LAST_PLACE_MS)])
    await grant('sair')
  }
  /** Nothing plays here any more: the device takes the page away. */
  async function over() {
    await leave()
    context.stop()
  }

  async function play(mine: NonNullable<typeof holder>) {
    if (holder !== mine) return
    const {
      code,
      motor: available,
      named,
      replace: _,
      start: __,
      ...title
    } = mine.sent
    show.casting(true)
    rest(true)
    await leave()
    if (holder !== mine) return
    claiming = new AbortController()
    const answer = await grant('receber', {
      body: {
        code,
        film: title.episodeId === undefined ? title.film : undefined,
      },
      cancel: claiming,
    })
    if (holder !== mine) return
    mine.coming = false
    if (!isRead(answer)) {
      console.warn('Cast: code', answered(answer))
      return refuse()
    }
    const granted = answer.body as Casa & { place?: Answer; play?: string }
    const casa = forDevice(granted)
    const tv = receiver(casa.household, Date.now, generation)
    if (available && mine.sender)
      motor = motorReceiver((message) => tell(message, mine.sender))
    on = { stage: staged(granted, tv, mine.got, named), tv }
    const remotes = [{ id: SENDER, name: '', connected: true }]
    hear({ type: 'opened', id: CAST_RECEIVER, remotes })
    const [{ person }] = casa.profiles as [Casa['profiles'][number]]
    hear({ ...title, type: 'title', chooser: person, controller: SENDER })
  }
  function staged(
    { place, play: first, ...casa }: Casa & { place?: Answer; play?: string },
    tv: Receiver,
    got: Got | undefined,
    named?: Named,
  ) {
    const sender = holder?.sender
    let previous = got?.id
    return new Stage({
      play: first,
      openings,
      receiver: tv,
      say,
      site: {
        casa: () => Promise.resolve(casa),
        // Whoever sent it opened the profile there, and no PIN is asked here.
        unlock: noAnswer,
        lock: noAnswer,
        // A late result from the previous title must never make a follow-up
        // request with the new grant's cookie.
        asking: (action, body, cancel) => {
          if (on?.tv !== tv) return noAnswer()
          // Only the first read. Writes and retries always go to the site.
          if (place && action === 'posicao' && !('position' in body)) {
            const first = place
            place = undefined
            return Promise.resolve(first)
          }
          return ask(action, body, cancel)
        },
      },
      player,
      capabilities: () => Promise.resolve(CAST_CAPABILITIES),
      sources: (asking, body) =>
        titleSources(asking, body, film, castPlays, motor?.probe),
      kind: CAST_RECEIVER,
      unfinished,
      readMessages,
      words: WORDS,
      named,
      starts: receiverStarts(
        got,
        startOutbox('receiver', async (start) =>
          isTold((await grant('desfecho', { body: { start } }))?.status),
        ),
        (code) => {
          if (previous && sender)
            measure(() =>
              tell({ type: 'playback-code', previous, code }, sender),
            )
          previous = code
        },
      ),
      changed: draw,
    })
  }

  function replay() {
    if (screen) say([screen])
    if (!on?.stage.report()) say([frame])
  }
  /** Whether a title is on, or on its way. One that ended, or did not open,
   * gives its place to nobody. */
  const holds = () =>
    holder?.coming === true || on?.stage.shown().view !== undefined
  function take(sent: Sent, sender?: string) {
    const old = holds() ? holder : undefined
    if (old && sent.replace === false)
      return tell({ type: 'title', controller: SENDER, answer: 'busy' }, sender)
    if (old) gavePlace(old, sent, sender)
    const got = gets(sent, sender)
    const mine = { sent, sender, coming: true, got }
    holder = mine
    claiming?.abort()
    turn = turn.then(() => play(mine))
  }
  /** The clocks of the two never meet: the site's comes in the title and this
   * one's goes back at once, which is all that places here what she waits for
   * there (#4328). A page from before sends none. */
  function gets({ start }: Sent, sender?: string): Got | undefined {
    if (typeof start?.id !== 'string' || typeof start.sent !== 'number') return
    const { id, sent } = start
    return measure(() => {
      const received = startClock()
      tell({ type: 'start', id, sent: received }, sender)
      return { id, message: { sent, received } }
    })
  }
  /** Whoever sent the old title hears that another took its place. */
  function gavePlace(
    { sent: old, sender: whose }: NonNullable<typeof holder>,
    next: Sent,
    sender?: string,
  ) {
    if (whose === sender && sameTitle(old, next)) return
    const { film, episodeId, season, episode } = old
    const title = { film, episodeId, season, episode }
    tell({ ...title, type: 'replaced' }, whose)
  }
  function heard(data: unknown, sender?: string) {
    const message = data as { type: string }
    if (message.type === 'motorReply' && sender === holder?.sender)
      return motor?.hear(data as MotorReply)
    if (message.type === 'hello') return replay()
    if (message.type === 'title') take(message as unknown as Sent, sender)
    else if (HEARD.includes(message.type)) hear(message as TvReply)
  }
  context.addCustomMessageListener(CAST_CHANNEL, ({ data, senderId }) =>
    heard(data, senderId),
  )
  // A site that came back, as after a reload, hears where it is.
  context.addEventListener('senderconnected', replay)
  context.addEventListener('senderdisconnected', (event) => {
    if (event?.senderId === holder?.sender) motor?.close()
  })
  context.addEventListener('shutdown', () => void leave())
  context.start({
    // The page has its own `<video>`, which Google's player does not touch.
    skipPlayersLoad: true,
    // Google counts only what its own player plays.
    disableIdleTimeout: true,
    customNamespaces: { [CAST_CHANNEL]: 'JSON' },
  })
  show.casting()
  rest(false)
}
