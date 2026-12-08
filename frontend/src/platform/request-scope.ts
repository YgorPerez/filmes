// The Conta of the web request (#516, map #458): the login sets it as it
// finds the Dono (`auth.ts`), and the app's engine runs every operation of
// the request with it (`engine.ts`), so each Conta sees only its own Pessoas
// and Sessions. One scope per request, opened by the server (`server.ts`);
// outside one (a test, the start-up reload) there is no Conta. Server only.
//
// The scope also keeps how long each engine call of the request took
// (#888), which the server sends back as `Server-Timing`, and what the
// request worked out once for all its server functions (`requestMemo`, #995).

import { AsyncLocalStorage } from 'node:async_hooks'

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
export function recordEngineTiming(timing: EngineTiming): void {
  scope.getStore()?.timings.push(timing)
}

/** The engine calls of the request so far, in the order they ended. */
export const requestTimings = (): readonly EngineTiming[] =>
  scope.getStore()?.timings ?? []

/** The request's label (`GET /sessoes/nova`), empty outside a scope. */
export const requestLabel = (): string => scope.getStore()?.label ?? ''

/** `compute()` once per request under `key`: a page rendered on the server
 * calls a dozen server functions, and each would look the Dono up again
 * (#995). Outside a scope it computes every time. */
export function requestMemo<A>(key: string, compute: () => A): A {
  const memo = scope.getStore()?.memo
  if (!memo) return compute()
  if (!memo.has(key)) memo.set(key, compute())
  return memo.get(key) as A
}
