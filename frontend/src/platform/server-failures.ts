import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { failedRequest, isCancelled } from '@filmes/finder/error-facts'
import { isNotFound, isRedirect } from '@tanstack/react-router'
import {
  ADMIN_REQUIRED,
  BORROWED_PROFILE,
  CHOOSE_PROFILE,
  OWNER_REQUIRED,
} from '#/content/required'

// A failure of the server (#2929): an error nobody expected, once for each request, on its way to the Relatórios de
// falha. `operations.ts` keeps it; before that names itself, and in a test, it goes nowhere. Server only.

type FailureScope = {
  /** Aborted once nobody waits for the answer. */
  readonly signal?: AbortSignal | undefined
  /** The request brings a page's report: failing at it is not a failure to
   * report. */
  readonly reports?: boolean
  /** The number of the request once it failed. */
  failed?: string
}

const scope = new AsyncLocalStorage<FailureScope>()

export const withFailureScope = <A>(run: () => A, request: FailureScope): A =>
  scope.run(request, run)

/** The request's number, if it failed. */
export const failedRequestId = () => scope.getStore()?.failed

type FailureKeeper = (
  error: unknown,
  request: string,
  /** An error made where the engine was called: its own stack ends inside
   * Effect. */
  caller?: Error,
) => Promise<unknown>
let keepFailure: FailureKeeper | undefined

export function receiveServerFailures(keeper: FailureKeeper | undefined) {
  keepFailure = keeper
}

/** Reports `error`, unless whoever asked gave up or the request already
 * reported one: what follows an error is the same failure. Never waits. */
export function serverFailed(error: unknown, caller?: Error): string {
  const current = scope.getStore()
  if (current?.failed) return current.failed
  const request = randomUUID()
  if (isCancelled(error) || current?.signal?.aborted) return request
  // Nor does its answer say so (`Server-Timing`): the page would report it, and that report fail the same way.
  if (current?.reports) return request
  if (current) current.failed = request
  // Keeping it runs as a request that already failed, or it could report
  // itself.
  void withFailureScope(async () => keepFailure?.(error, request, caller), {
    failed: request,
  }).catch(() => undefined)
  return request
}

/** Refusals the page expects: a login that ended, a page of admins, what the
 * profile in use does not open. */
const EXPECTED = new Set([
  OWNER_REQUIRED,
  ADMIN_REQUIRED,
  BORROWED_PROFILE,
  CHOOSE_PROFILE,
  'Forbidden',
])

const isExpected = (error: unknown) =>
  isRedirect(error) ||
  isNotFound(error) ||
  error instanceof Response ||
  (error instanceof Error && EXPECTED.has(error.message))

/** Reports what a server function throws and nobody expected. The page gets
 * the request's number in place of the error, so the two reports are one,
 * and nothing of the server's in its message. */
export async function reportThrown<A>(run: () => Promise<A>): Promise<A> {
  try {
    return await run()
  } catch (error) {
    if (isExpected(error)) throw error
    throw new Error(failedRequest(serverFailed(error)))
  }
}
