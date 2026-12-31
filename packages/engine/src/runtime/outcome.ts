import type { ErrorCode, ErrorReason } from './EngineError.ts'

/** What a call to the engine gives: its result, or the error of the contract. */
export interface ErrorOutput {
  readonly error: {
    readonly code: ErrorCode
    readonly message: string
    /** Only on the errors that have one (`ERROR_REASONS`). */
    readonly reason?: ErrorReason
    /** The seconds until another try is taken: only on a PIN (#3675). */
    readonly retryAfter?: number
  }
}

export type Outcome<A> =
  | { readonly exitCode: 0; readonly output: A }
  | { readonly exitCode: 1 | 2; readonly output: ErrorOutput }
