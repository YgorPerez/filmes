import { authDatabasePath } from './auth-database-path'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Engine, OpeningTimes } from '@filmes/engine'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { DatabasePool, connectionCache } from '@filmes/engine/sqlite-pool'
import { observer } from '@filmes/engine/sqlite-observer'
import { PROFILE_REFUSED } from '@filmes/finder/web-profile'
import {
  failedRequestId,
  serverFailed,
  withFailureScope,
} from './server-failures'

// The log of each request on the server, modeled on pesquisa-relacionamentos
// (`frontend/src/platform/request-log.ts`): one stdout line per request, `GET /sessoes 200 12ms`, which `docker logs`
// shows. The query and the fragment stay out (an OAuth `code`, a search), and
// the body, the cookies, the e-mail and the IP never enter the line (map #72, "Observability").

type Fetch<Rest extends unknown[]> = (
  request: Request,
  ...rest: Rest
) => Response | Promise<Response>

type Options = {
  /** Where the line goes. On the server, the stdout `docker logs` reads. */
  write?: (line: string) => void
  /** Milliseconds from a clock that only moves forward. */
  now?: () => number
  /** Milliseconds since 1970, the clock the proxy's start is in. */
  wallClock?: () => number
}

/** Longer than this no request waits: Nginx gives up on the app
 * (`proxy_read_timeout`, `nginx/filmes.conf`). */
const LONGEST_SERVER_WAIT_MS = 300_000

/** How long `request` waited between Nginx receiving it and now, in
 * milliseconds: with the one thread busy, no time of the app's own counts it
 * (#5288). Nginx writes `X-Request-Start` over whatever a client sends.
 * Undefined without it, or with a start Nginx cannot have written. */
export function serverWaitMs(
  request: Pick<Request, 'headers'>,
  wallClock: () => number = Date.now,
): number | undefined {
  const sent = request.headers.get('x-request-start') ?? ''
  const [, start] = /^t=(\d{10}\.\d{3})$/.exec(sent) ?? []
  if (start === undefined) return undefined
  const ms = Math.round(wallClock() - Number(start) * 1000)
  return ms >= 0 && ms <= LONGEST_SERVER_WAIT_MS ? ms : undefined
}

/** The path as the log writes it: without the query and the fragment. */
export const loggedPath = (url: string) => new URL(url).pathname

/** How fast a page was (#3484): the Política says that the log of requests has
 * no line of it. A refusal is no measure, and keeps its line. */
const unlogged = ({ method, url }: Request, { ok }: Response) =>
  ok && method === 'POST' && loggedPath(url) === '/api/velocidade'

/** Wraps the server's `fetch`. `rest` are the options Start passes after the
 * request, which go on as they came. */
export function withRequestLog<Rest extends unknown[]>(
  fetch: Fetch<Rest>,
  {
    write = console.log,
    now = () => performance.now(),
    wallClock,
  }: Options = {},
): (request: Request, ...rest: Rest) => Promise<Response> {
  return async (request, ...rest) => {
    const start = now()
    const serverWait = serverWaitMs(request, wallClock)
    // The deploy knows a request's line by this form, to leave it out of the
    // log it keeps (`KEEP_LOG`, `scripts/deploy-plan.ts`).
    const line = (status: number) =>
      `${request.method} ${loggedPath(request.url)} ${status} ${Math.round(now() - start)}ms${serverWait === undefined ? '' : ` serverWait ${serverWait}ms`}`
    let response: Response
    try {
      response = await fetch(request, ...rest)
    } catch (error) {
      write(line(500))
      throw error
    }
    if (!unlogged(request, response)) write(line(response.status))
    return response
  }
}

// The Conta of the web request (#516, map #458): the login sets it as it finds the Dono (`auth.ts`), and the app's
// engine runs every operation of the request with it (`engine.ts`), so each Conta sees only its own Pessoas and
// Sessions. One scope per request, opened by the server (`server.ts`); outside one (a test, the start-up reload)
// there is no Conta. Server only.
//
// The scope also keeps how long each engine call of the request took (#888), which the server sends back as
// `Server-Timing`, and what the request worked out once for all its server functions (`requestMemo`, #995).

/** One engine call of the request: who called it and how long it took. */
export type EngineTiming = {
  readonly name: string
  readonly ms: number
  /** A part of a call (`timedPart`, #1085), inside its call's time. */
  readonly part?: true
}

type Scope = {
  account: string | null
  /** The profile in use that is not the Conta's own (#3676), by its slug. */
  borrowed?: string
  /** Who opened it (#3677), by slug; absent on a Casa's browser (#3679). */
  openedBy?: string
  /** On a Casa's browser, that Casa: what it plays there is of no other (#4068). */
  openedIn?: string
  /** Why the profile in use did not let the request through. */
  refused?: string
  readonly timings: EngineTiming[]
  /** When the request came, by `performance.now`. */
  readonly since: number
  /** How long it had waited by then (`serverWaitMs`). */
  readonly serverWait: number | undefined
  /** `GET /sessoes/nova`: the method and the path, never the query. */
  readonly label: string
  /** What `requestMemo` worked out, by key. */
  readonly memo: Map<string, unknown>
}

const scope = new AsyncLocalStorage<Scope>()

/** Runs one request in a scope of its own, with no Conta yet. `label` names
 * the request in the slow-call log line; `signal` aborts once nobody waits
 * for the answer; `serverWait` is how long it waited to begin (`serverWaitMs`). */
export const withRequestScope = <A>(
  run: () => A,
  label = '',
  signal?: AbortSignal,
  serverWait?: number,
): A =>
  withFailureScope(
    () =>
      scope.run(
        {
          account: null,
          timings: [],
          since: performance.now(),
          serverWait,
          label,
          memo: new Map(),
        },
        run,
      ),
    { signal, reports: label.endsWith(' /api/falhas') },
  )

/** The request's Conta, found by the login. */
export function setRequestAccount(account: string): void {
  const current = scope.getStore()
  if (current) current.account = account
}

/** The rest of the request runs in the profile of `person`, whom another
 * Conta, `openedBy`'s, opened, or nobody signed in, on a Casa's browser
 * of `openedIn` (#3679): as her, without what takes her own sign-in. */
export function setBorrowedProfile(
  person: string,
  { openedBy, openedIn }: Pick<Scope, 'openedBy' | 'openedIn'>,
): void {
  const current = scope.getStore()
  if (!current) return
  current.account = null
  current.borrowed = person
  if (openedBy === undefined) delete current.openedBy
  else current.openedBy = openedBy
  if (openedIn === undefined) delete current.openedIn
  else current.openedIn = openedIn
}

/** Of `households`, those a profile may play in here: on a Casa's browser that
 * Casa alone, whatever others she is in (#4068). */
export function playableHere<H extends { household: string }>(
  households: readonly H[],
): readonly H[] {
  const { openedIn } = scope.getStore() ?? {}
  return openedIn === undefined
    ? households
    : households.filter(({ household }) => household === openedIn)
}

/** `run` as the Casa's browser itself (#3679), for its own page and what plays
 * there: they name whoever they are of, and check each PIN. The rest of the
 * request goes on in the profile it has open. One that a Conta opened stays as
 * it is. */
export function asCasaBrowser<A>(run: () => A): A {
  const current = scope.getStore()
  if (current?.borrowed === undefined || current.openedBy !== undefined)
    return run()
  const { borrowed: _, ...own } = current
  return scope.run(own, run)
}

/** What `setBorrowedProfile` kept for the request, if anything. */
export function borrowedProfile() {
  const { borrowed, openedBy } = scope.getStore() ?? {}
  return borrowed === undefined
    ? undefined
    : { borrowed, ...(openedBy !== undefined && { openedBy }) }
}

/** The answer of the request says that the profile in use refused it. */
export function noteRefusal(reason: string): void {
  const current = scope.getStore()
  if (current) current.refused = reason
}

/** The request's Conta, if the login found one. */
export const requestAccount = (): string | undefined =>
  scope.getStore()?.account ?? undefined

/** Keeps one engine call's time in the request's scope; none outside. */
function recordEngineTiming(timing: EngineTiming): void {
  scope.getStore()?.timings.push(timing)
}

/** The engine calls of the request so far, in the order they ended. */
export const requestTimings = (): readonly EngineTiming[] =>
  scope.getStore()?.timings ?? []

/** How long the server has had the request, in milliseconds; undefined outside
 * one. The clients tell it from the network's time (#4867). */
export const requestMs = (): number | undefined => {
  const since = scope.getStore()?.since
  return since === undefined ? undefined : performance.now() - since
}

/** How long the request waited for the server before `requestMs` began, in
 * milliseconds; undefined when nobody said (#5288). */
export const requestServerWaitMs = (): number | undefined =>
  scope.getStore()?.serverWait

/** The request's label (`GET /sessoes/nova`), empty outside a scope. */
const requestLabel = (): string => scope.getStore()?.label ?? ''

/** `compute()` once per request under `key`: a page rendered on the server
 * calls a dozen server functions, and each would look the Dono up again
 * (#995). Outside a scope it computes every time. */
export function requestMemo<A>(key: string, compute: () => A): A {
  const memo = scope.getStore()?.memo
  if (!memo) return compute()
  if (!memo.has(key)) memo.set(key, compute())
  return memo.get(key) as A
}

/** The cookie `name` that `request` brings. */
export function readCookie(request: Request, name: string) {
  return request.headers
    .get('cookie')
    ?.split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${name}=`))
    ?.slice(name.length + 1)
}

/** Which phone this is (#3204): a hash the app makes, so the same one
 * entering again replaces its entry. An app from before it sends none. */
export function installationOf(request: Request) {
  const sent = request.headers.get('x-finder-installation') ?? ''
  return /^[a-f0-9]{64}$/.test(sent) ? sent : undefined
}

// Whether a form post came from this site, for the Link da Sessão's
// routes: the group swipe's Votos (#182) and the Perguntas par a par
// (#181). Server only.

/** A form of this site. The link's pages send no referrer
 * (`no-referrer`), so a browser posts their forms with `Origin: null`;
 * then `Sec-Fetch-Site`, which a page cannot forge, says where the form
 * was. Without it, the `Origin` must be this site's. */
export function fromThisSite(
  request: Pick<Request, 'headers'>,
  origin: string | undefined,
): boolean {
  const site = request.headers.get('sec-fetch-site')
  if (site !== null) return site === 'same-origin'
  return origin !== undefined && request.headers.get('origin') === origin
}

// The environment variables most of the app server reads. Read on each call, so a variable set while the server runs
// counts. Every one the server reads is described, and checked as it starts, in `server/variables.server.ts`.

const optional = (value: string | undefined) => value?.trim() || undefined

export const serverEnv = (env: NodeJS.ProcessEnv = process.env) => ({
  /** The site's own address, e.g. `https://cinema.example`: the Google
   * redirect is `<APP_ORIGIN>/auth/callback`. Without it, login stays off. */
  APP_ORIGIN: optional(env.APP_ORIGIN),
  GOOGLE_CLIENT_ID: optional(env.GOOGLE_CLIENT_ID),
  GOOGLE_CLIENT_SECRET: optional(env.GOOGLE_CLIENT_SECRET),
  FILMES_TRAKT_CLIENT_ID: optional(env.FILMES_TRAKT_CLIENT_ID),
  /** The Finder's app at Simkl, "Server apps & services" (#4197). Without
   * both, Simkl is not offered. */
  FILMES_SIMKL_CLIENT_ID: optional(env.FILMES_SIMKL_CLIENT_ID),
  FILMES_SIMKL_CLIENT_SECRET: optional(env.FILMES_SIMKL_CLIENT_SECRET),
  /** The Finder's app at AniList (#4198). Without both, AniList is not
   * offered. */
  FILMES_ANILIST_CLIENT_ID: optional(env.FILMES_ANILIST_CLIENT_ID),
  FILMES_ANILIST_CLIENT_SECRET: optional(env.FILMES_ANILIST_CLIENT_SECRET),
  /** The Finder's app at MyAnimeList (#4199). Its keys alone turn nothing on:
   * it is offered only with `FILMES_MAL_ON=on` too. */
  FILMES_MAL_CLIENT_ID: optional(env.FILMES_MAL_CLIENT_ID),
  FILMES_MAL_CLIENT_SECRET: optional(env.FILMES_MAL_CLIENT_SECRET),
  FILMES_MAL_ON: optional(env.FILMES_MAL_ON),
  /** The connected services the Dono turned off (#4193), by name: `simkl,kitsu`. */
  FILMES_CONNECTIONS_OFF: optional(env.FILMES_CONNECTIONS_OFF),
  /** A base64-encoded 32-byte AES key, kept in the VPS app environment. It
   * seals the tokens of every connected service. */
  FILMES_TRAKT_TOKEN_KEY: optional(env.FILMES_TRAKT_TOKEN_KEY),
  /** The VAPID private key for web push (ADR 0011): a base64 PKCS#8 P-256
   * key that `prepare-vps.sh` generates once. Without it, push stays off. */
  FILMES_VAPID_CHAVE: optional(env.FILMES_VAPID_CHAVE),
  /** Web sessions and the MCP connector's OAuth clients and tokens (ADR 0005, 0007). */
  AUTH_DATABASE_PATH: authDatabasePath(env),
  /** The filmes-dados checkout, where the Pessoas (and their `email:`) are. */
  DATA_REPO_PATH: optional(env.DATA_REPO_PATH) ?? '/data/filmes-dados',
  /** The derived SQLite the engine reads, `/data/db/<version>.sqlite` on the
   * VPS (`db:publish`, ADR 0006). Unset before the first publish: the pages
   * that need it say the engine is not ready, and the rest still answer. */
  FILMES_DATABASE: optional(env.FILMES_DATABASE),
  /** The id of Finder's own Cast receiver (#4029). Without it, the player's
   * Transmitir uses Google's. */
  FILMES_CAST_RECEIVER: optional(env.FILMES_CAST_RECEIVER),
  /** `on`: the clients send Relatórios de falha (#2924). Off by default, and
   * in production until the release (#2934). */
  FILMES_FAILURE_REPORTS: optional(env.FILMES_FAILURE_REPORTS),
  /** What seals the build's source maps (#2929), the same in the build and
   * here. Without it a report has the built files' lines. */
  FILMES_SOURCE_MAPS_KEY: optional(env.FILMES_SOURCE_MAPS_KEY),
  /** Where the maps of the last week's builds stay (`keepMaps`). */
  FILMES_SOURCE_MAPS: optional(env.FILMES_SOURCE_MAPS),
  /** The app's updates (`app-updates.ts`) and, in `maps`, its JavaScript's
   * source maps (#2935). */
  FILMES_UPDATES: optional(env.FILMES_UPDATES),
  /** The e2e's stand-in for Google; ignored unless APP_ORIGIN is local. */
  GOOGLE_STUB_ORIGIN: optional(env.GOOGLE_STUB_ORIGIN),
})

// How long each engine call of a request took (#888, map #887): the app's engine (`engine.ts`) times every `run`,
// keeps it in the request's scope (`server-env.ts`) and writes a log line for a call over `SLOW_ENGINE_MS`; the
// server (`server.ts`) sends the request's calls back as `Server-Timing`, which the browser's network panel shows,
// with the parts a call names (the Estatísticas' sections, #1085). A call is named by the function that called the
// engine (`options`, `seedTiles`), read from the stack: no Pessoa, no slug, no query ever enters the name. Server
// only.

/** An engine call slower than this gets a log line. */
const SLOW_ENGINE_MS = 500

/** At most this many calls go in the header; the total always does. */
const MAX_ENTRIES = 40

/** The name of the timing wrapper's own frame, which the stack skips. */
const WRAPPER = 'timedEngineRun'

/** The name of the function that called the engine, from a stack trace:
 * the first frame after the wrapper's, `options` of `Object.options`, the
 * file's name for an anonymous one; `engine` when there is none. */
export function callerOf(stack: string | undefined): string {
  const lines = (stack ?? '').split('\n')
  const after = lines.findIndex((line) => line.includes(WRAPPER))
  let passedOn = false
  for (const line of lines.slice(after + 1)) {
    const frame = /^\s*at (?:async )?(?:(.+?) \()?(.+?)(?::\d+)*\)?$/.exec(line)
    if (!frame) continue
    const [, fn, file = ''] = frame
    const name = fn?.split('.').at(-1)
    const base = file
      .split(/[/\\]/)
      .at(-1)
      ?.replace(/[-.][^-.]*$/, '')
    const chosen = name && name !== '<anonymous>' ? name : base
    const clean = (chosen ?? '').replace(/[^\w-]/g, '')
    // An engine over another (`asSessionLink`): who asked it is further on.
    if (clean === 'run') {
      passedOn = true
      continue
    }
    return clean === '' ? 'engine' : clean
  }
  return passedOn ? 'run' : 'engine'
}

/** The log line of one open or preparation of a new Session (#4541), slow or
 * not, so an open that found its list ready is told from one that computed it:
 * `engine: open computed ok 4297ms: request 12ms, candidates 900ms, signals
 * 2100ms (+300ms sources), rest 4ms; 6 source asks`. */
const openingLine = (times: OpeningTimes) => {
  const ms = (time: number) => `${Math.round(time)}ms`
  const stages = times.stages.map(
    ({ stage, ms: own, sourceMs }) =>
      `${stage} ${ms(own)}${sourceMs >= 0.5 ? ` (+${ms(sourceMs)} sources)` : ''}`,
  )
  return `engine: ${times.kind} ${times.list} ${times.ended} ${ms(times.totalMs)}: ${[
    ...stages,
    `rest ${ms(times.restMs)}`,
  ].join(', ')}; ${times.sourceAsks} source asks`
}

// What held the server's one thread (#5288): a timer that goes off late says for how long nothing else ran, and the
// engine calls that ran meanwhile say who may have held it. A line has no address and no name of anyone: only the
// calls' own names, as above. `cpu` tells the server computing from the machine leaving it stopped.

/** How often the thread is looked at. */
const LOOK_MS = 100

/** Held for longer than this, the thread gets a log line. */
const HELD_MS = 1000

/** At most this many engine calls go in the line. */
const MAX_HOLDERS = 5

type RunningCall = { name: string; from: number; to?: number }

/** The engine calls that run, and the ones that ended since the last look;
 * undefined with no watch. */
let runningCalls: Set<RunningCall> | undefined

/** A look this late or less is the timer's own, and holds nothing. */
const JITTER_MS = 20

/** For how long the thread was held since the watch began, in milliseconds;
 * undefined with no watch. */
let threadHeld: (() => number) | undefined

/** The processor time the server used so far, its workers included, in
 * milliseconds. */
const processCpu = () => {
  const { user, system } = process.cpuUsage()
  return (user + system) / 1000
}

/** What may stop the server other than its own work, so far (Falha 134): how
 * much it read from the disk, the database's pages out of memory among it, and
 * how many times the machine took the processor from it. */
interface Stops {
  readonly diskMb: number
  readonly preempted: number
}

/** `fsRead` counts blocks of 512 bytes. */
const processStops = (): Stops => {
  const { fsRead, involuntaryContextSwitches } = process.resourceUsage()
  return { diskMb: fsRead / 2048, preempted: involuntaryContextSwitches }
}

/** `, disk 61MB, preempted 3`: what stopped the server between the two, and
 * nothing of what did not. */
const stoppedText = (before: Stops, after: Stops) => {
  const disk = Math.round(after.diskMb - before.diskMb)
  const preempted = after.preempted - before.preempted
  return [
    ...(disk > 0 ? [`, disk ${disk}MB`] : []),
    ...(preempted > 0 ? [`, preempted ${preempted}`] : []),
  ].join('')
}

/** Watches the thread and writes a line each time it was held for over 1 s.
 * `look` is what the timer calls. The options are for the tests. */
export function watchThread({
  now = () => performance.now(),
  cpu = processCpu,
  stops = processStops,
  write = (line) => console.log(line),
}: {
  now?: () => number
  /** The processor time the server used so far, in milliseconds. */
  cpu?: () => number
  stops?: () => Stops
  write?: (line: string) => void
} = {}): { look: () => void; stop: () => void } {
  const calls = new Set<RunningCall>()
  runningCalls = calls
  let last = now()
  let lastCpu = cpu()
  let lastStops = stops()
  let heldBefore = 0
  // The part since the last look counts too: a call may end inside a hold.
  const heldSoFar = () => {
    const late = now() - last - LOOK_MS
    return heldBefore + (late > JITTER_MS ? late : 0)
  }
  threadHeld = heldSoFar
  function look() {
    heldBefore = heldSoFar()
    const time = now()
    const used = cpu()
    const stopped = stops()
    const held = time - last - LOOK_MS
    if (held > HELD_MS) {
      const during = ({ from, to = time }: RunningCall) =>
        to - Math.max(from, last)
      const names = new Set(
        [...calls].sort((a, b) => during(b) - during(a)).map((c) => c.name),
      )
      write(
        `server: thread held ${Math.round(held)}ms, cpu ${Math.round(used - lastCpu)}ms${stoppedText(lastStops, stopped)}, engine calls: ${[...names].slice(0, MAX_HOLDERS).join(', ') || 'none'}`,
      )
    }
    for (const call of calls) if (call.to !== undefined) calls.delete(call)
    last = time
    lastCpu = used
    lastStops = stopped
  }
  const timer = setInterval(look, LOOK_MS)
  timer.unref()
  return {
    look,
    stop: () => {
      clearInterval(timer)
      if (runningCalls === calls) runningCalls = undefined
      if (threadHeld === heldSoFar) threadHeld = undefined
    },
  }
}

/** At most this many parts go in a slow call's line, the longest first. */
const MAX_PARTS = 6

/** What a slow call spent its time on (#5582): `cpu 900ms, held 1200ms;
 * started 700ms, tiles 90ms`, with `stoppedText` after them. The numbers are the whole server's while the
 * call ran, so another call's work counts too; a call that only waited for a
 * source has little of either. */
const spentLine = (
  cpuMs: number,
  heldMs: number | undefined,
  stopped: string,
  parts: ReadonlyMap<string, number>,
) => {
  const ms = (name: string, time: number) => `${name} ${Math.round(time)}ms`
  const whole =
    [
      ms('cpu', cpuMs),
      ...(heldMs === undefined ? [] : [ms('held', heldMs)]),
    ].join(', ') + stopped
  const longest = [...parts]
    .sort(([, a], [, b]) => b - a)
    .slice(0, MAX_PARTS)
    .map(([name, time]) => ms(name, time))
  return [whole, longest.join(', ')].filter(Boolean).join('; ')
}

/** `base`, each call timed into the request's scope, and a log line for each
 * opening of a Session and for a call over `SLOW_ENGINE_MS`. `now`, `cpu` and `write` are for the tests. */
export function timedEngine(
  base: Engine,
  {
    now = () => performance.now(),
    cpu = processCpu,
    stops = processStops,
    write = (line: string) => console.log(line),
  }: {
    now?: () => number
    cpu?: () => number
    stops?: () => Stops
    write?: (line: string) => void
  } = {},
): Engine {
  const run: Engine['run'] = async function timedEngineRun(effect, options) {
    const site = new Error('engine call')
    const name = callerOf(site.stack)
    // The parts the call names (`timedPart`, #1085), as `statsPage.crew`.
    const parts = new Map<string, number>()
    const onTiming = (part: string, partMs: number) => {
      parts.set(part, (parts.get(part) ?? 0) + partMs)
      options?.onTiming?.(part, partMs)
      recordEngineTiming({ name: `${name}.${part}`, ms: partMs, part: true })
    }
    const start = now()
    const call: RunningCall = { name, from: start }
    runningCalls?.add(call)
    const cpuBefore = cpu()
    const stopsBefore = stops()
    const heldBefore = threadHeld?.()
    try {
      return await base.run(effect, {
        ...options,
        onTiming,
        onInternal: (error) => void serverFailed(error, site),
        onOpening: (times) => write(openingLine(times)),
      })
    } finally {
      call.to = now()
      const ms = call.to - start
      recordEngineTiming({ name, ms })
      if (ms > SLOW_ENGINE_MS) {
        const label = requestLabel()
        const held = threadHeld?.()
        const spent = spentLine(
          cpu() - cpuBefore,
          held === undefined || heldBefore === undefined
            ? undefined
            : held - heldBefore,
          stoppedText(stopsBefore, stops()),
          parts,
        )
        write(
          `engine: slow ${name} ${Math.round(ms)}ms${label ? ` (${label})` : ''}: ${spent}`,
        )
      }
    }
  }
  return { run, dispose: base.dispose }
}

/** `Server-Timing` for the request's engine calls: one entry per call and
 * per part a call named, in the order they ended
 * (`e1;desc="options";dur=12.3`), and the calls' sum as `engine`, without
 * the parts, which are inside their calls. `ms`, the whole request's time on
 * the server, is `server`, and `serverWait`, its wait before
 * that. Undefined with none of them. */
export function serverTimingHeader(
  timings: readonly EngineTiming[],
  ms?: number,
  serverWait?: number,
): string | undefined {
  // A failed request says its number (#2929): the page reads it there
  // (`useFailedRequests`), whatever the answer says.
  const failure = failedRequestId()
  const dur = (ms: number) => Math.round(ms * 10) / 10
  const whole = [
    ...(failure ? [`failure;desc="${failure}"`] : []),
    ...(serverWait === undefined ? [] : [`serverWait;dur=${dur(serverWait)}`]),
    ...(ms === undefined ? [] : [`server;dur=${dur(ms)}`]),
  ]
  if (timings.length === 0) return whole.join(', ') || undefined
  const calls = timings.filter((t) => t.part !== true)
  const total = calls.reduce((sum, t) => sum + t.ms, 0)
  return [
    ...whole,
    `engine;desc="${calls.length} engine calls";dur=${dur(total)}`,
    ...timings
      .slice(0, MAX_ENTRIES)
      .map((t, i) => `e${i + 1};desc="${t.name}";dur=${dur(t.ms)}`),
  ].join(', ')
}

/** `response` with the request's `Server-Timing`; a response whose headers
 * cannot change (a fetched one) is copied first. */
export function withServerTiming(
  response: Response,
  timings: readonly EngineTiming[],
  ms?: number,
  serverWait?: number,
): Response {
  return withHeader(
    response,
    'Server-Timing',
    serverTimingHeader(timings, ms, serverWait),
  )
}

/** The JSON object of `response` with the time the server took, for an app
 * that asked for it, and the request's wait before that for one that also
 * takes it out of the page (`withServerWait`); any other answer goes as it is. */
export async function withServerMs(
  response: Response,
  withServerWait = false,
): Promise<Response> {
  const ms = requestMs()
  if (ms === undefined || !response.ok || response.status === 204)
    return response
  const text = await response.text()
  const serverWait = withServerWait ? requestServerWaitMs() : undefined
  const waited = serverWait === undefined ? '' : `,"serverWaitMs":${serverWait}`
  const rest = /^\{(?!\})/.test(text) ? `,${text.slice(1)}` : text.slice(1)
  return new Response(
    text.startsWith('{')
      ? `{"serverMs":${Math.round(ms)}${waited}${rest}`
      : text,
    response,
  )
}

/** `response`, saying what the profile in use refused (`noteRefusal`). That is
 * no failure of the site: neither the page drawn in its place nor the error of
 * a server function, which a page would ask again (`ui/page-reads.ts`). */
export function withProfileRefusal(response: Response): Response {
  const refused = scope.getStore()?.refused
  return withHeader(
    refused && response.status === 500
      ? new Response(response.body, {
          status: 403,
          headers: response.headers,
        })
      : response,
    PROFILE_REFUSED,
    refused,
  )
}

function withHeader(
  response: Response,
  name: string,
  value: string | undefined,
) {
  if (value === undefined) return response
  try {
    response.headers.append(name, value)
    return response
  } catch {
    const copy = new Response(response.body, response)
    copy.headers.append(name, value)
    return copy
  }
}

// `auth.sqlite`: web sessions, Google login attempts, the MCP OAuth clients, codes and tokens (#120), and the Session
// link signing key (#180). Losing the database forces a new login and invalidates links already shared (ADR 0005).
// Append migrations here and never edit an applied one. Both images open the same file during a deploy, so changes
// must be additive.
export const AUTH_MIGRATIONS: readonly string[] = [
  // `email` and not the Pessoa: the Dono gate runs again on every request
  // (`auth.ts`), so a Pessoa who stops being Dono is out at once.
  `CREATE TABLE web_sessions (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL,
    expires_at INTEGER NOT NULL) STRICT;
  CREATE TABLE google_attempts (state_hash TEXT PRIMARY KEY,
    browser_hash TEXT NOT NULL, verifier TEXT NOT NULL, purpose TEXT NOT NULL,
    payload TEXT NOT NULL, expires_at INTEGER NOT NULL) STRICT;`,
  // The MCP connector's OAuth (#120, `oauth-server.ts`). Clients come from
  // dynamic registration and are public (no secret). A grant is one
  // connection of one client for one email; its codes and tokens are stored
  // by their hash and go when the grant goes. `email`, as in `web_sessions`:
  // the Dono gate runs again on every token use.
  `CREATE TABLE oauth_clients (client_id TEXT PRIMARY KEY, name TEXT NOT NULL,
    redirect_uris TEXT NOT NULL, created_at INTEGER NOT NULL) STRICT;
  CREATE TABLE oauth_codes (code_hash TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES oauth_clients ON DELETE CASCADE,
    redirect_uri TEXT NOT NULL, code_challenge TEXT NOT NULL,
    scope TEXT NOT NULL, resource TEXT NOT NULL, email TEXT NOT NULL,
    expires_at INTEGER NOT NULL) STRICT;
  CREATE TABLE oauth_grants (grant_id TEXT PRIMARY KEY,
    client_id TEXT NOT NULL REFERENCES oauth_clients ON DELETE CASCADE,
    email TEXT NOT NULL, scope TEXT NOT NULL, resource TEXT NOT NULL,
    created_at INTEGER NOT NULL) STRICT;
  CREATE TABLE oauth_tokens (token_hash TEXT PRIMARY KEY,
    grant_id TEXT NOT NULL REFERENCES oauth_grants ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('access', 'refresh')),
    expires_at INTEGER NOT NULL) STRICT;
  CREATE INDEX oauth_tokens_grant ON oauth_tokens (grant_id);`,
  // Stable signing key shared by both images. A Session link expires
  // against the live Session file, independently of this database.
  `CREATE TABLE session_link_key (id INTEGER PRIMARY KEY CHECK (id = 1),
    secret BLOB NOT NULL CHECK (length(secret) = 32)) STRICT;`,
  // A grant row exists only with consent. Tokens are encrypted with the VPS
  // key, separately from the data repository and the derived database.
  `CREATE TABLE trakt_grants (person TEXT PRIMARY KEY, identity_hash TEXT NOT NULL,
    tokens BLOB NOT NULL, expires_at INTEGER NOT NULL, refresh_until INTEGER NOT NULL DEFAULT 0) STRICT;
  CREATE TABLE trakt_attempts (person TEXT PRIMARY KEY, state_hash TEXT NOT NULL,
    session_hash TEXT NOT NULL REFERENCES web_sessions(token_hash) ON DELETE CASCADE,
    verifier TEXT NOT NULL, expires_at INTEGER NOT NULL, claimed INTEGER NOT NULL DEFAULT 0) STRICT;`,
  // The MCP connector's device flow (#433, RFC 8628). Both codes are stored
  // by their hash; `email` is set when a Dono approves on the page, and the
  // row goes when the client trades it or it expires.
  `CREATE TABLE oauth_device_codes (device_hash TEXT PRIMARY KEY,
    user_hash TEXT NOT NULL UNIQUE,
    client_id TEXT NOT NULL REFERENCES oauth_clients ON DELETE CASCADE,
    scope TEXT NOT NULL, resource TEXT NOT NULL, email TEXT,
    denied INTEGER NOT NULL DEFAULT 0, polled_at INTEGER NOT NULL DEFAULT 0,
    expires_at INTEGER NOT NULL) STRICT;`,
  // The account of a web session (#497): the gate is the account, which
  // Google's `sub` names, and no longer the e-mail. A session from before
  // has none and finds it by its e-mail.
  `ALTER TABLE web_sessions ADD COLUMN account TEXT;`,
  // The sign-ups of the last hour (#527), by the hash of the client's IP:
  // the login callback refuses a new account past `[sign_ups]
  // per_hour_per_ip` of `config/limits.toml`, and drops each row an hour
  // after it was written.
  `CREATE TABLE sign_ups (ip_hash TEXT NOT NULL, at INTEGER NOT NULL) STRICT;
  CREATE INDEX sign_ups_ip ON sign_ups (ip_hash, at);`,
  // The MCP connector on accounts (#524): a grant keeps its account, and so
  // do the code and the device code that lead to one. `email` stays, NOT
  // NULL, for the image of before during a deploy. A grant from before has
  // none: its e-mail finds the account once, and the grant keeps it.
  `ALTER TABLE oauth_codes ADD COLUMN account TEXT;
  ALTER TABLE oauth_grants ADD COLUMN account TEXT;
  ALTER TABLE oauth_device_codes ADD COLUMN account TEXT;`,
  // When a grant was last used (#2112), for her list of connected phones
  // and connectors in Meu gosto: set by each token issued and, at most once
  // a minute, by each access token checked. A grant from before has none.
  `ALTER TABLE oauth_grants ADD COLUMN used_at INTEGER;`,
  // The phone's one-use links to the site, signed in (#2173,
  // `site-sign-in.ts`): the key's hash, her Conta and the page, for two
  // minutes; opening one deletes it.
  `CREATE TABLE site_links (token_hash TEXT PRIMARY KEY, account TEXT NOT NULL,
    email TEXT NOT NULL, path TEXT NOT NULL, expires_at INTEGER NOT NULL) STRICT;`,
  `ALTER TABLE web_sessions ADD COLUMN confirmed_until INTEGER;
   ALTER TABLE web_sessions ADD COLUMN confirmation_scope TEXT;`,
  // What a session asked and waits for Google again (#3203, `owners.ts`):
  // one per session, for five minutes; coming back from Google deletes the
  // row and runs it, and it goes with its session.
  `CREATE TABLE asked_actions (session_hash TEXT PRIMARY KEY
      REFERENCES web_sessions(token_hash) ON DELETE CASCADE,
    id TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL,
    input TEXT NOT NULL, origin TEXT NOT NULL, expires_at INTEGER NOT NULL) STRICT;`,
  // The Casa her confirmation connects the phone to (#3199); none for a code
  // that connects no phone.
  `ALTER TABLE oauth_codes ADD COLUMN household TEXT;`,
  // Whose profile a signed-in browser has open (#3676). Only
  // `profile-session.ts` reads and writes them; a session without `profile`
  // is in its own Conta's, as before.
  `ALTER TABLE web_sessions ADD COLUMN profile TEXT;
   ALTER TABLE web_sessions ADD COLUMN profile_household TEXT;
   ALTER TABLE web_sessions ADD COLUMN profile_membership TEXT;
   ALTER TABLE web_sessions ADD COLUMN signed_membership TEXT;
   ALTER TABLE web_sessions ADD COLUMN profile_pin_salt TEXT;
   ALTER TABLE web_sessions ADD COLUMN profile_proof_hash TEXT;
   ALTER TABLE web_sessions ADD COLUMN profile_until INTEGER;`,
  // When a login with a `profile` ends (#3676). Its `expires_at` is then 0:
  // the image before profiles, which a rollback brings back, reads it as
  // signed out, and not as the Conta that signed in.
  `ALTER TABLE web_sessions ADD COLUMN login_expires_at INTEGER;`,
  // A phone in no Casa asked for the code, so her confirmation connects it to
  // hers, which stays here until the phone trades the code (#3985).
  `ALTER TABLE oauth_device_codes ADD COLUMN casa INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE oauth_device_codes ADD COLUMN household TEXT;`,
  // What a Chromecast plays for a login (#4029, `cast.ts`): a code for two
  // minutes, then the hash of the grant it was traded for. `profile` is the
  // `OpenedProfile` it plays as, and `membership` that Pessoa's in the Casa.
  // It goes with the login; `ends_at` is the end of the proof of a PIN.
  `CREATE TABLE cast_grants (code_hash TEXT PRIMARY KEY, grant_hash TEXT UNIQUE,
    session_hash TEXT NOT NULL
      REFERENCES web_sessions(token_hash) ON DELETE CASCADE,
    account TEXT NOT NULL, profile TEXT NOT NULL, household TEXT NOT NULL,
    membership TEXT NOT NULL, film TEXT NOT NULL,
    expires_at INTEGER NOT NULL, ends_at INTEGER) STRICT;
  CREATE INDEX cast_grants_session ON cast_grants (session_hash);`,
  // The connected services after Trakt (#4193, `connected-service.ts`), one
  // row per service and Pessoa. Trakt's own stay where they are, for the
  // image of before, and the default says which service they are of.
  // `service_syncs` is what the last sync of any of them left, and it goes
  // with its grant: gone, or made again (only that sets `identity_hash`; a
  // renewal does not). Triggers, so it is so for the image of before too.
  `ALTER TABLE trakt_grants ADD COLUMN service TEXT NOT NULL DEFAULT 'trakt';
  ALTER TABLE trakt_attempts ADD COLUMN service TEXT NOT NULL DEFAULT 'trakt';
  CREATE TABLE service_grants (service TEXT NOT NULL, person TEXT NOT NULL,
    identity_hash TEXT NOT NULL, tokens BLOB NOT NULL, expires_at INTEGER NOT NULL,
    refresh_until INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (service, person)) STRICT;
  CREATE TABLE service_attempts (service TEXT NOT NULL, person TEXT NOT NULL,
    state_hash TEXT NOT NULL,
    session_hash TEXT NOT NULL REFERENCES web_sessions(token_hash) ON DELETE CASCADE,
    verifier TEXT NOT NULL, expires_at INTEGER NOT NULL,
    claimed INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (service, person)) STRICT;
  CREATE TABLE service_syncs (service TEXT NOT NULL, person TEXT NOT NULL,
    cursor TEXT, synced_at INTEGER, failure TEXT, PRIMARY KEY (service, person)) STRICT;
  CREATE TRIGGER trakt_grant_gone AFTER DELETE ON trakt_grants BEGIN
    DELETE FROM service_syncs WHERE service = OLD.service AND person = OLD.person; END;
  CREATE TRIGGER trakt_grant_again AFTER UPDATE OF identity_hash ON trakt_grants BEGIN
    DELETE FROM service_syncs WHERE service = OLD.service AND person = OLD.person; END;
  CREATE TRIGGER service_grant_gone AFTER DELETE ON service_grants BEGIN
    DELETE FROM service_syncs WHERE service = OLD.service AND person = OLD.person; END;
  CREATE TRIGGER service_grant_again AFTER UPDATE OF identity_hash ON service_grants BEGIN
    DELETE FROM service_syncs WHERE service = OLD.service AND person = OLD.person; END;`,
  // When the last sync started, whatever came of it, until when the service
  // asked to wait, and until when the one running now has it (#4197).
  `ALTER TABLE service_syncs ADD COLUMN tried_at INTEGER;
  ALTER TABLE service_syncs ADD COLUMN wait_until INTEGER;
  ALTER TABLE service_syncs ADD COLUMN running_until INTEGER NOT NULL DEFAULT 0;`,
  // A replacement grant or a new reader invalidates the previous lease.
  `ALTER TABLE service_syncs ADD COLUMN lease TEXT;`,
  // A sync record on hold until the data it goes with is kept (#4884).
  `ALTER TABLE service_syncs ADD COLUMN staged TEXT;`,
  // A login of a service that began in the app (#4231): it has no session of
  // the site, which a row of the other attempts must have.
  `CREATE TABLE service_app_attempts (service TEXT NOT NULL, person TEXT NOT NULL,
    state_hash TEXT NOT NULL, expires_at INTEGER NOT NULL,
    PRIMARY KEY (service, person)) STRICT;`,
]

/** When a login ends, in SQL. A bare `web_sessions.expires_at` is 0 while the
 * login has a profile. */
export const LOGIN_ENDS =
  'coalesce(web_sessions.login_expires_at, web_sessions.expires_at)'

export const tokenHash = (token: string) =>
  createHash('sha256').update(token).digest('base64url')

function migrateAuth(
  path: string,
  changes: readonly string[] = AUTH_MIGRATIONS,
) {
  const db = new DatabaseSync(path)
  try {
    observer?.opened('auth', db)
    db.exec(
      // `secure_delete`: a deleted row's bytes are zeroed, not left in a
      // free page (#606).
      'PRAGMA busy_timeout = 10000; PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY;',
    )
    db.exec('BEGIN IMMEDIATE')
    try {
      db.exec(
        'CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, checksum TEXT NOT NULL) STRICT',
      )
      for (const [index, sql] of changes.entries()) {
        const version = index + 1
        const checksum = tokenHash(sql)
        const applied = db
          .prepare('SELECT checksum FROM schema_migrations WHERE version = ?')
          .get(version)
        if (applied && applied.checksum !== checksum)
          throw new Error(`Migration ${version} changed after being applied.`)
        if (!applied) {
          db.exec(sql)
          db.prepare('INSERT INTO schema_migrations VALUES (?, ?)').run(
            version,
            checksum,
          )
        }
      }
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    return db
  } catch (error) {
    db.close()
    throw error
  }
}

const pool = new DatabasePool()
export function closeAuthDatabases() {
  pool.close()
}
process.once('exit', closeAuthDatabases)

type Session = { email: string; account: string | null; expires: number }
const sessions = connectionCache<Session>()

function session(db: DatabaseSync, hash: string, now: number) {
  const { cache, version } = sessions(db)
  const hit = cache.get(hash, version)
  if (hit) return hit.expires > now ? hit : null
  const row = db
    .prepare(
      `SELECT email, account, ${LOGIN_ENDS} AS ends FROM web_sessions WHERE token_hash = ? AND ${LOGIN_ENDS} > ?`,
    )
    .get(hash, now)
  if (typeof row?.email !== 'string') return null
  const value = {
    email: row.email,
    account: typeof row.account === 'string' ? row.account : null,
    expires: Number(row.ends),
  }
  cache.set(hash, version, value)
  return value
}

/** The caller closes the lease. Migration probes and in-memory databases
 * have independent lifetimes. */
export function openAuthDatabase(path: string, changes?: readonly string[]) {
  const db =
    changes || path === ':memory:'
      ? migrateAuth(path, changes)
      : pool.take(path, migrateAuth)
  let closed = false
  const close = () => {
    if (closed) return
    closed = true
    pool.release(db)
  }
  return {
    prepare: db.prepare.bind(db),
    exec: db.exec.bind(db),
    get isTransaction() {
      return db.isTransaction
    },
    session: (hash: string, now: number) => session(db, hash, now),
    close,
    [Symbol.dispose]: close,
  }
}

export type AuthDatabase = ReturnType<typeof openAuthDatabase>
