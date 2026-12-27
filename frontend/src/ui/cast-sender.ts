// Google's sender, for Finder's own receiver on an old Chromecast (#4029): one
// `CastContext` per page, so the player has either this or `<GoogleCast />`.
// What is said to the receiver is in `cast-link.ts`.
import { reportFailure } from '@filmes/finder/failure-report'

/** What Finder uses of `cast.framework`, which comes with Google's script. */
export type CastSession = {
  getSessionId: () => string
  getCastDevice: () => { friendlyName: string }
  getVolume: () => number | null
  setVolume: (level: number) => Promise<unknown>
  isMute: () => boolean | null
  setMute: (muted: boolean) => Promise<unknown>
  sendMessage: (channel: string, message: object) => Promise<unknown>
  addMessageListener: (channel: string, heard: Heard) => void
  removeMessageListener: (channel: string, heard: Heard) => void
  addEventListener: (type: 'volumechanged', heard: () => void) => void
  removeEventListener: (type: 'volumechanged', heard: () => void) => void
  endSession: (stop: boolean) => void
}
type Heard = (channel: string, message: string) => void
type Changed = (event: { sessionState?: string }) => void
type ContextEvent = 'caststatechanged' | 'sessionstatechanged'
export type CastContext = {
  setOptions: (options: object) => void
  getCastState: () => string
  getCurrentSession: () => CastSession | null
  /** Rejects with a code, `cancel` when she chose none. */
  requestSession: () => Promise<unknown>
  addEventListener: (type: ContextEvent, heard: Changed) => void
  removeEventListener: (type: ContextEvent, heard: Changed) => void
}
type CastWindow = {
  chrome?: object
  cast?: { framework?: { CastContext: { getInstance: () => CastContext } } }
  __onGCastApiAvailable?: (there: boolean) => void
}

const SCRIPT =
  'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1'

/** The id of Finder's receiver, for a signed-in browser of a site that has
 * one. Without it nothing here runs. */
export const castReceiver = () => document.documentElement.dataset.cast

let loading: Promise<CastContext | undefined> | undefined

/** Google's script, once; none in a browser that does not cast. */
export function castContext(receiverApplicationId: string) {
  const page = globalThis as unknown as CastWindow
  if (!page.chrome) return Promise.resolve(undefined)
  return (loading ??= new Promise((resolve) => {
    page.__onGCastApiAvailable = (there) => {
      const context = there
        ? page.cast?.framework?.CastContext.getInstance()
        : undefined
      context?.setOptions({
        receiverApplicationId,
        autoJoinPolicy: 'origin_scoped',
        language: 'pt-BR',
        resumeSavedSession: true,
      })
      resolve(context)
    }
    const script = document.createElement('script')
    script.src = SCRIPT
    script.onerror = () => {
      // Blocked, or no connection: there is no Transmitir, and the next player
      // tries again.
      loading = undefined
      console.warn('Cast: the script did not load')
      resolve(undefined)
    }
    document.head.append(script)
  }))
}

/** Whether there is a device to cast to. */
export const hasDevice = (context: CastContext) =>
  context.getCastState() !== 'NO_DEVICES_AVAILABLE'

const NO_CHROMECAST =
  'Não foi possível conectar ao Chromecast. Veja se ele está ligado e tente de novo.'

/** Asks which device, in Chrome's own window, or goes on with the one there is.
 * Called from the tap itself: Chrome refuses it later. False when she chose
 * none, and the words when it failed. */
export async function connectCast(
  context: CastContext,
): Promise<true | false | string> {
  if (context.getCurrentSession()) return true
  try {
    await context.requestSession()
    return context.getCurrentSession() !== null || NO_CHROMECAST
  } catch (reason) {
    if (reason === 'cancel') return false
    const code = typeof reason === 'string' ? reason : 'unknown'
    reportFailure({ operation: 'action', error: new Error('cast ' + code) })
    return NO_CHROMECAST
  }
}
