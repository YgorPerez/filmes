// Google Cast without Google (#4029): the page's side of `cast.framework`, with
// one Chromecast, and what it hears from the receiver on it. Nothing here
// reaches the network.
import type { CastContext, CastSession } from '../src/ui/cast-sender'
import type { CastReceiver } from '../src/ui/tv-page/cast'

type Message = { type: string; [field: string]: unknown }

/** The start of a playback, told to the server (#4328): no part of a test about
 * what else the page asks. */
export const isStart = (body: unknown) =>
  typeof body === 'string' && body.startsWith('{"start":')

export function fakeCast() {
  const heard = new Map<
    string,
    Set<(event: { sessionState?: string }) => void>
  >()
  const of = (type: string) => {
    if (!heard.has(type)) heard.set(type, new Set())
    return heard.get(type)!
  }
  const tell = (type: string, event = {}) => {
    for (const hear of of(type)) hear(event)
  }
  const channel = new Set<(channel: string, message: string) => void>()
  const volumes = new Set<() => void>()
  const device = {
    options: undefined as object | undefined,
    label: 'living-room' as string | undefined,
    there: true,
    level: 0.5,
    muted: false,
    /** Why no session came: `cancel` when she chose no device, and
     * `session_error` for all else, a launch that timed out too. */
    refuses: undefined as string | undefined,
    /** Chrome says `SESSION_STARTING`. Google does not promise it. */
    tells: true,
    /** How long she takes to choose and the receiver to start: the page hears
     * nothing of either until both are over. */
    boots: undefined as Promise<void> | undefined,
    /** All that was said to the receiver. */
    messages: [] as Message[],
    stopped: false,
    /** What runs on it, when a test puts a receiver there (`fakeReceiver`). */
    hears: undefined as ((message: object) => void) | undefined,
  }
  let session: CastSession | null = null
  let sessions = 0
  const begin = (state: string, same?: string) => {
    sessions += 1
    const id = same ?? `session-${sessions}`
    const { label } = device
    session = {
      getSessionId: () => id,
      getCastDevice: () => ({ friendlyName: 'Chromecast da sala', label }),
      getVolume: () => device.level,
      setVolume: (level) => {
        device.level = level
        for (const hear of volumes) hear()
        return Promise.resolve()
      },
      isMute: () => device.muted,
      setMute: (muted) => {
        device.muted = muted
        for (const hear of volumes) hear()
        return Promise.resolve()
      },
      sendMessage: (_, message) => {
        device.messages.push(message as Message)
        device.hears?.(message)
        return Promise.resolve()
      },
      addMessageListener: (_, hear) => void channel.add(hear),
      removeMessageListener: (_, hear) => void channel.delete(hear),
      addEventListener: (_, hear) => void volumes.add(hear),
      removeEventListener: (_, hear) => void volumes.delete(hear),
      endSession: (stop) => {
        device.stopped = stop
        end()
      },
    }
    tell('sessionstatechanged', { sessionState: state })
  }
  function end() {
    session = null
    tell('sessionstatechanged', { sessionState: 'SESSION_ENDED' })
  }
  const context: CastContext = {
    setOptions: (options) => void (device.options = options),
    getCastState: () =>
      device.there ? 'NOT_CONNECTED' : 'NO_DEVICES_AVAILABLE',
    getCurrentSession: () => session,
    requestSession: async () => {
      const { refuses, tells, boots } = device
      const say = (sessionState: string) =>
        tell('sessionstatechanged', { sessionState })
      if (boots) await boots
      if (refuses !== undefined) {
        say('SESSION_START_FAILED')
        // Google rejects with a word.
        return Promise.reject(refuses)
      }
      // Chrome 159 says it once the TV answered the launch, and not of one
      // that failed (measured for #4325).
      if (tells) say('SESSION_STARTING')
      begin('SESSION_STARTED')
    },
    addEventListener: (type, hear) => void of(type).add(hear),
    removeEventListener: (type, hear) => void of(type).delete(hear),
  }
  return {
    context,
    device,
    /** The receiver says this. */
    says: (message: object) => {
      for (const hear of channel)
        hear('urn:x-cast:cloud.temestudo.finder', JSON.stringify(message))
    },
    /** The device appeared, or went away. */
    there: (there: boolean) => {
      device.there = there
      tell('caststatechanged')
    },
    /** It was turned off, or someone else took it. */
    end,
    lateEnd: (session: CastSession) =>
      tell('sessionstatechanged', { sessionState: 'SESSION_ENDED', session }),
    reconnect: () => begin('SESSION_RESUMED', session?.getSessionId()),
    delayed: () => {
      const old = [...channel]
      return (frame: object) => {
        for (const hear of old) hear('', JSON.stringify(frame))
      }
    },
    resume: () => begin('SESSION_RESUMED'),
    last: (type: string) => device.messages.findLast((m) => m.type === type),
  }
}

/** The other end: the `CastReceiverContext` of the page on the Chromecast. */
export function fakeReceiver(cast?: ReturnType<typeof fakeCast>) {
  const events = new Map<string, () => void>()
  const it = {
    options: undefined as object | undefined,
    stopped: false,
    said: [] as Message[],
    /** The site says this. */
    hears: (message: object, senderId?: string): void =>
      void [message, senderId],
    /** What only one sender was told, by its id. */
    toldTo: [] as [sender: string | undefined, message: Message][],
    event: (type: string) => events.get(type)?.(),
  }
  const context: CastReceiver = {
    start: (options) => void (it.options = options),
    stop: () => void (it.stopped = true),
    addCustomMessageListener: (_, heard) => {
      it.hears = (data, senderId) => heard({ data, senderId })
      if (cast) cast.device.hears = (data) => it.hears(data)
    },
    sendCustomMessage: (_, sender, message) => {
      it.said.push(message as Message)
      it.toldTo.push([sender, message as Message])
      cast?.says(message)
    },
    addEventListener: (type, heard) => void events.set(type, heard),
  }
  return { context, on: it }
}
