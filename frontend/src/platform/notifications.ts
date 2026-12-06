// The daily sender of the app (#584, map #457): the engine's schedule
// (`notificationSchedule`, every day at 12:00 in São Paulo, and at start-up
// when today's run is missing) with the push of this server: each Aviso as
// a web push (`web-push.ts`) whose message the service worker shows
// (`service-worker-push.js`): the title, the body, the address it opens
// and the tag that makes a newer Aviso of the Session replace the older.
// The address is the Como foi page of the Pessoa, signed today, Contar
// como foi of the Session, the Session link with her chosen (the Convite,
// #585), or the film's page (the Chegou, #657). Without the VAPID key or the site's origin the sender
// does not start, and no Convite goes. The Convites of a Session go right
// after the commit that opened it or changed its Presentes, in the
// background (`inviteAttendees`). Server only.

import {
  notificationSchedule,
  sendSessionInvites,
  type Engine,
  type Notification,
  type NotificationRun,
  type NotificationSend,
} from '@filmes/engine'
import { filmPath } from '#/content/releases-address'
import { feedbackPath } from '#/content/session-paths'
import { appEngine, logEngineError } from './engine'
import { quickReactionLink } from './quick-reaction'
import { signedSessionLink } from './session-link'
import { serverEnv } from './server-env'
import { sendPush } from './web-push'

/** What the service worker gets in each push. */
type AvisoMessage = {
  title: string
  body: string
  url: string
  tag: string
}

/** A day: the push service keeps the Aviso while the phone is away. */
const TTL_SECONDS = 24 * 60 * 60

export interface SenderOptions {
  readonly engine: Engine
  /** The login's database, whose key signs the Como foi link. */
  readonly database: string
  readonly env: NodeJS.ProcessEnv
  readonly fetch: typeof fetch
}

/** The address the Aviso opens; null when it cannot be made. */
async function addressOf(
  notification: Notification,
  { engine, database, env }: SenderOptions,
): Promise<string | null> {
  const origin = serverEnv(env).APP_ORIGIN
  if (!origin) return null
  if (notification.target === 'film')
    return new URL(filmPath(notification.film), origin).href
  if (notification.target === 'sessionLink')
    return signedSessionLink(
      notification.session,
      database,
      origin,
      notification.person,
    )
  return notification.target === 'tell'
    ? new URL(feedbackPath(notification.session), origin).href
    : quickReactionLink(
        notification.session,
        notification.person,
        engine,
        database,
        origin,
      )
}

/** The engine's `send`: one Aviso to one browser, as a web push. */
export function notificationSender(options: SenderOptions): NotificationSend {
  return async (notification, subscription) => {
    const url = await addressOf(notification, options)
    if (url === null) return 'failed'
    const message: AvisoMessage = {
      title: notification.title,
      body: notification.body,
      url,
      tag: notification.tag,
    }
    const { result } = await sendPush(
      subscription,
      JSON.stringify(message),
      { ttl: TTL_SECONDS },
      { fetch: options.fetch, env: options.env },
    )
    return result
  }
}

const logRun = (run: NotificationRun | null) => {
  if (run !== null)
    console.log(
      `notifications ${run.date}: ${run.sent} sent, ${run.dropped} dropped, ${run.failed} failed`,
    )
}

let started = false

/** Starts the process's daily sender, once; nothing without the VAPID key
 * or the site's origin. */
export function startNotificationSender(
  engine: Engine = appEngine(),
  env: NodeJS.ProcessEnv = process.env,
): void {
  if (started) return
  const { FILMES_VAPID_CHAVE, APP_ORIGIN, AUTH_DATABASE_PATH } = serverEnv(env)
  if (!FILMES_VAPID_CHAVE || !APP_ORIGIN) {
    console.log('notifications: no VAPID key or APP_ORIGIN, sender off')
    return
  }
  started = true
  const send = notificationSender({
    engine,
    database: AUTH_DATABASE_PATH,
    env,
    fetch: globalThis.fetch,
  })
  void engine.run(notificationSchedule(send, logRun)).then((outcome) => {
    if (outcome.exitCode !== 0) logEngineError(outcome)
  })
}

/** The Convites Session `session` owes (#585), sent as `owner` acts, off
 * the request: the Session's page never waits for them and never fails by
 * them. Nothing without the VAPID key or the site's origin. */
export function inviteAttendees(
  session: string,
  owner: string,
  engine: Engine = appEngine(),
  env: NodeJS.ProcessEnv = process.env,
  pushFetch: typeof fetch = globalThis.fetch,
): Promise<void> {
  const { FILMES_VAPID_CHAVE, APP_ORIGIN, AUTH_DATABASE_PATH } = serverEnv(env)
  if (!FILMES_VAPID_CHAVE || !APP_ORIGIN) return Promise.resolve()
  const send = notificationSender({
    engine,
    database: AUTH_DATABASE_PATH,
    env,
    fetch: pushFetch,
  })
  return engine
    .run(sendSessionInvites(session, send), { owner })
    .then((outcome) => {
      if (outcome.exitCode !== 0) logEngineError(outcome)
    })
}
