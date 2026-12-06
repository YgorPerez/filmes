// The Conta of the web request (#516, map #458): the login sets it as it
// finds the Dono (`auth.ts`), and the app's engine runs every operation of
// the request with it (`engine.ts`), so each Conta sees only its own Pessoas
// and Sessions. One scope per request, opened by the server (`server.ts`);
// outside one (a test, the start-up reload) there is no Conta. Server only.

import { AsyncLocalStorage } from 'node:async_hooks'

const scope = new AsyncLocalStorage<{ account: string | null }>()

/** Runs one request in a scope of its own, with no Conta yet. */
export const withRequestScope = <A>(run: () => A): A =>
  scope.run({ account: null }, run)

/** The request's Conta, found by the login. */
export function setRequestAccount(account: string): void {
  const current = scope.getStore()
  if (current) current.account = account
}

/** The request's Conta, if the login found one. */
export const requestAccount = (): string | undefined =>
  scope.getStore()?.account ?? undefined
