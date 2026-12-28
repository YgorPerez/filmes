// The site's connection to Finder's receiver on a Chromecast (#4029), in the
// frames of the live connection, so that Ver na TV and the remote take it as
// one more TV. What the server does for those is done here: it numbers the
// reports, and says that the TV is open while the Cast session is.
import type { PhoneReply, TvFrame, TvScreen } from '@filmes/finder/live'
import { siteFetch } from '@filmes/finder/web-profile'
import { CAST_CHANNEL } from '#/content/cast'
import {
  browserLink,
  type BrowserLink,
  type Receive,
  type Viewer,
} from './browser-link'
import {
  type CastContext,
  castFailed,
  type CastSession,
  codeOf,
  connectCast,
  refusalOf,
} from './cast-sender'
import { handing } from './handing'

const VOLUME_STEPS = 20
const sender = '/api/tv/transmissao'

const ask = (body: object, keepalive = false) =>
  siteFetch(sender, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    keepalive,
  })

/** What the receiver calls the title, which it cannot ask. */
type CastName = { title: string; code?: string }
type Sent = { type: string; nonce?: string; [field: string]: unknown }

/** The number a report has here is the receiver's own, which it takes back. */
const nonceOf = ({
  generation,
  sample,
}: {
  generation: number
  sample: number
}) => `${generation}.${sample}`
function commandOf({ nonce = '', ...message }: Sent) {
  const [generation, sample] = nonce.split('.').map(Number)
  return { ...message, generation, sample }
}

const tvOf = (session: CastSession) => ({
  id: session.getSessionId(),
  name: session.getCastDevice().friendlyName,
})

type Ears = {
  named: () => CastName | undefined
  receive: Receive
  /** The Cast session is over, by whoever ended it. */
  ended: () => void
}

class CastWire {
  readonly #context: CastContext
  readonly #household: string
  readonly #ears: Ears
  #session: CastSession | undefined
  #screen: TvScreen | undefined
  /** Of the title it plays: what its grant ends by. */
  #code: string | undefined
  /** How many titles this page sent. */
  #titles = 0

  constructor(context: CastContext, { household }: Viewer, ears: Ears) {
    this.#context = context
    this.#household = household
    this.#ears = ears
  }

  #say(message: object) {
    // The remote goes on with what the receiver says next, or without it.
    this.#session
      ?.sendMessage(CAST_CHANNEL, message)
      .catch((reason: unknown) =>
        castFailed('message', { reason: codeOf(reason) }),
      )
  }
  /** The volume is the device's, and not the page's on it. */
  readonly #shows = () => {
    if (!this.#screen || !this.#session) return
    const level = Math.round((this.#session.getVolume() ?? 0) * VOLUME_STEPS)
    const muted = this.#session.isMute() ?? false
    this.#ears.receive({
      ...this.#screen,
      volume: { fixed: false, level, max: VOLUME_STEPS, muted },
    })
  }
  readonly #hears = (...[, message]: [channel: string, message: string]) => {
    const { receive } = this.#ears
    const frame = JSON.parse(message) as TvFrame
    if (frame.type === 'screen') {
      this.#screen = frame
      this.#shows()
    } else if (frame.type === 'state') {
      const { sample: _seen, ...report } = frame
      receive({ ...report, nonce: nonceOf(frame) })
    } else if (frame.type === 'title')
      receive({ type: 'title', answer: frame.answer })
    else if (frame.type === 'idle') receive(frame)
    else if (frame.type === 'replaced' && this.#session) {
      const { type: _, controller: __, ...replaced } = frame
      receive({ type: 'tvs', tvs: [tvOf(this.#session)], replaced })
    }
  }

  #leave() {
    this.#session?.removeMessageListener(CAST_CHANNEL, this.#hears)
    this.#session?.removeEventListener('volumechanged', this.#shows)
    this.#session = undefined
    this.#screen = undefined
  }
  /** The TVs there are: the one of the session, or none. */
  #tell() {
    this.#leave()
    const session = this.#context.getCurrentSession() ?? undefined
    this.#session = session
    session?.addMessageListener(CAST_CHANNEL, this.#hears)
    session?.addEventListener('volumechanged', this.#shows)
    this.#ears.receive({ type: 'tvs', tvs: session ? [tvOf(session)] : [] })
  }
  readonly #changed = ({ sessionState }: { sessionState?: string }) => {
    if (
      sessionState === 'SESSION_STARTED' ||
      sessionState === 'SESSION_RESUMED'
    )
      this.#tell()
    if (sessionState !== 'SESSION_ENDED' || !this.#session) return
    this.#leave()
    if (this.#code !== undefined) void endGrant(this.#code)
    this.#code = undefined
    this.#ears.receive({ type: 'closed' })
    this.#ears.ended()
  }

  /** The receiver takes the title with a code of its own, for this one alone. */
  async #play(sent: Sent) {
    const title = { ...sent }
    delete title.nonce
    const to = this.#session
    const turn = ++this.#titles
    const answer = await ask({
      household: this.#household,
      film: title.film,
    }).catch(() => null)
    if (this.#session !== to) return
    // She sent another one meanwhile.
    if (turn !== this.#titles) {
      if (!answer?.ok) return castFailed('code', refusalOf(answer))
      return endGrant(((await answer.json()) as { code: string }).code)
    }
    if (!answer?.ok) {
      castFailed('code', refusalOf(answer))
      return this.#ears.receive({ type: 'title', answer: 'declined' })
    }
    const { code } = (await answer.json()) as { code: string }
    this.#code = code
    this.#say({
      ...title,
      type: 'title',
      // Without her yes, the receiver answers that it is busy (#4921).
      replace: sent.type === 'replace' || sent.replace === true,
      code,
      named: this.#ears.named(),
    })
  }
  #control(id: unknown) {
    if (!this.#session || id !== this.#session.getSessionId()) return
    const tv = tvOf(this.#session)
    this.#ears.receive({
      type: 'connected',
      tv: tv.id,
      name: tv.name,
      accepts: ['place', 'replace', 'lists'],
    } satisfies PhoneReply)
    this.#say({ type: 'hello' })
  }

  /** She chose a device: the session may not have been told yet. */
  connected() {
    if (this.#session !== (this.#context.getCurrentSession() ?? undefined))
      this.#tell()
  }
  open() {
    this.#context.removeEventListener('sessionstatechanged', this.#changed)
    this.#context.addEventListener('sessionstatechanged', this.#changed)
    this.#tell()
  }
  /** This page follows it no more. What plays goes on. */
  close() {
    this.#context.removeEventListener('sessionstatechanged', this.#changed)
    this.#leave()
  }
  send(message: object) {
    const sent = message as Sent
    switch (sent.type) {
      case 'control':
        return this.#control(sent.id)
      case 'release':
        // The receiver saves the place, and closes.
        return this.#context.getCurrentSession()?.endSession(true)
      case 'title':
      case 'start':
      case 'replace':
        return void this.#play(sent)
      case 'volume':
        return this.#session && turn(this.#session, sent.do)
      default:
        return this.#say(sent.nonce === undefined ? sent : commandOf(sent))
    }
  }
}

/** The volume of the device, a step `up` or down, or `mute` and back. */
function turn(session: CastSession, change: unknown) {
  const step = (change === 'up' ? 1 : -1) / VOLUME_STEPS
  const level = Math.max(0, (session.getVolume() ?? 0) + step)
  const turned =
    change === 'mute'
      ? session.setMute(!(session.isMute() ?? false))
      : session.setVolume(Math.min(1, level))
  turned.catch((reason: unknown) =>
    castFailed('volume', { reason: codeOf(reason) }),
  )
}
async function endGrant(spent: string) {
  const answer = await ask({ end: spent }, true).catch(() => null)
  // The receiver ends it too, and it ends by itself in some hours.
  if (!answer?.ok) castFailed('grant', refusalOf(answer))
}

/** As `browserLink`, with the Chromecast of the page's Cast session as the only
 * TV there is. `connect` asks for one, from a tap (#4030 takes both). */
export function castLink(
  viewer: Viewer,
  context: CastContext,
  named: () => CastName | undefined,
) {
  const over = new Set<() => void>()
  let wire: CastWire
  const link = browserLink(viewer, (receive) => {
    const made = new CastWire(context, viewer, {
      named,
      receive,
      ended: () => {
        for (const hear of over) hear()
      },
    })
    wire = made
    return {
      open: () => made.open(),
      close: () => made.close(),
      send: (message) => made.send(message),
    }
  })
  const connection: BrowserLink = {
    ...link,
    ends(hear) {
      over.add(hear)
      return () => void over.delete(hear)
    },
  }
  return {
    connection,
    connect: async () => {
      const there = await connectCast(context)
      if (there.is === 'connected') wire.connected()
      return there
    },
  }
}

/** Transmitir in the site's player: Ver na TV, on a Chromecast. */
export const casting = (
  viewer: Viewer,
  around: Parameters<typeof handing>[1],
  context: CastContext,
) =>
  handing(
    viewer,
    around,
    castLink(viewer, context, () => {
      const { details, episode } = around.now()
      return details && { title: details.title, code: episode?.code }
    }),
  )
