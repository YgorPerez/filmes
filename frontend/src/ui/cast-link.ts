import { titleLine } from '@filmes/finder/title-card'
// The site's connection to Finder's receiver on a Chromecast (#4029), in the
// frames of the live connection, so that Ver na TV and the remote take it as
// one more TV. What the server does for those is done here: it numbers the
// reports, and says that the TV is open while the Cast session is.
import type {
  PhoneReply,
  TitleAnswer,
  TvFrame,
  TvScreen,
  TvTitle,
} from '@filmes/finder/live'
import { startId } from '@filmes/finder/playback-start-report'
import type { StartFailure } from '@filmes/finder/playback-start'
import type { PanelFrame } from '@filmes/finder/remote-panels'
import { siteFetch } from '@filmes/finder/web-profile'
import { metLocalService } from '@filmes/finder/local-service'
import { openStorage } from './open-storage'
import { castMotor } from './cast-motor'
import { CAST_CHANNEL, type MotorRequest } from '#/content/cast'
import {
  browserLink,
  type BrowserLink,
  type Receive,
  type Viewer,
} from './browser-link'
import {
  awaitingChoice,
  type CastContext,
  castFailed,
  type CastSession,
  type SessionChange,
  codeOf,
  connectCast,
  preferWeb,
  receiverLabel,
  refusalOf,
  hasDevice,
} from './cast-sender'
import {
  isPlaybackCode,
  latestCode,
  rememberCode,
} from '@filmes/finder/playback-code'
import { castStarts, type CastStartsHere, type StartStamp } from './cast-start'
import { handing } from './handing'

/** What the receiver says of a title it got (#4328). One from before does not. */
type Got = { type: 'start' } & StartStamp
type ReceiverFrame =
  | { type: 'playback-code'; previous: string; code: string }
  | TvFrame
  | PanelFrame
  | Got
  | MotorRequest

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

/** A code asked for as the receiver starts (#4334), so that the server looks
 * for the file meanwhile. */
type Early = { title: TvTitle; at: number; code: Promise<string | undefined> }
/** The code itself lasts two minutes. */
const EARLY_MS = 90_000

function askEarly(household: string, title: TvTitle): Early {
  const { film, ...early } = title
  const code = ask({ household, film, early })
    .then(async (answer) =>
      answer.ok ? ((await answer.json()) as { code: string }).code : undefined,
    )
    // The title asks for its own code then, and says why when that fails too.
    .catch(() => undefined)
  return { title, at: Date.now(), code }
}
const isFor = ({ title, at }: Early, sent: Sent) =>
  Date.now() - at < EARLY_MS &&
  title.film === sent.film &&
  title.episodeId === sent.episodeId

type Ears = {
  named: () => CastName | undefined
  receive: Receive
  /** The Cast session is over, by whoever ended it. */
  ended: () => void
}

class CastWire {
  readonly #context: CastContext
  readonly #household: string
  readonly #person: string
  readonly #ears: Ears
  readonly #starts: CastStartsHere
  #session: CastSession | undefined
  #detach?: () => void
  #nonce?: string
  #controlled = false
  #picking = false
  #timedOut = false
  #epoch = 0
  #label?: string
  #supportsResume = false
  #resume?: string
  #screen: TvScreen | undefined
  /** Of the title it plays: what its grant ends by. */
  #code: string | undefined
  #pending: { code: string; motor: boolean; resume?: string } | undefined
  #motor: ReturnType<typeof castMotor> | undefined
  /** A new title or cancellation invalidates outstanding code requests. */
  #titles = 0
  /** The title of whoever is choosing a device now. */
  #choosing: (() => TvTitle) | undefined
  #early: Early | undefined

  constructor(
    context: CastContext,
    { household, person }: Viewer,
    ears: Ears,
    starts: CastStartsHere,
  ) {
    this.#starts = starts
    this.#context = context
    this.#person = person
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
    const frame = JSON.parse(message) as ReceiverFrame
    if (frame.type === 'playback-code') {
      if (
        isPlaybackCode(frame.previous) &&
        isPlaybackCode(frame.code) &&
        latestCode(this.#person)?.code === frame.previous
      )
        rememberCode(frame.code, this.#person)
      return
    }
    if (frame.type === 'motor') return this.#motor?.hear(frame)
    if (frame.type === 'start') return this.#starts.got(frame)
    this.#starts.greeted()
    if (frame.type === 'open' && this.#session) {
      const tv = tvOf(this.#session)
      this.#supportsResume = true
      const panels = (['subtitles', 'quality'] as const).filter((name) =>
        frame.accepts?.includes(name),
      )
      return receive({
        type: 'connected',
        tv: tv.id,
        name: tv.name,
        accepts: ['place', 'replace', 'lists', ...panels],
      })
    }
    if (frame.type === 'panel') return receive(frame)
    if (frame.type === 'title') return this.#titleReply(frame)
    this.#report(frame)
  }

  #titleReply(frame: Extract<TvFrame, { type: 'title' }>) {
    // Capture the session before settling the pending grant.
    const failed =
      frame.answer === 'declined' &&
      'launchFailed' in frame &&
      frame.launchFailed === true &&
      this.#pending?.resume &&
      !this.#code &&
      this.#session
    this.#answered(frame.answer)
    if (!failed)
      return this.#ears.receive({ type: 'title', answer: frame.answer })
    this.#launchFailed(failed)
  }

  #launchFailed(failed: CastSession) {
    castFailed('connect', { reason: 'native_launch' })
    this.#ears.receive({ type: 'title', answer: 'declined' })
    if (this.#context.getCurrentSession() === failed) failed.endSession(true)
    preferWeb(this.#context, this.#label)
  }

  #report(frame: TvFrame) {
    const { receive } = this.#ears
    if (frame.type === 'screen') {
      this.#screen = frame
      this.#shows()
    } else if (frame.type === 'state') {
      this.#starts.shown()
      const { sample: _seen, ...report } = frame
      this.#nonce = nonceOf(frame) + '.' + this.#epoch
      receive({ ...report, nonce: this.#nonce })
    } else if (frame.type === 'idle') {
      this.#nonce = undefined
      receive(frame)
    } else if (frame.type === 'replaced') {
      this.#starts.replaced()
      if (!this.#session) return
      const { type: _, controller: __, ...replaced } = frame
      receive({ type: 'tvs', tvs: [tvOf(this.#session)], replaced })
    }
  }

  #settleGrant(opening: boolean) {
    if (!this.#pending) return
    const { code, motor, resume } = this.#pending
    this.#pending = undefined
    if (!opening) {
      void endGrant(code)
      return
    }
    this.#motor?.close()
    this.#resume = resume
    this.#code = code
    this.#motor =
      motor && this.#session ? castMotor(this.#session, code) : undefined
  }

  #answered(answer: TitleAnswer) {
    if (answer === 'opening') {
      this.#settleGrant(true)
      this.#starts.taken()
    } else if (answer === 'busy') {
      this.#settleGrant(false)
      this.#starts.asked()
    } else if (answer === 'declined') {
      this.#settleGrant(false)
      this.#starts.failed('refused')
    }
  }

  #leave() {
    this.#titles++
    this.#pending = undefined
    this.#motor?.close()
    this.#motor = undefined
    this.#detach?.()
    this.#detach = undefined
    this.#controlled = false
    this.#supportsResume = false
    this.#resume = undefined
    this.#session = undefined
    this.#screen = undefined
  }
  /** The TVs there are: the one of the session, or none. */
  #tell(resumed = false) {
    if (this.#picking || awaitingChoice(this.#context)) return
    const session = this.#context.getCurrentSession()
    if (!session) {
      if (!this.#session) this.#ears.receive({ type: 'tvs', tvs: [] })
      return
    }
    this.#attach(session, resumed)
  }

  #attach(session: CastSession, resumed: boolean) {
    const previous = this.#session
    const label = receiverLabel(session)
    if (previous) {
      if (!this.#canResume(previous, session, label, resumed)) return
      this.#detach?.()
      if (this.#motor && this.#code && previous !== session) {
        this.#motor.close()
        this.#motor = castMotor(session, this.#code)
      }
    }
    this.#label = label
    this.#session = session
    this.#listen(session)
    if (previous && this.#controlled) this.#control(session.getSessionId())
    else this.#ears.receive({ type: 'tvs', tvs: [tvOf(session)] })
  }

  #canResume(
    previous: CastSession,
    session: CastSession,
    label: string | undefined,
    resumed: boolean,
  ) {
    if (
      label !== this.#label ||
      (!label && (this.#resume || this.#pending?.resume))
    ) {
      castFailed('connect', { reason: 'receiver_mismatch' })
      return false
    }
    return (
      previous.getSessionId() === session.getSessionId() &&
      (resumed || session !== previous)
    )
  }

  #listen(session: CastSession) {
    const epoch = ++this.#epoch
    const active = () =>
      this.#epoch === epoch && this.#context.getCurrentSession() === session
    const hear = (channel: string, message: string) => {
      if (active()) this.#hears(channel, message)
    }
    const show = () => {
      if (active()) this.#shows()
    }
    session.addMessageListener(CAST_CHANNEL, hear)
    session.addEventListener('volumechanged', show)
    this.#detach = () => {
      this.#epoch++
      this.#nonce = undefined
      session.removeMessageListener(CAST_CHANNEL, hear)
      session.removeEventListener('volumechanged', show)
    }
  }

  readonly #changed = ({ sessionState, session }: SessionChange) => {
    switch (sessionState) {
      case 'SESSION_STARTING':
        // Google may skip this event. The title then asks for its own code.
        if (!this.#choosing) return
        this.#starts.chosen()
        this.#early = askEarly(this.#household, this.#choosing())
        this.#choosing = undefined
        return
      case 'SESSION_STARTED':
      case 'SESSION_RESUMED':
        return this.#tell(sessionState === 'SESSION_RESUMED')
      case 'SESSION_ENDED':
        return this.#ended(session)
    }
  }

  #ended(session?: CastSession) {
    if (!this.#session || (session && session !== this.#session)) return
    if (this.#pending) void endGrant(this.#pending.code)
    this.#leave()
    this.#dropEarly()
    if (this.#code !== undefined) void endGrant(this.#code)
    this.#code = undefined
    this.#starts.ended()
    this.#ears.receive({ type: 'closed' })
    this.#ears.ended()
  }

  /** Nothing will play with the code asked for early. */
  #dropEarly() {
    this.#choosing = undefined
    const early = this.#early
    this.#early = undefined
    void early?.code.then((code) => {
      if (code !== undefined) void endGrant(code)
    })
  }

  /** The receiver takes the title with a code of its own, for this one alone. */
  async #play(sent: Sent) {
    const yes = sent.type === 'replace' || sent.replace === true
    const stamp = this.#starts.title(yes)
    const title = { ...sent }
    delete title.nonce
    const turn = ++this.#titles
    /** She sent no other meanwhile, and the session is the same. */
    const stands = () =>
      this.#context.getCurrentSession() === this.#session &&
      turn === this.#titles
    const early = this.#takeEarly(sent)
    let code = early && (await early)
    if (code === undefined && stands())
      code = await this.#newCode(title, stands)
    if (code === undefined) return
    // What it was good for is over.
    if (!stands()) return endGrant(code)
    this.#offer(title, yes, code, stamp)
  }

  #offer(
    title: Sent,
    yes: boolean,
    code: string,
    stamp: () => StartStamp | undefined,
  ) {
    // A busy receiver keeps the previous grant, including later seeks.
    const motor = metLocalService(openStorage() ?? undefined)
    const resume = this.#supportsResume ? startId() : undefined
    this.#pending = { code, motor, resume }
    this.#say({
      ...title,
      type: 'title',
      // Without her yes, the receiver answers that it is busy (#4921).
      replace: yes,
      ...(motor && { motor: true }),
      ...(resume && { resume }),
      code,
      named: this.#ears.named(),
      start: stamp(),
    })
  }
  /** The code asked for early, when it is for this title. One for another
   * ends. */
  #takeEarly(sent: Sent) {
    const early = this.#early
    if (!early) return undefined
    if (isFor(early, sent)) {
      this.#early = undefined
      return early.code
    }
    this.#dropEarly()
    return undefined
  }
  /** None when the site gave none, which the title's sender hears. */
  async #newCode(title: Sent, stands: () => boolean) {
    const answer = await ask({
      household: this.#household,
      film: title.film,
    }).catch(() => null)
    if (answer?.ok) return ((await answer.json()) as { code: string }).code
    castFailed('code', refusalOf(answer))
    // Of one she replaced meanwhile, nobody waits for an answer.
    if (!stands()) return undefined
    this.#starts.failed(answer && answer.status < 500 ? 'refused' : 'network')
    this.#ears.receive({ type: 'title', answer: 'declined' })
    return undefined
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
    this.#controlled = true
    this.#starts.greets()
    this.#say({
      type: 'hello',
      ...(this.#resume && { resume: this.#resume }),
      ...(this.#pending?.resume && { pendingResume: this.#pending.resume }),
    })
  }

  /** She is choosing a device, for this title. */
  choosing(title?: () => TvTitle) {
    this.#timedOut = false
    this.#picking = !this.#context.getCurrentSession()
    this.#choosing = title
  }
  failed(why: StartFailure) {
    this.#timedOut = why === 'connection'
    this.#starts.failed(why)
  }
  /** None was chosen, or it did not start. */
  gaveUp() {
    // The title page can keep watching the session while a code is in flight.
    this.#titles++
    this.#dropEarly()
  }
  /** She chose a device: the session may not have been told yet. */
  connected() {
    this.#picking = false
    this.#choosing = undefined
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
    this.#dropEarly()
  }
  send(message: object) {
    const sent = message as Sent
    if (!this.#session || this.#context.getCurrentSession() !== this.#session)
      return
    if (sent.nonce !== undefined && sent.nonce !== this.#nonce) return
    this.#dispatch(this.#session, sent)
  }

  #dispatch(session: CastSession, sent: Sent) {
    switch (sent.type) {
      case 'control':
        return this.#control(sent.id)
      case 'release':
        this.#starts.left()
        // The receiver saves the place, and closes.
        session.endSession(true)
        if (this.#timedOut) preferWeb(this.#context, this.#label)
        return
      case 'title':
      case 'start':
      case 'replace':
        return void this.#play(sent)
      case 'volume':
        return turn(session, sent.do)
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
  const starts = castStarts(undefined, viewer.person)
  let launch: { cancelled: boolean } | undefined
  let wire: CastWire
  const link = browserLink(viewer, (receive) => {
    const heard = {
      named,
      receive,
      ended: () => {
        for (const hear of over) hear()
      },
    }
    const made = new CastWire(context, viewer, heard, starts)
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
    /** `title`: what goes there, as it is once she chose a device. */
    connect: async (title?: () => TvTitle) => {
      if (launch) return { is: 'cancelled' } as const
      const attempt = {
        cancelled: false,
        picking: !context.getCurrentSession(),
      }
      launch = attempt
      starts.tapped(context.getCurrentSession() !== null)
      wire.choosing(title)
      const there = await connectCast(context)
      launch = undefined
      if (attempt.cancelled) {
        // Chrome can confirm the choice after she left. Count the cancelled
        // start without attaching this page to the late session.
        if (there.is === 'connected') {
          starts.chosen()
          if (attempt.picking && context.getCurrentSession() === there.session)
            there.session.endSession(false)
        }
        return { is: 'cancelled' } as const
      }
      if (there.is === 'connected') {
        if (!there.accept()) {
          starts.notConnected(hasDevice(context))
          wire.gaveUp()
          return { is: 'cancelled' } as const
        }
        starts.connected()
        wire.connected()
        return { is: 'connected' } as const
      }
      if (there.is === 'cancelled') starts.cancelled()
      else starts.notConnected(hasDevice(context))
      wire.gaveUp()
      return there
    },
    gaveUp() {
      if (launch) launch.cancelled = true
      starts.closed()
      wire.gaveUp()
    },
    asked: () => starts.asked(),
    failed: (why: StartFailure) => wire.failed(why),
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
      return details && { title: titleLine(details), code: episode?.code }
    }),
  )
