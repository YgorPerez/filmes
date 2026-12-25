// What the server says of an engine that refused a read. Server only.

import type { ErrorOutput, Outcome } from '@filmes/engine'

/** Writes an engine error the Dono cannot fix from the page to the server
 * log (`docker logs`), so whoever runs the server sees why. */
export function logEngineError(outcome: { output: ErrorOutput }): void {
  const { code, message } = outcome.output.error
  console.error(`engine: ${code}: ${message}`)
}

/** The outcome's value, or null when the engine failed, with only the error's
 * code in the log: its message may name a Casa. `read` is a fixed word of the
 * code. */
export function valueOrCode<A>(read: string, outcome: Outcome<A>): A | null {
  if (outcome.exitCode === 0) return outcome.output
  console.error(`engine: ${read}: ${outcome.output.error.code}`)
  return null
}

/** The outcome's value, or null (logged) when the engine failed. */
export function valueOf<A>(outcome: Outcome<A>): A | null {
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}
