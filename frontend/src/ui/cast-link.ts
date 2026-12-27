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
import { connectCast, type CastContext, type CastSession } from './cast-sender'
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

/** `ended`: the Cast session is over, by whoever ended it. */
function castWire(
  context: CastContext,
  { household }: Viewer,
  named: () => CastName | undefined,
  receive: Receive,
  ended: () => void,
) {
  let session: CastSession | undefined
  let screen: TvScreen | undefined
  /** Of the title it plays: what its grant ends by. */
  let code: string | undefined

  function say(message: object) {
    session?.sendMessage(CAST_CHANNEL, message).catch((reason: unknown) => {
      // The remote goes on with what the receiver says next, or without it.
      const kind = typeof reason === 'string' ? reason : 'unknown'
      console.warn('Cast: a message was not sent', kind)
    })
  }
  /** The volume is the device's, and not the page's on it. */
  function shows() {
    if (!screen || !session) return
    const level = Math.round((session.getVolume() ?? 0) * VOLUME_STEPS)
    const muted = session.isMute() ?? false
    receive({
      ...screen,
      volume: { fixed: false, level, max: VOLUME_STEPS, muted },
    })
  }
  function hears(...[, message]: [channel: string, message: string]) {
    const frame = JSON.parse(message) as TvFrame
    if (frame.type === 'screen') {
      screen = frame
      shows()
    } else if (frame.type === 'state') {
      const { sample: _seen, ...report } = frame
      receive({ ...report, nonce: nonceOf(frame) })
    } else if (frame.type === 'title')
      receive({ type: 'title', answer: frame.answer })
    else if (frame.type === 'idle') receive(frame)
  }

  function leave() {
    session?.removeMessageListener(CAST_CHANNEL, hears)
    session?.removeEventListener('volumechanged', shows)
    session = undefined
    screen = undefined
  }
  const tv = (on: CastSession) => ({
    id: on.getSessionId(),
    name: on.getCastDevice().friendlyName,
  })
  /** The TVs there are: the one of the session, or none. */
  function tell() {
    const now = context.getCurrentSession() ?? undefined
    leave()
    session = now
    session?.addMessageListener(CAST_CHANNEL, hears)
    session?.addEventListener('volumechanged', shows)
    receive({ type: 'tvs', tvs: session ? [tv(session)] : [] })
  }
  function changed({ sessionState }: { sessionState?: string }) {
    if (
      sessionState === 'SESSION_STARTED' ||
      sessionState === 'SESSION_RESUMED'
    )
      tell()
    if (sessionState !== 'SESSION_ENDED' || !session) return
    leave()
    if (code !== undefined) void endGrant(code)
    code = undefined
    receive({ type: 'closed' })
    ended()
  }
  async function endGrant(spent: string) {
    const answer = await ask({ end: spent }, true).catch(() => null)
    // The receiver ends it too, and it ends by itself in some hours.
    if (!answer?.ok) console.warn('Cast: grant', answer?.status ?? 'no answer')
  }

  /** The receiver takes the title with a code of its own, for this one alone. */
  async function play(sent: Sent) {
    const title = { ...sent }
    delete title.nonce
    const to = session
    const answer = await ask({ household, film: title.film }).catch(() => null)
    if (session !== to) return
    if (!answer?.ok) {
      console.warn('Cast: no code', answer?.status ?? 'no answer')
      return receive({ type: 'title', answer: 'declined' })
    }
    ;({ code } = (await answer.json()) as { code: string })
    say({ ...title, type: 'title', code, named: named() })
  }
  function louder(change: unknown) {
    if (!session) return
    const muted = session.isMute() ?? false
    const turned =
      change === 'mute'
        ? session.setMute(!muted)
        : session.setVolume(
            Math.min(
              1,
              Math.max(
                0,
                (session.getVolume() ?? 0) +
                  (change === 'up' ? 1 : -1) / VOLUME_STEPS,
              ),
            ),
          )
    turned.catch(() => console.warn('Cast: the volume did not change'))
  }

  return {
    /** She chose a device: the session may not have been told yet. */
    connected() {
      if (session !== (context.getCurrentSession() ?? undefined)) tell()
    },
    open() {
      context.removeEventListener('sessionstatechanged', changed)
      context.addEventListener('sessionstatechanged', changed)
      tell()
    },
    /** This page follows it no more. What plays goes on. */
    close() {
      context.removeEventListener('sessionstatechanged', changed)
      leave()
    },
    send(message: object) {
      const sent = message as Sent
      switch (sent.type) {
        case 'control':
          if (!session || sent.id !== session.getSessionId()) return
          receive({
            type: 'connected',
            tv: session.getSessionId(),
            name: session.getCastDevice().friendlyName,
            accepts: ['place', 'lists'],
          } satisfies PhoneReply)
          return say({ type: 'hello' })
        case 'release':
          // The receiver saves the place, and closes.
          return context.getCurrentSession()?.endSession(true)
        case 'title':
        case 'start':
        case 'replace':
          return void play(sent)
        case 'volume':
          return louder(sent.do)
        default:
          return say(sent.nonce === undefined ? sent : commandOf(sent))
      }
    },
  }
}

/** As `browserLink`, with the Chromecast of the page's Cast session as the only
 * TV there is. `connect` asks for one, from a tap (#4030 takes both). */
export function castLink(
  viewer: Viewer,
  context: CastContext,
  named: () => CastName | undefined,
) {
  const over = new Set<() => void>()
  let wire: ReturnType<typeof castWire>
  const link = browserLink(viewer, (receive) => {
    wire = castWire(context, viewer, named, receive, () => {
      for (const hear of over) hear()
    })
    return wire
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
      if (there === true) wire.connected()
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
