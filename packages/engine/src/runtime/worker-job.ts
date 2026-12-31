import { Effect } from 'effect'
import { engineError } from './EngineError.ts'
import type { Outcome } from './outcome.ts'
import { Run } from './Run.ts'

/** What the app's worker thread makes of a request; `null` where there is no
 * such thread (a script, the tests, the worker itself), and the call makes it. */
export type WorkerJob<Request, Result> =
  | ((request: Request) => Promise<Outcome<Result>>)
  | null

/** Hands `request` to the worker. A source that did not answer there counts as
 * one missed by this call, under `name`. */
export const askWorker = Effect.fnUntraced(function* <
  Request,
  Result extends { readonly sourceFailed: boolean },
>(
  name: string,
  job: NonNullable<WorkerJob<Request, Result>>,
  request: Request,
) {
  const outcome = yield* Effect.promise(() => job(request))
  if (outcome.exitCode !== 0) {
    const { code, message, reason } = outcome.output.error
    return yield* engineError(code, message, reason)
  }
  if (outcome.output.sourceFailed)
    yield* (yield* Run).disableSource(name, 'failed')
  return outcome.output
})
