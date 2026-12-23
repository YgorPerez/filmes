// What the server says of an engine that refused a read. Server only.

import type { ErrorOutput, Outcome } from '@filmes/engine'

/** Writes an engine error the Dono cannot fix from the page to the server
 * log (`docker logs`), so whoever runs the server sees why. */
export function logEngineError(outcome: { output: ErrorOutput }): void {
  const { code, message } = outcome.output.error
  console.error(`engine: ${code}: ${message}`)
}

/** The outcome's value, or null (logged) when the engine failed. */
export function valueOf<A>(outcome: Outcome<A>): A | null {
  if (outcome.exitCode === 0) return outcome.output
  logEngineError(outcome)
  return null
}
