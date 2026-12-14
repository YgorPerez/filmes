import { AsyncLocalStorage } from 'node:async_hooks'
import type { Engine } from '@filmes/engine'

// The log of each request on the server, modeled on pesquisa-relacionamentos
// (`frontend/src/platform/request-log.ts`): one stdout line per request,
// `GET /sessoes 200 12ms`, which `docker logs` shows. The query and the
// fragment stay out (an OAuth `code`, a search), as does a Stremio add-on
// token (#698), and the body, the cookies,
// the e-mail and the IP never enter the line (map #72, "Observability").

type Fetch<Rest extends unknown[]> = (
  request: Request,
  ...rest: Rest
) => Response | Promise<Response>

type Options = {
  /** Where the line goes. On the server, the stdout `docker logs` reads. */
  write?: (line: string) => void
  /** Milliseconds from a clock that only moves forward. */
  now?: () => number
}

/** The path as the log writes it: a Stremio add-on path (#698) carries its
 * token in the second segment, which becomes `-`. */
export const loggedPath = (url: string) =>
  new URL(url).pathname.replace(/^\/stremio\/[^/]*/, '/stremio/-')

/** Wraps the server's `fetch`. `rest` are the options Start passes after the
 * request, which go on as they came. */
export function withRequestLog<Rest extends unknown[]>(
  fetch: Fetch<Rest>,
  { write = console.log, now = () => performance.now() }: Options = {},
): (request: Request, ...rest: Rest) => Promise<Response> {
  return async (request, ...rest) => {
    const start = now()
    const line = (status: number) =>
      `${request.method} ${loggedPath(request.url)} ${status} ${Math.round(now() - start)}ms`
    let response: Response
    try {
      response = await fetch(request, ...rest)
    } catch (error) {
      write(line(500))
      throw error
    }
    write(line(response.status))
    return response
  }
}

// The Conta of the web request (#516, map #458): the login sets it as it
// finds the Dono (`auth.ts`), and the app's engine runs every operation of
// the request with it (`engine.ts`), so each Conta sees only its own Pessoas
// and Sessions. One scope per request, opened by the server (`server.ts`);
// outside one (a test, the start-up reload) there is no Conta. Server only.
//
// The scope also keeps how long each engine call of the request took
// (#888), which the server sends back as `Server-Timing`, and what the
// request worked out once for all its server functions (`requestMemo`, #995).

/** One engine call of the request: who called it and how long it took. */
export type EngineTiming = {
  readonly name: string
  readonly ms: number
  /** A part of a call (`timedPart`, #1085), inside its call's time. */
  readonly part?: true
}

type Scope = {
  account: string | null
  readonly timings: EngineTiming[]
  /** `GET /sessoes/nova`: the method and the path, never the query. */
  readonly label: string
  /** What `requestMemo` worked out, by key. */
  readonly memo: Map<string, unknown>
}

const scope = new AsyncLocalStorage<Scope>()

/** Runs one request in a scope of its own, with no Conta yet. `label` names
 * the request in the slow-call log line. */
export const withRequestScope = <A>(run: () => A, label = ''): A =>
  scope.run({ account: null, timings: [], label, memo: new Map() }, run)

/** The request's Conta, found by the login. */
export function setRequestAccount(account: string): void {
  const current = scope.getStore()
  if (current) current.account = account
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

// The app server's environment variables, each one named here and nowhere
// else. Read on each call, so a variable set while the server runs counts.
// On the VPS they come from `/opt/filmes/app.env` (ADR 0006).

const optional = (value: string | undefined) => value?.trim() || undefined

export const serverEnv = (env: NodeJS.ProcessEnv = process.env) => ({
  /** The site's own address, e.g. `https://cinema.example`: the Google
   * redirect is `<APP_ORIGIN>/auth/callback`. Without it, login stays off. */
  APP_ORIGIN: optional(env.APP_ORIGIN),
  GOOGLE_CLIENT_ID: optional(env.GOOGLE_CLIENT_ID),
  GOOGLE_CLIENT_SECRET: optional(env.GOOGLE_CLIENT_SECRET),
  FILMES_TRAKT_CLIENT_ID: optional(env.FILMES_TRAKT_CLIENT_ID),
  /** A base64-encoded 32-byte AES key, kept in the VPS app environment. */
  FILMES_TRAKT_TOKEN_KEY: optional(env.FILMES_TRAKT_TOKEN_KEY),
  /** The VAPID private key for web push (ADR 0011): a base64 PKCS#8 P-256
   * key that `prepare-vps.sh` generates once. Without it, push stays off. */
  FILMES_VAPID_CHAVE: optional(env.FILMES_VAPID_CHAVE),
  /** Web sessions and the MCP connector's OAuth clients and tokens (ADR 0005, 0007). */
  AUTH_DATABASE_PATH: optional(env.AUTH_DATABASE_PATH) ?? '/data/auth.sqlite',
  /** The filmes-dados checkout, where the Pessoas (and their `email:`) are. */
  DATA_REPO_PATH: optional(env.DATA_REPO_PATH) ?? '/data/filmes-dados',
  /** The derived SQLite the engine reads, `/data/db/<version>.sqlite` on the
   * VPS (`db:publish`, ADR 0006). Unset before the first publish: the pages
   * that need it say the engine is not ready, and the rest still answer. */
  FILMES_DATABASE: optional(env.FILMES_DATABASE),
  /** The e2e's stand-in for Google; ignored unless APP_ORIGIN is local. */
  GOOGLE_STUB_ORIGIN: optional(env.GOOGLE_STUB_ORIGIN),
})

// How long each engine call of a request took (#888, map #887): the app's
// engine (`engine.ts`) times every `run`, keeps it in the request's scope
// (`server-env.ts`) and writes a log line for a call over
// `SLOW_ENGINE_MS`; the server (`server.ts`) sends the request's calls back
// as `Server-Timing`, which the browser's network panel shows, with the
// parts a call names (the Estatísticas' sections, #1085). A call is
// named by the function that called the engine (`options`, `seedTiles`),
// read from the stack: no Pessoa, no slug, no query ever enters the name.
// Server only.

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
    return clean === '' ? 'engine' : clean
  }
  return 'engine'
}

/** `base`, each call timed into the request's scope, and a log line for a
 * call over `SLOW_ENGINE_MS`. `now` and `write` are for the tests. */
export function timedEngine(
  base: Engine,
  {
    now = () => performance.now(),
    write = (line: string) => console.log(line),
  }: { now?: () => number; write?: (line: string) => void } = {},
): Engine {
  const run: Engine['run'] = async function timedEngineRun(effect, options) {
    const site = new Error('engine call')
    const name = callerOf(site.stack)
    // The parts the call names (`timedPart`, #1085), as `statsPage.crew`.
    const onTiming = (part: string, partMs: number) => {
      options?.onTiming?.(part, partMs)
      recordEngineTiming({ name: `${name}.${part}`, ms: partMs, part: true })
    }
    const start = now()
    try {
      return await base.run(effect, { ...options, onTiming })
    } finally {
      const ms = now() - start
      recordEngineTiming({ name, ms })
      if (ms > SLOW_ENGINE_MS) {
        const label = requestLabel()
        write(
          `engine: slow ${name} ${Math.round(ms)}ms${label ? ` (${label})` : ''}`,
        )
      }
    }
  }
  return { run, dispose: base.dispose }
}

/** `Server-Timing` for the request's engine calls: one entry per call and
 * per part a call named, in the order they ended
 * (`e1;desc="options";dur=12.3`), and the calls' sum as `engine`, without
 * the parts, which are inside their calls. Undefined when the request ran
 * none. */
export function serverTimingHeader(
  timings: readonly EngineTiming[],
): string | undefined {
  if (timings.length === 0) return undefined
  const dur = (ms: number) => Math.round(ms * 10) / 10
  const calls = timings.filter((t) => t.part !== true)
  const total = calls.reduce((sum, t) => sum + t.ms, 0)
  return [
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
): Response {
  const header = serverTimingHeader(timings)
  if (header === undefined) return response
  try {
    response.headers.append('Server-Timing', header)
    return response
  } catch {
    const copy = new Response(response.body, response)
    copy.headers.append('Server-Timing', header)
    return copy
  }
}
