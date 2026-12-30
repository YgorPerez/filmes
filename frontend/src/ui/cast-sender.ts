// Google's sender, for Finder's own receiver on an old Chromecast (#4029): one
// `CastContext` per page, so the player has either this or `<GoogleCast />`.
// What is said to the receiver is in `cast-link.ts`.
import { reportFailure } from '@filmes/finder/failure-report'

/** What Finder uses of `cast.framework`, which comes with Google's script. */
export type CastSession = {
  getSessionId: () => string
  getCastDevice: () => { friendlyName: string; label?: string }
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
export type SessionChange = { sessionState?: string; session?: CastSession }
type Changed = (event: SessionChange) => void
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

/** Google rejects with a code of its own, such as `timeout`. */
export const codeOf = (reason: unknown) =>
  typeof reason === 'string' ? reason : 'unknown'

/** Tells what of Transmitir failed (spec #4020), by Google's code or by the
 * status the site answered with: never what plays, nor on which device. */
export const castFailed = (
  what: 'script' | 'connect' | 'message' | 'volume' | 'code' | 'grant',
  why: { reason?: string; status?: number },
) =>
  reportFailure({
    operation: 'action',
    code: why.status === undefined ? `cast_${what}` : `refused_${why.status}`,
    steps: [{ step: `cast_${what}`, ago: 0, ...why }],
  })
/** Why the site did not do it; without an answer, only that. */
export const refusalOf = (answer: Response | null) =>
  answer ? { status: answer.status } : { reason: 'no_answer' }

const SCRIPT =
  'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1'

/** The id of Finder's receiver, for a signed-in browser of a site that has
 * one. Without it nothing here runs. */
export const castReceiver = () => document.documentElement.dataset.cast

const trials = new WeakMap<CastContext, string>()
// Receiver.label identifies the device. A session ID changes on relaunch,
// and two devices can have the same display name.
const choosingWeb = new WeakMap<
  CastContext,
  { label?: string; blocked: boolean }
>()
export const receiverLabel = (session: CastSession) => {
  const label = session.getCastDevice().label
  return typeof label === 'string' && label.trim() ? label : undefined
}

export function configureCast(
  context: CastContext,
  receiverApplicationId: string,
  androidReceiverCompatible: boolean,
) {
  if (androidReceiverCompatible) trials.set(context, receiverApplicationId)
  else trials.delete(context)
  const resumeSavedSession = !choosingWeb.has(context)
  context.setOptions({
    receiverApplicationId,
    androidReceiverCompatible,
    autoJoinPolicy: resumeSavedSession ? 'origin_scoped' : 'page_scoped',
    language: 'pt-BR',
    resumeSavedSession,
  })
}

/** Chrome requires a user gesture for the next picker. Never auto-join a
 * different session while waiting for that choice. */
export function preferWeb(context: CastContext, label?: string) {
  const id = trials.get(context)
  if (!id) return
  choosingWeb.set(context, { label, blocked: !label })
  configureCast(context, id, false)
}

export const awaitingChoice = (context: CastContext) => choosingWeb.has(context)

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
      if (context)
        configureCast(
          context,
          receiverApplicationId,
          import.meta.env.DEV &&
            document.documentElement.dataset.castConnect ===
              receiverApplicationId,
        )
      resolve(context)
    }
    const script = document.createElement('script')
    script.src = SCRIPT
    script.onerror = () => {
      // Blocked, or no connection: there is no Transmitir, and the next player
      // tries again.
      loading = undefined
      castFailed('script', { reason: 'no_answer' })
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

/** What came of asking for a device: `cancelled` when she chose none. */
export type Connected =
  | { is: 'connected' }
  | { is: 'cancelled' }
  | { is: 'failed'; words: string }

/** Asks which device, in Chrome's own window, or goes on with the one there is.
 * Called from the tap itself: Chrome refuses it later. */
export async function connectCast(
  context: CastContext,
): Promise<
  | Exclude<Connected, { is: 'connected' }>
  | { is: 'connected'; session: CastSession; accept: () => boolean }
> {
  const retry = choosingWeb.get(context)
  const connected = (session: CastSession) => ({
    is: 'connected' as const,
    session,
    // A cancellation or another SDK event can win before the caller resumes.
    accept() {
      if (
        context.getCurrentSession() !== session ||
        choosingWeb.get(context) !== retry
      ) {
        castFailed('connect', { reason: 'session_changed' })
        return false
      }
      choosingWeb.delete(context)
      return true
    },
  })
  const current = context.getCurrentSession()
  if (current)
    return retry ? { is: 'failed', words: NO_CHROMECAST } : connected(current)
  const independent =
    retry?.blocked &&
    window.confirm?.(
      'Não foi possível confirmar a mesma TV. Quer iniciar uma nova transmissão e escolher o aparelho?',
    )
  if (retry?.blocked && !independent) return { is: 'cancelled' }
  try {
    await context.requestSession()
    const session = context.getCurrentSession()
    if (session) {
      if (
        retry &&
        !independent &&
        (!retry.label || receiverLabel(session) !== retry.label)
      ) {
        retry.blocked = true
        castFailed('connect', { reason: 'receiver_mismatch' })
        session.endSession(false)
        return { is: 'failed', words: NO_CHROMECAST }
      }
      return connected(session)
    }
    castFailed('connect', { reason: 'no_session' })
  } catch (reason) {
    if (reason === 'cancel') return { is: 'cancelled' }
    castFailed('connect', { reason: codeOf(reason) })
  }
  if (!context.getCurrentSession()) preferWeb(context)
  return { is: 'failed', words: NO_CHROMECAST }
}
