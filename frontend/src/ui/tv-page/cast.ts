import { type Receiver, receiver } from '@filmes/finder/receiver'
import type { TvFrame, TvReply, TvTitle } from '@filmes/finder/live'
import { CAST_CHANNEL, CAST_RECEIVER } from '#/content/cast'
import { CAST_CAPABILITIES, CAST_HEIGHT, castPlays } from './cast-files'
import { titleSources } from './converted-sources'
import type { Player } from './player'
import { asker, askingBy, type Casa } from './site'
import { Stage } from './stage'
import type { Named } from './viewing'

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
  'audio',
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

export function castTv({ context, player, show, dress, film, request }: Given) {
  const ask = asker(CAST_RECEIVER, request)
  let on: { stage: Stage; tv: Receiver } | undefined
  /** What a site that comes back is told. */
  let frame: TvFrame = { type: 'idle' }
  let screen: TvFrame | undefined
  /** One title at a time, each with its own grant. */
  let turn: Promise<void> = Promise.resolve()
  let idle: ReturnType<typeof setTimeout> | undefined

  function say(frames: TvFrame[]) {
    for (const each of frames) {
      const nothing = each.type === 'viewing' && each.attendees.length === 0
      const said: TvFrame = nothing ? { type: 'idle' } : each
      if (TOLD.indexOf(said.type) < 0) continue
      if (said.type === 'screen') screen = said
      else if (said.type !== 'title') frame = said
      context.sendCustomMessage(CAST_CHANNEL, undefined, said)
    }
  }
  const refuse = () =>
    say([
      { type: 'title', controller: SENDER, answer: 'declined' },
      { type: 'idle' },
    ])

  function rest(playing: boolean) {
    if (playing) {
      clearTimeout(idle)
      idle = undefined
    } else idle = idle ?? setTimeout(() => void over(), IDLE_MS)
  }
  function draw() {
    if (!on) return
    const shown = on.stage.shown()
    rest(shown.view !== undefined)
    if (!on.stage.busy()) return show.casting()
    const profile = on.stage.profile()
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
    const ending = on
    if (!ending) return
    const kept = ending.stage.close()
    on = undefined
    let late: ReturnType<typeof setTimeout> | undefined
    await Promise.race([
      kept,
      new Promise<void>((done) => {
        late = setTimeout(done, LAST_PLACE_MS)
      }),
    ])
    clearTimeout(late)
    await ask('sair')
  }
  /** Nothing plays here any more: the device takes the page away. */
  async function over() {
    await leave()
    context.stop()
  }

  async function play({ code, named, ...title }: Sent) {
    show.casting(true)
    rest(true)
    await leave()
    const answer = await ask('receber', { body: { code } })
    if (answer?.status !== 200) {
      console.warn('Cast: code', answer?.status ?? 'no answer')
      show.casting()
      rest(false)
      return refuse()
    }
    const casa = forDevice(answer.body as Casa)
    const tv = receiver(casa.household)
    const stage = new Stage({
      receiver: tv,
      say,
      site: {
        casa: () => Promise.resolve(casa),
        // Whoever sent it opened the profile there, and no PIN is asked here.
        unlock: () => Promise.resolve(null),
        lock: () => Promise.resolve(null),
        asking: askingBy(ask),
      },
      player,
      capabilities: () => Promise.resolve(CAST_CAPABILITIES),
      sources: (asking, body) => titleSources(asking, body, film, castPlays),
      kind: CAST_RECEIVER,
      words: WORDS,
      named,
      changed: draw,
    })
    on = { stage, tv }
    const remotes = [{ id: SENDER, name: '', connected: true }]
    hear({ type: 'opened', id: CAST_RECEIVER, remotes })
    const [{ person }] = casa.profiles as [Casa['profiles'][number]]
    hear({ ...title, type: 'title', chooser: person, controller: SENDER })
  }

  function heard(data: unknown) {
    const message = data as { type: string }
    if (message.type === 'hello') return say(screen ? [screen, frame] : [frame])
    if (message.type === 'title') {
      const sent = message as unknown as Sent
      turn = turn.then(() => play(sent))
    } else if (HEARD.indexOf(message.type) >= 0) hear(message as TvReply)
  }

  context.addCustomMessageListener(CAST_CHANNEL, ({ data }) => heard(data))
  // A site that came back, as after a reload, hears where it is.
  context.addEventListener('senderconnected', () => heard({ type: 'hello' }))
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
