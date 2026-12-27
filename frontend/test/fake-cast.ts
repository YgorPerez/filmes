// Google Cast without Google (#4029): the page's side of `cast.framework`, with
// one Chromecast, and what it hears from the receiver on it. Nothing here
// reaches the network.
import type { CastContext, CastSession } from '../src/ui/cast-sender'

type Message = { type: string; [field: string]: unknown }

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
    there: true,
    level: 0.5,
    muted: false,
    /** Why Chrome's window ended without a device. */
    refuses: undefined as string | undefined,
    /** All that was said to the receiver. */
    messages: [] as Message[],
    stopped: false,
  }
  let session: CastSession | null = null
  let sessions = 0
  const begin = (state: string) => {
    sessions += 1
    const id = `session-${sessions}`
    session = {
      getSessionId: () => id,
      getCastDevice: () => ({ friendlyName: 'Chromecast da sala' }),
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
    requestSession: () => {
      if (device.refuses !== undefined) return Promise.reject(device.refuses)
      begin('SESSION_STARTED')
      return Promise.resolve()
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
    resume: () => begin('SESSION_RESUMED'),
    last: (type: string) => device.messages.findLast((m) => m.type === type),
  }
}
