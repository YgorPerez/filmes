import { totalmem } from 'node:os'
import { takeTurn } from './turn.ts'

/** The first port of each kind of heavy run. A kind has its own turns, so
 * a short type check does not wait for an e2e. */
const FIRST_PORT = { static: 47_613, types: 47_633, e2e: 47_653 }

/** How many runs that need `gigabytes` each the machine takes at once. */
export const turnsFor = (gigabytes: number, total = totalmem()) =>
  Math.max(1, Math.floor(total / 2 ** 30 / gigabytes))

/** Waits until this machine has room for one more `kind` of run, and gives
 * what releases it. On CI the runner is the run's alone: no wait. */
export async function machineTurn(
  kind: keyof typeof FIRST_PORT,
  gigabytes: number,
): Promise<() => void> {
  if (process.env['CI']) return () => {}
  return takeTurn(
    Array.from(
      { length: turnsFor(gigabytes) },
      (_, turn) => FIRST_PORT[kind] + turn,
    ),
    () =>
      console.log(
        `Waiting: this machine has its fill of ${kind} runs (#3688).`,
      ),
  )
}
