import {
  createCipheriv,
  createECDH,
  createPrivateKey,
  createPublicKey,
  hkdfSync,
  randomBytes,
  sign,
  type ECDH,
  type KeyObject,
  randomUUID,
} from 'node:crypto'
import { onKeyRequest, onNewcomer } from '../../server/access-changes'
import { torrentOfFile } from '../../server/playback-file'
import { OAuthError } from '@modelcontextprotocol/server'
import appVersion from '../../../packages/finder/app-version.json'
import { keepMaps, sourceMaps } from '../../server/source-maps'
import { errorFacts, stackOf } from '@filmes/finder/error-facts'
import { invalid, reply, unavailable } from './app-reply'
import { object } from './is-object'
import { fromThisSite, serverEnv } from './server-env'
import {
  failure,
  failureReport,
  failureReportsLeave,
  failureReportTakesWords,
  failures,
  keepFailureReport,
  keepPageSpeed,
  sendFailureNews,
  sendNewcomers,
  sendPlatformKeyRequest,
  type FailureNews,
  pageSpeeds,
  playbackHouseholds,
  setHouseholdPlayback,
  notificationSchedule,
  sendSessionInvites,
  type Engine,
  type Notification,
  type NotificationRun,
  type NotificationSend,
  type NotificationTally,
  checkDatabase,
  consult,
  consultSchema,
  evaluate,
  evaluationsFolder,
  lastNotificationRun,
  progressTo,
  pushAlertStatus,
  pushNow,
  pushStatus,
  readPeople,
  replaySessions,
  storeAnswers,
  type ConsultResult,
  type ConsultValue,
  type ErrorCode,
  type Evaluation,
  type EvaluationProgress,
  type Measures,
  type OnlineMeasures,
  type AdminJobs,
  type Outcome,
  type PushStatus,
  type SchemaTable,
  type SessionsReplay,
  presets,
  programChanges,
  programRemove,
  programRestore,
  programSave,
  type ErrorOutput,
  type ListedPreset,
  type PresetFields,
  filmCovers,
  watchedMark,
  type WatchedMarkPage,
} from '@filmes/engine'
import { MY_PROFILE_PATH } from '@filmes/finder/settings'
import {
  failurePath,
  filmPath,
  feedbackPath,
  episodeNoticePath,
} from '#/content/paths'
import { appEngine, engineWarmed, logEngineError, appAdminJobs } from './engine'
import { quickReactionLink } from './imports'
import { signedSessionLink } from './session-link'
import {
  type Mutation,
  type Result,
  authorize,
  actingIdentity,
  identity,
  isResult,
  destination,
  rejected,
  failureOf,
} from './form-post'
import { readdirSync, readFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import type { OperationsRefusal } from '#/content/operations'
import type { PlaybackHousehold } from '#/content/operations-page'
import type {
  SessionRequestForm,
  SessionRequestEditForm,
} from '#/content/request-form'
import type { PageReading } from './sessions'
import type { ProgramsInput, ProgramsCommand } from '#/content/form-fields'
import {
  parseProgramAction,
  programsBack,
  type ProgramAction,
  type ProgramAnswer,
  type ProgramSaveRefusal,
} from '#/content/gallery-search'
import {
  defaultsChoices,
  parseHouseholdDefaults,
  householdViewers,
  reportingDevice,
  type ReportViewers,
  householdDefaultsFromEngine,
  type DefaultsChoices,
} from './households'
import {
  authFromEnvironment,
  clientNetworkHash,
  FINDER_SCOPE,
  fromCasaBrowser,
  requestLimit,
  type Owner,
} from './owners'
import { ownerAuthor } from './people'
import { visitorHomeReader } from './visitor-home'

// Web push by our own code (ADR 0011, #577): each message is encrypted for the browser's keys with aes128gcm (RFC
// 8291) and signed with a VAPID JWT (RFC 8292), with `node:crypto` only. The VAPID private key is
// `FILMES_VAPID_CHAVE`, a base64 PKCS#8 P-256 key that `prepare-vps.sh` generates once into the VPS app environment;
// the contact (`sub`) is the site's own address.

/** One browser's Inscrição de aviso, as `PushSubscription.toJSON()` gives it. */
interface WebPushSubscription {
  readonly endpoint: string
  readonly keys: { readonly p256dh: string; readonly auth: string }
}

interface PushOptions {
  /** Seconds the push service keeps the message while the browser is away. */
  readonly ttl: number
  readonly urgency?: 'very-low' | 'low' | 'normal' | 'high'
  /** A newer message with the same topic replaces one still waiting. */
  readonly topic?: string
}

interface PushSender {
  readonly fetch: typeof fetch
  readonly env?: NodeJS.ProcessEnv
  readonly now?: () => Date
  /** The salt and the sender's private key; random unless a test fixes them. */
  readonly ephemeral?: { readonly salt: Buffer; readonly privateKey: Buffer }
}

/** `gone`: the browser dropped the Inscrição de aviso (404 or 410), and the
 * caller deletes it. */
type PushResult =
  | { readonly result: 'sent' }
  | { readonly result: 'gone' }
  | { readonly result: 'failed'; readonly status: number | null }

/** RFC 8188's record size; one record holds the whole message. */
const RECORD_SIZE = 4096

/** The JWT lives 12 hours, under RFC 8292's 24. */
const JWT_SECONDS = 12 * 60 * 60

interface Vapid {
  readonly privateKey: KeyObject
  /** The uncompressed P-256 point, base64url. */
  readonly publicKey: string
  readonly subject: string | undefined
}

const fromB64 = (text: string) => Buffer.from(text, 'base64url')

function vapidKeys(env: NodeJS.ProcessEnv): Vapid | null {
  const { FILMES_VAPID_CHAVE, APP_ORIGIN } = serverEnv(env)
  if (!FILMES_VAPID_CHAVE) return null
  const privateKey = createPrivateKey({
    key: Buffer.from(FILMES_VAPID_CHAVE, 'base64'),
    format: 'der',
    type: 'pkcs8',
  })
  const { x, y } = createPublicKey(privateKey).export({ format: 'jwk' })
  const point = Buffer.concat([Buffer.from([4]), fromB64(x!), fromB64(y!)])
  return {
    privateKey,
    publicKey: point.toString('base64url'),
    subject: APP_ORIGIN,
  }
}

const jsonPart = (value: object) =>
  Buffer.from(JSON.stringify(value)).toString('base64url')

/** The `Authorization` header: a JWT for the endpoint's origin. */
function vapidAuthorization(vapid: Vapid, endpoint: string, now: Date) {
  const claims = {
    aud: new URL(endpoint).origin,
    exp: Math.floor(now.getTime() / 1000) + JWT_SECONDS,
    ...(vapid.subject ? { sub: vapid.subject } : {}),
  }
  const unsigned = `${jsonPart({ typ: 'JWT', alg: 'ES256' })}.${jsonPart(claims)}`
  const signature = sign('sha256', Buffer.from(unsigned), {
    key: vapid.privateKey,
    dsaEncoding: 'ieee-p1363',
  })
  return `vapid t=${unsigned}.${signature.toString('base64url')}, k=${vapid.publicKey}`
}

const hkdf = (salt: Buffer, ikm: Buffer, info: Buffer, length: number) =>
  Buffer.from(hkdfSync('sha256', ikm, salt, info, length))

/** The content key and nonce for one message (RFC 8291 §3.4). */
function contentKeys(
  subscription: WebPushSubscription,
  ecdh: ECDH,
  salt: Buffer,
) {
  const browserKey = fromB64(subscription.keys.p256dh)
  const keyInfo = Buffer.concat([
    Buffer.from('WebPush: info\0'),
    browserKey,
    ecdh.getPublicKey(),
  ])
  const auth = fromB64(subscription.keys.auth)
  const ikm = hkdf(auth, ecdh.computeSecret(browserKey), keyInfo, 32)
  return {
    cek: hkdf(salt, ikm, Buffer.from('Content-Encoding: aes128gcm\0'), 16),
    nonce: hkdf(salt, ikm, Buffer.from('Content-Encoding: nonce\0'), 12),
  }
}

/** The aes128gcm body (RFC 8291 §3, RFC 8188 §2): the header with the salt,
 * the record size and the sender's public key, then the one record, closed
 * by the 0x02 delimiter. */
function encrypt(
  subscription: WebPushSubscription,
  plaintext: Buffer,
  { salt, privateKey }: NonNullable<PushSender['ephemeral']>,
) {
  const ecdh = createECDH('prime256v1')
  ecdh.setPrivateKey(privateKey)
  const { cek, nonce } = contentKeys(subscription, ecdh, salt)
  const cipher = createCipheriv('aes-128-gcm', cek, nonce)
  const record = Buffer.concat([
    cipher.update(Buffer.concat([plaintext, Buffer.from([2])])),
    cipher.final(),
    cipher.getAuthTag(),
  ])
  const senderKey = ecdh.getPublicKey()
  const header = Buffer.alloc(21)
  salt.copy(header)
  header.writeUInt32BE(RECORD_SIZE, 16)
  header.writeUInt8(senderKey.length, 20)
  return Buffer.concat([header, senderKey, record])
}

function randomEphemeral() {
  const ecdh = createECDH('prime256v1')
  ecdh.generateKeys()
  return { salt: randomBytes(16), privateKey: ecdh.getPrivateKey() }
}

function resultOf(status: number): PushResult {
  if (status >= 200 && status < 300) return { result: 'sent' }
  if (status === 404 || status === 410) return { result: 'gone' }
  return { result: 'failed', status }
}

function pushHeaders(authorization: string, options: PushOptions) {
  return {
    authorization,
    'content-encoding': 'aes128gcm',
    'content-type': 'application/octet-stream',
    ttl: String(options.ttl),
    ...(options.urgency ? { urgency: options.urgency } : {}),
    ...(options.topic ? { topic: options.topic } : {}),
  }
}

/** Posts the body; a network error is a failure with no status. */
async function post(
  fetcher: typeof fetch,
  endpoint: string,
  init: RequestInit,
): Promise<PushResult> {
  try {
    return resultOf((await fetcher(endpoint, init)).status)
  } catch {
    return { result: 'failed', status: null }
  }
}

/** Encrypts `payload` for one Inscrição de aviso and posts it to its push
 * service. Throws only when the VPS has no VAPID key. */
function sendPush(
  subscription: WebPushSubscription,
  payload: string,
  options: PushOptions,
  sender: PushSender,
): Promise<PushResult> {
  const vapid = vapidKeys(sender.env ?? process.env)
  if (!vapid) return Promise.reject(new Error('FILMES_VAPID_CHAVE is not set.'))
  const { endpoint } = subscription
  const now = sender.now?.() ?? new Date()
  const ephemeral = sender.ephemeral ?? randomEphemeral()
  return post(sender.fetch, endpoint, {
    method: 'POST',
    headers: pushHeaders(vapidAuthorization(vapid, endpoint, now), options),
    body: new Uint8Array(
      encrypt(subscription, Buffer.from(payload), ephemeral),
    ),
  })
}

/** The public key the browser passes to `pushManager.subscribe`, or 404
 * while the VPS has no VAPID key. */
export function serveVapidPublicKey(
  env: NodeJS.ProcessEnv = process.env,
): Response {
  const vapid = vapidKeys(env)
  if (!vapid)
    return new Response('Os avisos ainda não estão ligados.', { status: 404 })
  return Response.json(
    { publicKey: vapid.publicKey },
    { headers: { 'cache-control': 'no-cache' } },
  )
}

// The daily sender of the app (#584, map #457): the engine's schedule
// (`notificationSchedule`, every day at 12:00 in São Paulo, and at start-up
// when today's run is missing) with the push of this server: each Aviso as
// a web push (`operations.ts`) whose message the service worker shows
// (`service-worker-push.js`): the title, the body, the address it opens
// and the tag that makes a newer Aviso of the Session replace the older.
// The address is the Como foi page of the Pessoa, signed today, Contar
// como foi of the Session, the Session link with her chosen (the Convite,
// #585), the film's page (the Chegou, #657) or the Falha's (#2927). Without the VAPID key or the site's origin the sender
// does not start, and no Convite goes. The Convites of a Session go right
// after the commit that opened it or changed its Presentes, in the
// background (`inviteAttendees`). Server only.

/** What the service worker gets in each push. */
type AvisoMessage = {
  title: string
  body: string
  url: string
  tag: string
}

/** A day: the push service keeps the Aviso while the phone is away. */
const TTL_SECONDS = 24 * 60 * 60

interface SenderOptions {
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
  if (notification.target === 'failure')
    return new URL(failurePath(notification.failure), origin).href
  if (notification.target === 'pin')
    return new URL(MY_PROFILE_PATH + '#pin', origin).href
  if (notification.target === 'keyRequests')
    return new URL('/operacoes#reproducao', origin).href
  if (notification.target === 'episode') {
    const { show, season, episode } = notification
    return new URL(episodeNoticePath(show, season, episode), origin).href
  }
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
function notificationSender(options: SenderOptions): NotificationSend {
  return async (notification, subscription) => {
    const url = await addressOf(notification, options)
    if (url === null) return 'failed'
    const message: AvisoMessage = {
      title: notification.title,
      body: notification.body,
      url,
      tag: notification.tag,
    }
    const failed = (why: string) => {
      console.warn(`notifications: ${notification.kind} not sent, ${why}`)
      return 'failed' as const
    }
    try {
      const answer = await sendPush(
        subscription,
        JSON.stringify(message),
        { ttl: TTL_SECONDS },
        { fetch: options.fetch, env: options.env },
      )
      if (answer.result !== 'failed') return answer.result
      return failed(
        answer.status === null
          ? 'the push service did not answer'
          : `the push service answered ${answer.status}`,
      )
    } catch (error) {
      // Before any request: the VAPID key or the browser's keys do not work.
      return failed(`could not be signed or sealed (${errorFacts(error).code})`)
    }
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
  onKeyRequest((household) => void tellKeyRequest(household, engine, env))
  const { FILMES_VAPID_CHAVE, APP_ORIGIN, AUTH_DATABASE_PATH } = serverEnv(env)
  if (!FILMES_VAPID_CHAVE || !APP_ORIGIN) {
    console.log('notifications: no VAPID key or APP_ORIGIN, sender off')
    return
  }
  started = true
  onNewcomer(() => void tellNewcomers(engine, env))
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

/** Runs an Aviso's sending off the request: the page never waits for it and
 * never fails by it. Gives what it sent, null when it failed (logged), and
 * `off` without the VAPID key or the site's origin. */
async function sendNow(
  sending: (send: NotificationSend) => ReturnType<typeof sendNewcomers>,
  owner: string | undefined,
  engine: Engine,
  env: NodeJS.ProcessEnv,
  pushFetch: typeof fetch,
): Promise<NotificationTally | null | 'off'> {
  const { FILMES_VAPID_CHAVE, APP_ORIGIN, AUTH_DATABASE_PATH } = serverEnv(env)
  if (!FILMES_VAPID_CHAVE || !APP_ORIGIN) return 'off'
  const send = notificationSender({
    engine,
    database: AUTH_DATABASE_PATH,
    env,
    fetch: pushFetch,
  })
  const outcome = await engine.run(sending(send), owner ? { owner } : undefined)
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}

/** The Convites Session `session` owes (#585), sent as `owner` acts. */
export const inviteAttendees = (
  session: string,
  owner: string,
  engine: Engine = appEngine(),
  env: NodeJS.ProcessEnv = process.env,
  pushFetch: typeof fetch = globalThis.fetch,
) =>
  sendNow(
    (send) => sendSessionInvites(session, send),
    owner,
    engine,
    env,
    pushFetch,
  )

/** Tells who was just put in a Casa by someone else (#3671). */
export const tellNewcomers = (
  engine: Engine = appEngine(),
  env: NodeJS.ProcessEnv = process.env,
  pushFetch: typeof fetch = globalThis.fetch,
) => sendNow(sendNewcomers, undefined, engine, env, pushFetch)

/** Tells the admins that a Casa asked for the Chave do Finder (#4022). The
 * request waits in Operações either way; the log says why nobody was told. */
export async function tellKeyRequest(
  household: string,
  engine: Engine = appEngine(),
  env: NodeJS.ProcessEnv = process.env,
  pushFetch: typeof fetch = globalThis.fetch,
): Promise<void> {
  const told = await sendNow(
    (send) => sendPlatformKeyRequest(household, send),
    undefined,
    engine,
    env,
    pushFetch,
  )
  // Each push that failed was logged with its reason.
  if (told === null || (told !== 'off' && told.sent + told.failed > 0)) return
  console.warn(
    `notifications: keyRequest not sent, ${told === 'off' ? 'no VAPID key or APP_ORIGIN' : 'no admin has a browser that takes it'}`,
  )
}

/** Tells the admins of a Falha that is news (#2927). */
export const tellAdmins = (news: FailureNews) =>
  sendNow(
    (send) => sendFailureNews(news, send),
    undefined,
    appEngine(),
    process.env,
    globalThis.fetch,
  )

// Operações (map #72, W7), only for a Pessoa with `admin: true`: the push of filmes-dados (#121's status, and a push
// now), the last run of the daily Avisos (#584), `evaluate` with its live progress and its report (#103), the replay
// of the Sessions (#553) and the read-only SQL console (`consult`, #102). The forms post to `/operacoes/acao`; the
// console is a GET of the page, and the report downloads from `/operacoes/relatorio.md`. `evaluate` and the replay
// run in the admin worker (#1032): the post starts the run and the page shows it running, then its result. Server
// only.

/** What Operações needs of the logged-in Dono (`platform/owners.ts`'s
 * Owner): who she is, and whether admin. */
export type Operator = { name: string; admin: boolean }

/** The console shows this many rows at most; the count says how many the
 * query gave. */
const CONSULT_ROWS = 200

/** A column or a cell of the console's table, with a key for the page
 * (two columns may share a name). */
export type ConsultCell = { key: string; value: ConsultValue }

/** What the console answers: the table, or why not (the engine's code). */
export type ConsultAnswer =
  | {
      sql: string
      columns: { key: string; name: string }[]
      rows: { key: string; cells: ConsultCell[] }[]
      /** Rows the query gave, before the cut. */
      total: number
      /** The cut: at most this many rows show. */
      limit: number
    }
  | { sql: string; error: { code: string; message: string } }

/** One weight a combination of the grid sets apart from `weights.toml`:
 * its section and key there, today's value and the combination's. */
export type WeightChange = {
  section: string
  key: string
  from: number | null
  to: number
}

/** One of the grid's best weight sets: its measures, what it changes from
 * today's weights (none: it is today's), and whether another of the best
 * measured the same. */
export type GridBest = {
  recall50: number | null
  coverageTop5: number | null
  changes: WeightChange[]
  tie: boolean
}

/** The measures of a finished `evaluate`, as the page shows them. */
export type EvaluationSummary = {
  date: string
  offline: { people: Measures; movielens: Measures }
  online: OnlineMeasures
  priority: 'online' | 'offline'
  warnings: string[]
  /** The grid's three best weight sets, when it ran. */
  best: GridBest[] | null
  /** How many weight sets the grid tried, when it ran. */
  combinations: number | null
  /** The report's file name in the evaluations folder. */
  file: string
}

type JobStart = { by: string; grid: boolean; startedAt: string }

/** The process's `evaluate`: none yet, running, or how the last one
 * ended. */
export type EvaluationJob =
  | { state: 'idle' }
  | (JobStart & { state: 'running'; progress: number; message: string })
  | (JobStart & {
      state: 'done'
      finishedAt: string
      result: EvaluationSummary
    })
  | (JobStart & {
      state: 'failed'
      finishedAt: string
      error: { code: string; message: string }
    })

/** The latest report in the evaluations folder, with each Pessoa's name
 * by her slug, which is how the report names her. */
export type EvaluationReport = {
  date: string
  text: string
  names: Readonly<Record<string, string>>
}

/** The report before the latest: its day and the Pessoas' Recall@50, for
 * the change since. */
export type PreviousMeasure = { date: string; recall50: number }

/** The evaluation's part of the page: whether a folder is set for the
 * reports (`FILMES_AVALIACOES` has no default), the run, the report. */
export type EvaluationPanel = {
  folder: 'ready' | 'unset' | 'unavailable'
  job: EvaluationJob
  report: EvaluationReport | null
  previous: PreviousMeasure | null
}

/** The replay of the Sessions (#553), or why the engine could not. */
export type ReplayAnswer =
  | SessionsReplay
  | { error: { code: string; message: string } }

/** The process's replay of the Sessions: none yet, running, or how the
 * last one ended (its result, or the engine's error). */
export type ReplayJob =
  | { state: 'idle' }
  | { state: 'running'; by: string; startedAt: string }
  | {
      state: 'done'
      by: string
      startedAt: string
      finishedAt: string
      result: ReplayAnswer
    }

/** What `/operacoes` shows; `push` is null when the engine cannot run
 * here. */
export type OperationsPage = {
  push: PushStatus | null
  evaluation: EvaluationPanel
  consult: ConsultAnswer | null
  replay: ReplayJob
  /** The tables and views the console can read; null when the engine
   * cannot say. */
  schema: SchemaTable[] | null
  /** The daily Avisos' last run (#584); null before the first, or when the
   * engine cannot say. */
  notifications: NotificationRun | null
}

/** What the screen needs from the engine. */
interface Operations {
  consult(sql: string): Promise<Outcome<ConsultResult>>
  schema(): Promise<Outcome<readonly SchemaTable[]>>
  pushStatus(): Promise<Outcome<PushStatus>>
  pushAlertStatus?(): Promise<Outcome<PushStatus>>
  /** Every Pessoa's slug and name. */
  people(): Promise<Outcome<readonly { slug: string; name: string }[]>>
  push(): Promise<Outcome<PushStatus>>
  notificationRun(): Promise<Outcome<NotificationRun | null>>
  evaluationsFolder(): Promise<Outcome<string>>
  replaySessions(): Promise<Outcome<SessionsReplay>>
  evaluate(
    grid: boolean,
    listen: (event: EvaluationProgress) => void,
  ): Promise<Outcome<Evaluation>>
}

const failed = (code: ErrorCode, message: string): Outcome<never> => ({
  exitCode: 1,
  output: { error: { code, message } },
})

/** The heavy reads on `engine` itself, on its event loop: for a test. */
const onEngine = (
  engine: Engine,
): Pick<AdminJobs, 'evaluate' | 'replaySessions'> => ({
  replaySessions: () => engine.run(replaySessions),
  evaluate: (grid, listen) =>
    engine.run(
      evaluate({ grid, ...(listen && { onProgress: progressTo(listen) }) }),
    ),
})

/** The screen's operations on `engine`, with `evaluate` and the replay in
 * `jobs` (the app's admin worker, #1032). `evaluate` reads the live
 * database: it is in WAL mode (#125), so writes go on while it measures. */
function operationsFromEngine(
  engine: Engine,
  jobs: Pick<AdminJobs, 'evaluate' | 'replaySessions'> = onEngine(engine),
): Operations {
  return {
    consult: (sql) => engine.run(consult(sql)),
    schema: () => engine.run(consultSchema),
    pushStatus: () => engine.run(pushStatus),
    pushAlertStatus: () => engine.run(pushAlertStatus),
    people: () => engine.run(readPeople),
    push: () => engine.run(pushNow),
    notificationRun: () => engine.run(lastNotificationRun),
    evaluationsFolder: () => engine.run(evaluationsFolder),
    replaySessions: () => jobs.replaySessions(),
    evaluate: (grid, listen) => jobs.evaluate(grid, listen),
  }
}

const number = (value: unknown): number | null =>
  typeof value === 'number' ? value : null

const record = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

const camelCase = (name: string) =>
  name.replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase())

const snakeCase = (name: string) =>
  name.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)

/** Today's value of `key` in a grid `section` (`path.weight`), from the
 * output's weights, whose keys are camelCased at every level. */
const currentValue = (
  weights: unknown,
  section: string,
  key: string,
): number | null =>
  number(
    record(
      section
        .split('.')
        .reduce<unknown>((at, part) => record(at)[camelCase(part)], weights),
    )[key],
  )

/** What one of the best sets changes from today's weights, by the TOML's
 * section and key. */
function changesOf(entry: unknown, weights: unknown): WeightChange[] {
  return Object.entries(record(record(entry).weights)).flatMap(
    ([section, values]) =>
      Object.entries(record(values)).flatMap(([key, value]) => {
        const to = number(value)
        const from = currentValue(weights, section, key)
        return to === null || to === from
          ? []
          : [{ section, key: snakeCase(key), from, to }]
      }),
  )
}

/** The grid's best entries, from the report's loose shape. */
function bestOf(
  grid: Evaluation['grid'],
  weights: unknown,
): EvaluationSummary['best'] {
  if (!grid || !Array.isArray(grid.best)) return null
  const best = grid.best.map((entry) => {
    const e = record(entry)
    return {
      recall50: number(e.recall50),
      coverageTop5: number(e.coverageTop5),
      changes: changesOf(entry, weights),
    }
  })
  return best.map((entry, i) => ({
    ...entry,
    tie: best.some(
      (other, j) =>
        j !== i &&
        other.recall50 === entry.recall50 &&
        other.coverageTop5 === entry.coverageTop5,
    ),
  }))
}

const summaryOf = (evaluation: Evaluation): EvaluationSummary => ({
  date: evaluation.date,
  offline: evaluation.offline,
  online: evaluation.online,
  priority: evaluation.priority,
  warnings: [...evaluation.warnings],
  best: bestOf(evaluation.grid, evaluation.weights),
  combinations: evaluation.grid?.combinations ?? null,
  file: basename(evaluation.file),
})

const REPORT_NAME = /^\d{4}-\d{2}-\d{2}\.md$/

/** The dated reports in `folder`, oldest first; none without the folder. */
function reportNames(folder: string): string[] {
  try {
    return readdirSync(folder)
      .filter((name) => REPORT_NAME.test(name))
      .sort()
  } catch {
    return []
  }
}

type ReportFile = Omit<EvaluationReport, 'names'>

const reportOf = (folder: string, name: string): ReportFile => ({
  date: name.slice(0, -'.md'.length),
  text: readFileSync(join(folder, name), 'utf8'),
})

/** The newest dated report in `folder`, or null (no folder, no report). */
function latestReport(folder: string): ReportFile | null {
  const name = reportNames(folder).at(-1)
  return name === undefined ? null : reportOf(folder, name)
}

/** The Pessoas' row of a report's Offline table: "| Pessoas | 4 | 80.0%". */
const PEOPLE_RECALL = /^\| Pessoas \| \d+ \| (\d+(?:\.\d+)?)%/m

/** The report before the newest, with the Pessoas' Recall@50 it gave; null
 * without one, or when it has no such measure. */
function previousMeasure(folder: string): PreviousMeasure | null {
  const name = reportNames(folder).at(-2)
  if (name === undefined) return null
  const { date, text } = reportOf(folder, name)
  const match = PEOPLE_RECALL.exec(text)
  return match ? { date, recall50: Number(match[1]) / 100 } : null
}

/** One `evaluate` at a time per process, with its progress kept for the
 * page to read while it runs. */
class EvaluationRuns {
  #job: EvaluationJob = { state: 'idle' }
  readonly #operations: Operations
  readonly #now: () => Date

  constructor(operations: Operations, now: () => Date = () => new Date()) {
    this.#operations = operations
    this.#now = now
  }

  get current(): EvaluationJob {
    return this.#job
  }

  /** Starts a run for `by` (the admin's name): the promise ends with it.
   * `busy` while another one runs. */
  start(by: string, grid: boolean): Promise<void> | 'busy' {
    if (this.#job.state === 'running') return 'busy'
    const start: JobStart = {
      by,
      grid,
      startedAt: this.#now().toISOString(),
    }
    this.#job = { ...start, state: 'running', progress: 0, message: '' }
    return this.#operations
      .evaluate(grid, ({ progress, message }) => {
        this.#job = { ...start, state: 'running', progress, message }
      })
      .catch((error: unknown) =>
        failed(
          'internal',
          error instanceof Error ? error.message : String(error),
        ),
      )
      .then((outcome) => {
        const finishedAt = this.#now().toISOString()
        if (outcome.exitCode === 0)
          this.#job = {
            ...start,
            state: 'done',
            finishedAt,
            result: summaryOf(outcome.output),
          }
        else {
          logEngineError(outcome)
          this.#job = {
            ...start,
            state: 'failed',
            finishedAt,
            error: outcome.output.error,
          }
        }
      })
  }
}

/** The replay of the Sessions, or the engine's error (a throw too). */
async function replayAnswer(operations: Operations): Promise<ReplayAnswer> {
  const outcome = await operations
    .replaySessions()
    .catch((error: unknown) =>
      failed(
        'internal',
        error instanceof Error ? error.message : String(error),
      ),
    )
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return { error: outcome.output.error }
}

/** The replay of the Sessions, one at a time per process, with its last
 * result kept for the page to show until the next one. */
class ReplayRuns {
  #job: ReplayJob = { state: 'idle' }
  #running: Promise<void> = Promise.resolve()
  readonly #operations: Operations
  readonly #now: () => Date

  constructor(operations: Operations, now: () => Date = () => new Date()) {
    this.#operations = operations
    this.#now = now
  }

  get current(): ReplayJob {
    return this.#job
  }

  /** Starts a replay for `by` (the admin's name): the promise ends with
   * it. While one runs, the asking joins it: nothing new starts. */
  start(by: string): Promise<void> {
    if (this.#job.state === 'running') return this.#running
    const started = { by, startedAt: this.#now().toISOString() }
    this.#job = { ...started, state: 'running' }
    this.#running = replayAnswer(this.#operations).then((result) => {
      this.#job = {
        ...started,
        state: 'done',
        finishedAt: this.#now().toISOString(),
        result,
      }
    })
    return this.#running
  }
}

/** The page's runs: `evaluate` and the replay of the Sessions. */
type Runs = { evaluation: EvaluationRuns; replay: ReplayRuns }

/** Each Pessoa's name by her slug; none when the engine cannot say (the
 * report then keeps the slugs). */
async function peopleNames(
  operations: Operations,
): Promise<Record<string, string>> {
  const people = await operations.people()
  if (people.exitCode !== 0) {
    logEngineError(people)
    return {}
  }
  return Object.fromEntries(people.output.map((p) => [p.slug, p.name]))
}

/** The evaluation's part of the page, read again while a run goes on. */
async function evaluationPanel(
  operations: Operations,
  runs: EvaluationRuns,
): Promise<EvaluationPanel> {
  const job = runs.current
  const folder = await operations.evaluationsFolder()
  if (folder.exitCode === 0) {
    const report = latestReport(folder.output)
    return {
      folder: 'ready',
      job,
      report: report && { ...report, names: await peopleNames(operations) },
      previous: previousMeasure(folder.output),
    }
  }
  if (folder.output.error.code === 'missing_config')
    return { folder: 'unset', job, report: null, previous: null }
  logEngineError(folder)
  return { folder: 'unavailable', job, report: null, previous: null }
}

/** The console's answer to `sql`: the first `CONSULT_ROWS` rows, or the
 * engine's refusal. */
async function consultAnswer(
  operations: Operations,
  sql: string,
): Promise<ConsultAnswer> {
  const outcome = await operations.consult(sql)
  if (outcome.exitCode === 0) {
    const { columns, rows } = outcome.output
    return {
      sql,
      columns: columns.map((name, c) => ({ key: `c${c}`, name })),
      rows: rows.slice(0, CONSULT_ROWS).map((row, r) => ({
        key: `r${r}`,
        cells: row.map((value, c) => ({ key: `c${c}`, value })),
      })),
      total: rows.length,
      limit: CONSULT_ROWS,
    }
  }
  const { code } = outcome.output.error
  if (code !== 'read_only' && code !== 'invalid_sql') logEngineError(outcome)
  return { sql, error: outcome.output.error }
}

/** What `/operacoes` shows, with the console's answer when `sql` came. */
async function operationsPage(
  operations: Operations,
  runs: Runs,
  sql: string | undefined,
): Promise<OperationsPage> {
  const status = await operations.pushStatus()
  if (status.exitCode !== 0) logEngineError(status)
  const schema = await operations.schema()
  if (schema.exitCode !== 0) logEngineError(schema)
  const notifications = await operations.notificationRun()
  if (notifications.exitCode !== 0) logEngineError(notifications)
  return {
    push: status.exitCode === 0 ? status.output : null,
    evaluation: await evaluationPanel(operations, runs.evaluation),
    consult: sql === undefined ? null : await consultAnswer(operations, sql),
    replay: runs.replay.current,
    schema: schema.exitCode === 0 ? [...schema.output] : null,
    notifications: notifications.exitCode === 0 ? notifications.output : null,
  }
}

/** The banner every Dono page shows an admin while pushes keep failing;
 * null for anyone else, or while they work. */
async function pushAlert(
  owner: Pick<Operator, 'admin'>,
  operations: Operations,
): Promise<PushStatus | null> {
  if (!owner.admin) return null
  const status = await (operations.pushAlertStatus
    ? operations.pushAlertStatus()
    : operations.pushStatus())
  if (status.exitCode !== 0 || !status.output.alert) return null
  if (operations.pushAlertStatus && status.output.queued.length === 0) {
    const full = await operations.pushStatus()
    if (full.exitCode === 0) return full.output
  }
  return status.output
}

const back = (query: string) => destination(`/operacoes?${query}`)

async function evaluateAction(
  operations: Operations,
  runs: EvaluationRuns,
  by: string,
  grid: boolean,
): Promise<Result> {
  const folder = await operations.evaluationsFolder()
  if (folder.exitCode !== 0) {
    if (folder.output.error.code === 'missing_config')
      return refused('sem-pasta')
    logEngineError(folder)
    return refused(failureOf(folder))
  }
  // The run goes on after the answer; the page follows its progress.
  const run = runs.start(by, grid)
  // To the panel, where the progress shows (on the phone it is far down).
  return run === 'busy'
    ? refused('em-andamento')
    : back('feito=avaliando#avaliar')
}

const refused = (refusal: OperationsRefusal) => back(`erro=${refusal}`)

type OperationRequest = Pick<Mutation, 'http' | 'headers'> & {
  action: ReturnType<typeof import('#/content/session-mutations').operation>
}

/** Start a job or push now, only for an admin on this site. */
async function operationsAction(
  request: OperationRequest,
  owner: Operator | null,
  operations: Operations,
  runs: Runs,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  if (!poster.admin) return rejected('Só para admin', 403)
  const { action } = request
  if (!action) return refused('pedido')
  if (action.kind === 'evaluate')
    return evaluateAction(operations, runs.evaluation, poster.name, action.grid)
  if (action.kind === 'replay') {
    // The replay goes on after the answer; the page shows it running.
    void runs.replay.start(poster.name)
    return back('feito=repetindo#repetir')
  }
  const pushed = await operations.push()
  if (pushed.exitCode !== 0) {
    logEngineError(pushed)
    return refused(failureOf(pushed))
  }
  return back('feito=enviado')
}

/** `GET /operacoes/relatorio.md?data=<day>`: a report as the engine wrote
 * it, to keep. Only an admin Dono; a day with no report is a 404. */
async function reportDownload(
  request: Request,
  owner: Operator | null,
  operations: Operations,
): Promise<Response> {
  if (!owner)
    return new Response(null, {
      status: 303,
      headers: { Location: '/entrar', 'Cache-Control': 'no-store' },
    })
  if (!owner.admin) return new Response('Só para admin', { status: 403 })
  const name = `${new URL(request.url).searchParams.get('data') ?? ''}.md`
  const folder = await operations.evaluationsFolder()
  if (folder.exitCode !== 0 || !reportNames(folder.output).includes(name))
    return new Response('Relatório não encontrado', { status: 404 })
  return new Response(readFileSync(join(folder.output, name)), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Content-Disposition': `attachment; filename="avaliacao-${name}"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  })
}

// --- the app's -----------------------------------------------------------------

const appOperations = () => operationsFromEngine(appEngine(), appAdminJobs())

let runs: Runs | undefined
/** The process's runs, each one at a time. */
const appRuns = (): Runs => {
  if (runs) return runs
  const operations = appOperations()
  runs = {
    evaluation: new EvaluationRuns(operations),
    replay: new ReplayRuns(operations),
  }
  return runs
}

/** `/operacoes` for the app. */
export const appOperationsPage = (sql: string | undefined) =>
  operationsPage(appOperations(), appRuns(), sql)

/** The evaluation's progress for the app. */
export const appEvaluationPanel = () =>
  evaluationPanel(appOperations(), appRuns().evaluation)

/** The replay's state for the app, which the page reads again while it
 * runs. */
export const appReplayJob = (): ReplayJob => appRuns().replay.current

/** The push banner for the logged-in Dono. */
export const appPushAlert = (owner: Operator) =>
  pushAlert(owner, appOperations())

/** The report's download for the app. */
export const serveReportDownload = async (request: Request) =>
  reportDownload(request, (await identity(request)).owner, appOperations())

/** The form's route for the app: the logged-in Dono, the process's engine. */
export const serveOperationsAction = async (request: OperationRequest) => {
  const { owner, origin } = await identity(request.http)
  return operationsAction(request, owner, appOperations(), appRuns(), origin)
}

// --- Reprodução liberada --------------------------------------------------------

// Reprodução liberada (#2610): every Casa, whether it plays, and the admin's switch. The engine refuses
// anyone but an admin on its own; the page gate only hides the section.

/** Every Casa, by name; null for anyone but an admin, or when the engine
 * cannot answer. */
export async function playbackHouseholdsPage(
  engine: Pick<Engine, 'run'>,
): Promise<readonly PlaybackHousehold[] | null> {
  const outcome = await engine.run(playbackHouseholds)
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.reason !== 'not_admin') logEngineError(outcome)
  return null
}

export type PlaybackToggle = { household: string; enabled: boolean } | null

const playbackBack = (query: string) =>
  destination(`/operacoes?${query}#reproducao`)

/** An admin turns a Casa's playback on or off, from this site only. */
export async function playbackToggle(
  request: Pick<Mutation, 'headers'> & { toggle: PlaybackToggle },
  owner: { admin: boolean } | null,
  engine: Pick<Engine, 'run'>,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  if (!poster.admin) return rejected('Só para admin', 403)
  if (!request.toggle) return playbackBack('erro=pedido')
  const outcome = await engine.run(setHouseholdPlayback(request.toggle))
  if (outcome.exitCode === 0)
    return playbackBack(
      `feito=${request.toggle.enabled ? 'liberada' : 'bloqueada'}`,
    )
  logEngineError(outcome)
  return playbackBack('erro=falha')
}

/** The list for the app. */
export const appPlaybackHouseholds = () => playbackHouseholdsPage(appEngine())

/** The form's route for the app: the logged-in Dono, the process's engine. */
export async function servePlaybackToggle(
  request: Pick<Mutation, 'http' | 'headers'> & { toggle: PlaybackToggle },
) {
  const { owner, origin } = await identity(request.http)
  return playbackToggle(request, owner, appEngine(), origin)
}

// --- Relatórios de falha ------------------------------------------------------

// `/api/falhas`, where every client sends what failed (#2923), and what Operações reads. The engine builds what is
// kept (`packages/engine/src/failures/`); this edge says who was watching, and never takes the Conta from the body.

/** A report is small: 40 steps and a file's name. */
const MAX_BYTES = 32_768

/** One by "Relatar problema" may bring an image of 1 MB, in base64. */
const MAX_BUTTON_BYTES = 1_500_000

type Sender = ReportViewers & {
  as?: { owner: string }
  /** It is not known who is there, who may be a child. */
  unchecked: boolean
  /** Nor whose switch counts, for now: a report waits (#2923). */
  unknown?: boolean
}

/** The Conta of a phone's `finder` token; a 503 when the accounts could not be
 * read, which is not a token of nobody's. */
async function phoneOwner(token: string) {
  try {
    const phone = await authFromEnvironment().oauth?.verifyAccessToken(token)
    return phone?.scopes.includes(FINDER_SCOPE)
      ? (phone.extra?.['owner'] as Owner | undefined)
      : undefined
  } catch (error) {
    return error instanceof OAuthError ? undefined : unavailable()
  }
}

/** Who asks: a login of the site or of the phone (her `finder` token), or a
 * paired device by its Casa's token (#2930); neither for a visitor. A token of
 * nobody is a refusal: its report would be kept as a stranger's. */
async function senderOf(request: Request) {
  const sent = request.headers.get('authorization')
  if (sent === null) {
    // A Casa's browser says who watched, whatever profile it has open (#3679).
    const who = fromCasaBrowser(request)
      ? { owner: null, origin: serverEnv().APP_ORIGIN }
      : await identity(request)
    return { ...who, device: undefined }
  }
  const token = /^Bearer ([\w.-]+)$/i.exec(sent)?.[1] ?? ''
  const owner = token.includes('.') ? undefined : await phoneOwner(token)
  if (owner instanceof Response) return owner
  if (owner) return { owner, device: undefined }
  const device = await reportingDevice(token)
  return device instanceof Response ? device : { owner: null, device }
}

const NOBODY: Sender = { watchers: [], asked: [], unchecked: false }
/** A login that ended or could not be read is not a visitor: her switch may
 * be off. */
const UNKNOWN: Sender = { ...NOBODY, unchecked: true, unknown: true }

/** Who was watching: the login, or the profiles a Casa's browser or device
 * names, once checked. A page of a visitor names nobody: a name comes from
 * one whose login ended. */
async function watchersOf(
  request: Request,
  { owner, device }: Exclude<Awaited<ReturnType<typeof senderOf>>, Response>,
  said: unknown,
): Promise<Sender> {
  const watchers = Array.isArray(said)
    ? said
        .slice(0, 20)
        .filter(
          (w): w is string =>
            typeof w === 'string' && /^[a-z\d-]{1,100}$/.test(w),
        )
    : []
  // On her own login, whoever else she names only matters if a child.
  if (owner)
    return {
      ...NOBODY,
      watchers: [owner.person, ...watchers],
      as: { owner: owner.person },
    }
  const household = device
    ? device.viewers(watchers)
    : await householdViewers(request, watchers)
  if (household === 'unknown') return UNKNOWN
  if (household)
    return { ...household, unchecked: household.watchers.length === 0 }
  const visitor =
    watchers.length === 0 && !authFromEnvironment().bringsLogin(request)
  return visitor ? NOBODY : UNKNOWN
}
const takesReports = () => serverEnv().FILMES_FAILURE_REPORTS === 'on'

/** Whether a client may send on its own what failed: the server takes
 * reports, and the Conta saw the strip and left the switch on (#2925). Asked
 * again as each report arrives. `unknown` when the server cannot say now: the
 * device keeps it, and only a no deletes what waits there. */
async function reportsLeave({ asked, as, unknown }: Sender) {
  if (!takesReports() || asked === null) return false
  if (unknown) return 'unknown'
  const leave = await appEngine().run(failureReportsLeave(asked), as)
  if (leave.exitCode === 0) return leave.output
  logEngineError(leave)
  return 'unknown'
}

/** Whether "Relatar problema" takes a text and an image from her (#2928). */
async function takesWords({ watchers, as, unchecked }: Sender) {
  if (unchecked) return false
  const takes = await appEngine().run(failureReportTakesWords(watchers), as)
  return takes.exitCode === 0 && takes.output
}

const HOUR = 3_600_000

/** What one device may send: a client's address and the Conta logged in on
 * it, or the Casa's device, since a phone's address may be shared by many. In
 * memory only. */
const deviceLimit = requestLimit({ max: 30, windowMs: HOUR, waitMs: HOUR })
/** Apart from the ones that leave on their own: a page that keeps failing
 * does not take the button from her. */
const buttonLimit = requestLimit({ max: 10, windowMs: HOUR, waitMs: HOUR })

async function bodyOf(request: Request, max: number) {
  if (Number(request.headers.get('content-length')) > max) return null
  const text = await request.text()
  if (Buffer.byteLength(text) > max) return null
  try {
    const body: unknown = JSON.parse(text)
    return object(body) ? body : null
  } catch {
    return null
  }
}

let frames: ReturnType<typeof sourceMaps> | undefined

/** The build's source maps: the image's, then the ones of the week's builds
 * before it, which the server's start adds to, and the app's (#2935). */
export function readSourceMaps() {
  const {
    FILMES_SOURCE_MAPS_KEY: key,
    FILMES_SOURCE_MAPS: kept,
    FILMES_UPDATES: updates,
  } = serverEnv()
  const built = join(dirname(process.argv[1] ?? ''), 'source-maps')
  const site = join(built, 'site')
  if (key && kept) keepMaps(site, kept)
  return (frames = sourceMaps(
    [
      site,
      join(built, 'server'),
      ...(kept ? [kept] : []),
      ...(updates ? [join(updates, 'maps')] : []),
    ],
    key,
  ))
}

/** The stack in our files and lines. The client only says the built ones:
 * what the maps do not know stays so and never tells one Falha from another. */
const inSource = (stack: unknown, app?: boolean) =>
  (frames ?? readSourceMaps())(stack, app)
const withSource = (
  report: object & { client?: unknown; stack?: unknown; file?: unknown },
) => ({
  ...report,
  stack: inSource(
    report.stack,
    report.client === 'phone' || report.client === 'tv',
  ),
})

/** Keeps a failure of the server itself (#2929) and tells the admins. It has
 * the technical part only: no Conta, no address, nothing the request said. */
export async function keepServerFailure(
  error: unknown,
  request: string,
  caller?: Error,
) {
  if (!takesReports()) return
  const facts = errorFacts(error)
  // Between the two, only Effect running the call.
  const stack = [
    ...inSource(facts.stack),
    ...inSource(caller && stackOf(caller)),
  ].filter(({ file }) => !file.startsWith('node_modules/effect/'))
  const kept = await appEngine().run(
    keepFailureReport({
      watchers: [],
      report: {
        ...facts,
        stack,
        client: 'server',
        operation: 'request',
        request,
        version: import.meta.env.FINDER_VERSION,
      },
    }),
  )
  if (kept.exitCode === 0) {
    if (kept.output.news) await tellAdmins(kept.output.news)
  } else logEngineError(kept)
}

/** The torrent the file's opaque id stands for, when this server offered it
 * for this title. The one a client says is never taken: it could name any,
 * and repeating the failure would add it to the admin's Real-Debrid. */
function withTorrent(report: object & { file?: unknown; film?: unknown }) {
  if (!object(report.file)) return report
  const { infoHash: _, fileIndex: __, ...file } = report.file
  return {
    ...report,
    file: { ...file, ...torrentOfFile(file.id, report.film) },
  }
}

/** The app's newest version: its release starts from a commit of `master`,
 * which this site already has. */
const NEWEST = {
  site: import.meta.env.FINDER_VERSION,
  app: String(appVersion.code),
}

/** What she added to a report by the button: `image` is a JPEG in base64. */
async function wordsOf(body: Record<string, unknown>, sender: Sender) {
  if (!(await takesWords(sender))) return {}
  const { text, image } = body
  return {
    text,
    image: typeof image === 'string' ? Buffer.from(image, 'base64') : undefined,
  }
}

/** `GET`: whether an automatic report may leave (`automatic`), with who was
 * watching in the query (`quem`, one each), and whether the button takes a
 * text and an image from her (`words`); 503 when it cannot say now. `POST`: one report, with who was
 * watching (`watchers`) beside it (`report`). With `?botao=1` she sent it
 * herself (#2928): whatever her switch says, and with `text` and `image`. */
export async function serveFailureReports(request: Request) {
  const from = await senderOf(request)
  const { searchParams } = new URL(request.url)
  if (request.method === 'GET') {
    if (from instanceof Response)
      return reply({ automatic: false, words: false }, 503)
    const sender = await watchersOf(request, from, searchParams.getAll('quem'))
    const leave = await reportsLeave(sender)
    return reply(
      { automatic: leave === true, words: await takesWords(sender) },
      leave === 'unknown' ? 503 : 200,
    )
  }
  if (from instanceof Response) return from
  // No page can make a browser send a token of the app.
  if ('origin' in from && !fromThisSite(request, from.origin))
    return reply({}, 403)
  const button = searchParams.has('botao')
  const who = from.owner?.person ?? from.device?.id ?? ''
  const device = `${clientNetworkHash(request)} ${who}`
  const limit = button ? buttonLimit : deviceLimit
  if (limit.waiting(device, Date.now())) return reply({ error: 'busy' }, 429)
  limit.count(device, Date.now())
  const body = await bodyOf(request, button ? MAX_BUTTON_BYTES : MAX_BYTES)
  if (!body) return invalid()
  const { report } = body
  // Only the server speaks for itself.
  if (!object(report) || report.client === 'server') return invalid()
  const sender = await watchersOf(request, from, body.watchers)
  const leave = button ? takesReports() : await reportsLeave(sender)
  if (leave === 'unknown') return unavailable()
  if (!leave) return reply({ error: 'reports_off' }, 403)
  const kept = await appEngine().run(
    keepFailureReport({
      watchers: sender.watchers,
      report: withSource(withTorrent(report)),
      button: button ? await wordsOf(body, sender) : undefined,
      newest: NEWEST,
    }),
    sender.as,
  )
  if (kept.exitCode === 0) {
    if (kept.output.news) void tellAdmins(kept.output.news)
    return new Response(null, { status: 204 })
  }
  if (kept.output.error.code === 'invalid_usage') return invalid()
  logEngineError(kept)
  return kept.output.error.code === 'rate_limited'
    ? reply({ error: 'busy' }, 429)
    : unavailable()
}

/** The same as one of the server's own routes: null for any other address. */
export const handleFailureReports = (request: Request) =>
  new URL(request.url).pathname === '/api/falhas' &&
  ['GET', 'POST'].includes(request.method)
    ? serveFailureReports(request)
    : null

/** What Operações reads; null when the engine could not say, or when there
 * is none by that number. */
async function readOrNull<A>(reading: Promise<Outcome<A>>) {
  const read = await reading
  if (read.exitCode === 0) return read.output
  logEngineError(read)
  return null
}
export const appFailures = () => readOrNull(appEngine().run(failures))
export const appFailure = (id: number) =>
  readOrNull(appEngine().run(failure(id)))
export const appFailureReport = (id: number) =>
  readOrNull(appEngine().run(failureReport(id)))

// --- Velocidade das páginas ----------------------------------------------------

// `/api/velocidade` (#3484), where the site says how fast the page a browser loaded was (`ui/page-speed.ts`). It never
// looks at who is logged in, and the engine keeps only counts (`packages/engine/src/speed/`). What it refuses is in the
// server's log by its status; Nginx writes no line of it, which would have the address (`nginx/filmes.conf`).

/** The four facts take some 70 bytes. */
const MAX_SPEED_BYTES = 200

/** A page a minute, for a whole hour. */
const MAX_SPEEDS = 60

/** What each source sent this hour, by the hash of its network, in memory
 * only: an hour after the first of them, all are forgotten at once, also when
 * nobody else sends. */
const speedSources = new Map<string, number>()

function overSpeedLimit(source: string) {
  if (speedSources.size === 0)
    setTimeout(() => speedSources.clear(), HOUR).unref?.()
  const sent = (speedSources.get(source) ?? 0) + 1
  speedSources.set(source, sent)
  return sent > MAX_SPEEDS
}

async function servePageSpeed(request: Request) {
  if (!fromThisSite(request, serverEnv().APP_ORIGIN)) return reply({}, 403)
  if (overSpeedLimit(clientNetworkHash(request)))
    return reply({ error: 'busy' }, 429)
  const kept = await appEngine().run(
    keepPageSpeed(await bodyOf(request, MAX_SPEED_BYTES)),
  )
  if (kept.exitCode === 0) return new Response(null, { status: 204 })
  if (kept.output.error.code === 'invalid_usage') return invalid()
  logEngineError(kept)
  return unavailable()
}

/** The same as one of the server's own routes: null for any other address. */
export const handlePageSpeed = (request: Request) =>
  new URL(request.url).pathname === '/api/velocidade' &&
  request.method === 'POST'
    ? servePageSpeed(request)
    : null

export const appPageSpeeds = () => readOrNull(appEngine().run(pageSpeeds))

// --- `/saude` -----------------------------------------------------------------

// `GET /saude` (#258): whether this app can serve from the database it was given. The deploy's swap probes it on the
// new container before Nginx moves over (`scripts/deploy-plan.ts`), so code whose schema does not match the live
// database never goes live. It also reads the store (`storeAnswers`): an unreadable users.sqlite or filmes-dados is
// `sem-dados`, so a container that cannot reach the user data never goes live either (#483), and `check-live.ts` asks
// it from outside. While the engine warms up it is `aquecendo` (#1798). Says one word, and in
// `x-finder-version` the version every page's script already carries: how a deploy is known to be live (#2933).

/** The word for each state; anything else the engine refused is `falha`. */
const WORDS: Readonly<Record<string, string>> = {
  outdated_database: 'banco-desatualizado',
  missing_database: 'sem-banco',
}

/** The answer of `/saude` for an engine. A database that serves says
 * `aquecendo` until `warmed` (`engineWarmed`, #1798): the swap waits for
 * `ok`, and visitors stay on the old container meanwhile. */
export async function healthAnswer(
  engine: Engine,
  warmed: boolean,
): Promise<Response> {
  const outcome = await engine.run(checkDatabase)
  const store = outcome.exitCode === 0 ? await engine.run(storeAnswers) : null
  const word =
    outcome.exitCode !== 0
      ? (WORDS[outcome.output.error.code] ?? 'falha')
      : store?.exitCode !== 0
        ? 'sem-dados'
        : warmed
          ? 'ok'
          : 'aquecendo'
  return new Response(`${word}\n`, {
    status: word === 'ok' ? 200 : 503,
    headers: {
      'content-type': 'text/plain; charset=utf-8',
      'cache-control': 'no-store',
      'x-finder-version': import.meta.env.FINDER_VERSION ?? 'dev',
    },
  })
}

/** `/saude` for the app: the process's engine. */
export const serveHealth = () => healthAnswer(appEngine(), engineWarmed())

// What a form route has to tell the page it redirects to and does not fit the query: the Recomendação's warnings (a
// missing key, "só N passaram nas Restrições"), the acrescentar the Dono wrote, and Nova Sessão as "Ler" filled it,
// with what it read (the sentence never goes in the URL, which logs and history keep). The Session file does not keep
// them, so the route keeps them here, in the process, under a random token the redirect carries (`?nota=`), for a
// while. A restart forgets them: the page then shows the Cartaz without them. Server only.

/** What filled Nova Sessão's fields at once: a Casa's chip or a
 * Programa's, by name (#1504). */
export type FormFilled = {
  readonly by: 'household' | 'preset'
  readonly name: string
}

export type Note = {
  readonly warnings: readonly string[]
  readonly addition: string | null
  /** What the Leitura do pedido made of the acrescentar, of the
   * sentence "Ler" read, or of the one Recomendar read (#1071); absent when there was none or it could not be
   * read. */
  readonly reading?: PageReading
  /** Nova Sessão's fields as "Ler" left them (#199). */
  readonly form?: Partial<SessionRequestForm>
  /** What filled them, for the line on the step she stays on (#1504). */
  readonly filled?: FormFilled
}

/** How long a note lasts, and how many the process keeps at most. */
const LIFETIME_MS = 30 * 60 * 1000
const MOST = 200

export class Notes {
  readonly #notes = new Map<string, { note: Note; at: number }>()

  constructor(private readonly now: () => number = Date.now) {}

  /** Keeps `note` and gives its token; none when there is nothing to
   * say. */
  remember(note: Note): string | undefined {
    if (
      note.warnings.length === 0 &&
      !note.addition &&
      !note.form &&
      !note.reading
    )
      return undefined
    this.#forgetOld()
    const token = randomUUID()
    this.#notes.set(token, { note, at: this.now() })
    return token
  }

  /** The note under `token`, while it lasts. A reload shows it again. */
  recall(token: string | undefined): Note | null {
    this.#forgetOld()
    return (token && this.#notes.get(token)?.note) || null
  }

  #forgetOld() {
    const oldest = this.now() - LIFETIME_MS
    for (const [token, { at }] of this.#notes)
      if (at < oldest || this.#notes.size > MOST) this.#notes.delete(token)
  }
}

let notes: Notes | undefined

/** The process's notes. */
export const appNotes = () => (notes ??= new Notes())

// A Dono's own Programas on the web (#635, the engine's #634): saved from the session forms ("Salvar como Programa":
// `saveProgramFrom`, which `sessions.ts` calls), listed on Meu gosto with the fixed ones, edited or taken out there,
// a fixed one too, which "Restaurar padrões" brings back (#1154; `programsAction`, `POST
// /meu-gosto/programas/enviar`). Each is written by the engine through its DataStore, signed by the logged-in Dono.
// Server only.

/** What the screens and the forms need from the engine. */
export interface Programs {
  /** The Programas she sees: the fixed ones, hers in the place of the one
   * it stands for, then her own. */
  listed(viewer: string): Promise<Outcome<readonly ListedPreset[]>>
  /** Whether she changed a fixed one: her version of it, or hidden. */
  changed(viewer: string): Promise<Outcome<boolean>>
  /** Saves one as `owner`, in the place of `previous` when given. */
  save(
    input: { name: string; fields: PresetFields; previous?: string },
    owner: Owner,
  ): Promise<Outcome<ListedPreset>>
  /** Takes one of `owner`'s out, by name; a fixed one is hidden for her. */
  remove(name: string, owner: Owner): Promise<Outcome<{ removed: string }>>
  /** Takes out her versions of the fixed ones and shows the hidden. */
  restore(owner: Owner): Promise<Outcome<unknown>>
}

function programsFromEngine(engine: Engine): Programs {
  const run = engine.run
  return {
    listed: (viewer) => run(presets({ viewer })),
    async changed(viewer) {
      const changes = await run(programChanges({ viewer }))
      if (changes.exitCode !== 0) return changes
      const { overridden, hidden } = changes.output
      return { exitCode: 0, output: overridden.length + hidden.length > 0 }
    },
    save: (input, owner) =>
      run(programSave({ ...input, author: ownerAuthor(owner) }), {
        owner: owner.person,
      }),
    remove: (name, owner) =>
      run(programRemove({ name, author: ownerAuthor(owner) }), {
        owner: owner.person,
      }),
    restore: (owner) =>
      run(programRestore({ author: ownerAuthor(owner) }), {
        owner: owner.person,
      }),
  }
}

/** What of a session form a Programa keeps: its Climas and the Restrições
 * `presets.toml` has keys for. */
const presetFieldsOf = ({
  moods,
  noMoods,
  child,
  maxDuration,
  since,
  until,
  language,
  unseen,
  noSlow,
  noSad,
}: SessionRequestEditForm): PresetFields =>
  Object.fromEntries(
    Object.entries({
      moods: moods.length > 0 ? moods : undefined,
      noMoods,
      child,
      maxDuration,
      since,
      until,
      language,
      // On by default in a Sessão (#996): only the "off" is the Programa's.
      unseen: unseen === false ? false : undefined,
      noSlow,
      noSad,
    }).filter(([, value]) => value !== undefined),
  )

const SAVE_REASONS: Record<string, ProgramSaveRefusal> = {
  name_required: 'programa-nome',
  name_too_long: 'programa-nome',
  program_name_taken: 'programa-usado',
  empty_program: 'programa-vazio',
}

/** Why the engine refused a Programa: its own reasons, one gone
 * meanwhile, or the engine's failure (logged). */
function programRefusalOf(outcome: { output: ErrorOutput }): ProgramAnswer {
  const { code, reason } = outcome.output.error
  const own = reason === undefined ? undefined : SAVE_REASONS[reason]
  if (own !== undefined) return own
  if (code === 'unknown_program') return 'programa-sumiu'
  logEngineError(outcome)
  return failureOf(outcome)
}

/** "Salvar como Programa" of a session form already read (`fields`), with
 * the name in `programa-nome`: what the engine answered, as the form's
 * refusal, or null once saved. */
export async function saveProgramFrom(
  name: string,
  fields: SessionRequestEditForm,
  owner: Owner,
  programs: Programs,
): Promise<ProgramAnswer | null> {
  const saved = await programs.save(
    {
      name,
      fields: presetFieldsOf(fields),
    },
    owner,
  )
  return saved.exitCode === 0 ? null : programRefusalOf(saved)
}

/** An edit saves the form's fields over `previous`, one she sees: a fixed
 * one becomes her version of it. What the form has no field for stays as
 * the Programa had it: nada violento, and "pode já ter visto" (`unseen:
 * false`, which only a session form saves). */
async function edit(
  action: Extract<ProgramAction, { kind: 'edit' }>,
  form: ProgramsInput,
  owner: Owner,
  programs: Programs,
): Promise<ProgramAnswer> {
  const marked = parseHouseholdDefaults(form)
  if ('refused' in marked) return 'programa-campos'
  const listed = await programs.listed(owner.person)
  if (listed.exitCode !== 0) return programRefusalOf(listed)
  const found = listed.output.find((p) => p.name === action.previous)
  if (found === undefined) return 'programa-sumiu'
  const { noViolence, unseen } = found.fields
  const fields = {
    ...(noViolence !== undefined && { noViolence }),
    ...(unseen === false && { unseen }),
    ...marked.ok,
  } as PresetFields
  const saved = await programs.save(
    { name: action.name, fields, previous: action.previous },
    owner,
  )
  return saved.exitCode === 0 ? 'salvo' : programRefusalOf(saved)
}

async function answerOf(
  action: ProgramAction,
  form: ProgramsInput,
  owner: Owner,
  programs: Programs,
): Promise<ProgramAnswer> {
  if (action.kind === 'edit') return edit(action, form, owner, programs)
  const [done, answer] =
    action.kind === 'remove'
      ? ([await programs.remove(action.name, owner), 'tirado'] as const)
      : ([await programs.restore(owner), 'restaurado'] as const)
  return done.exitCode === 0 ? answer : programRefusalOf(done)
}

/** `POST /meu-gosto/programas/enviar`: edits or takes out one of the
 * Programas the logged-in Dono sees, or brings the fixed ones back, and
 * goes back to Meu gosto saying how it went (`?programa=`). Only a Dono,
 * and only a form of this site. */
async function programsAction(
  request: ProgramsCommand,
  owner: Owner | null,
  programs: Programs,
  origin: string | undefined,
): Promise<Result> {
  const poster = authorize(request, owner, origin)
  if (isResult(poster)) return poster
  const form = request.data
  const action = parseProgramAction(form)
  if (action === null) return rejected('Pedido inválido', 400)
  return destination(
    programsBack(await answerOf(action, form, poster, programs)),
  )
}

/** Meu gosto's "Programas": the ones she sees, whether she changed a
 * fixed one, and the Climas and the Painel the edit form offers. */
export type MyPrograms = {
  programs: readonly ListedPreset[]
  changed: boolean
  choices: DefaultsChoices
}

// --- the app's -----------------------------------------------------------------

export const appPrograms = () => programsFromEngine(appEngine())

/** Meu gosto's "Programas" of `viewer`; null when the engine cannot run
 * here (logged). */
async function myPrograms(
  viewer: string,
  programs: Programs,
  choices: Promise<DefaultsChoices | null>,
): Promise<MyPrograms | null> {
  const [listed, changed, offered] = await Promise.all([
    programs.listed(viewer),
    programs.changed(viewer),
    choices,
  ])
  for (const outcome of [listed, changed])
    if (outcome.exitCode !== 0) logEngineError(outcome)
  if (listed.exitCode !== 0 || changed.exitCode !== 0 || offered === null)
    return null
  return {
    programs: listed.output,
    changed: changed.output,
    choices: offered,
  }
}

export const appMyPrograms = (viewer: string) => {
  const engine = appEngine()
  return myPrograms(
    viewer,
    programsFromEngine(engine),
    defaultsChoices(householdDefaultsFromEngine(engine)),
  )
}

/** Meu gosto's Programas route for the app. */
export const servePrograms = async (request: ProgramsCommand) => {
  const { owner, origin } = await actingIdentity(request.http)
  return programsAction(request, owner, appPrograms(), origin)
}

/** Hoje for a visitor in the app: its art, Nos cinemas and the genres'. */
export const appVisitorHome = visitorHomeReader(
  () => appEngine(),
  logEngineError,
)

/** Makes it before anyone opens it, its art however long it takes: a page
 * without its art is not kept. */
export const warmVisitorHome = () => appVisitorHome(() => new Promise(() => {}))

// The page of a film she watched (#1682, map #1676), `/u/<handle>/viu/<film>`: the mark as the engine gives it
// (`watchedMark`: her Nota, the Sessão nights, through the Visibilidade) and the film's poster. Its Curtidas and
// comments come from `readReactions`, as the Diário entry's do. Server only.

type WatchedPage = {
  readonly mark: WatchedMarkPage
  /** The film's poster, null where TMDB has none. */
  readonly cover: string | null
}

/** Her mark of `film` as `viewer` sees it; `'unknown'` where he cannot (a
 * closed Perfil, the switch off, a film not in her Já viu), null when the
 * engine cannot run. */
async function watchedPage(
  engine: Engine,
  handle: string,
  film: string,
  viewer: string | null,
): Promise<WatchedPage | 'unknown' | null> {
  const mark = await engine.run(watchedMark({ handle, film, viewer }))
  if (mark.exitCode !== 0) {
    if (mark.output.error.code === 'not_found') return 'unknown'
    logEngineError(mark)
    return null
  }
  const covers = await engine.run(filmCovers({ films: [film] }))
  return {
    mark: mark.output,
    cover: covers.exitCode === 0 ? (covers.output[film] ?? null) : null,
  }
}

/** `/u/<handle>/viu/<film>` for the app. */
export const appWatchedPage = (
  handle: string,
  film: string,
  viewer: string | null,
) => watchedPage(appEngine(), handle, film, viewer)
