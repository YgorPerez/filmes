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
  type Outcome,
} from '@filmes/engine'
import { appEngine, logEngineError } from './engine'
import { identity } from './form-post'
import { dirname, join } from 'node:path'
import {
  householdViewers,
  reportingDevice,
  type ReportViewers,
} from './households'
import {
  authFromEnvironment,
  clientNetworkHash,
  FINDER_SCOPE,
  requestLimit,
  type Owner,
} from './owners'
import { tellAdmins } from './operations'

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
  if (sent === null) return { ...(await identity(request)), device: undefined }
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
