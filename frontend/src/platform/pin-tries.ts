import type { Outcome } from '@filmes/engine'
import { attemptLimit } from './attempt-limit'

// The brake on wrong PINs of one network, in memory, for every place that takes one. The engine keeps the limit of the
// profile (#3675). Server only.

const attempts = attemptLimit({ max: 5, windowMs: 60_000, waitMs: 60_000 })

/** `wait`, in seconds, for the screen to say. */
const pinWait = (wait: number) =>
  Response.json(
    { error: 'busy', wait },
    {
      status: 429,
      headers: {
        'cache-control': 'private, no-store',
        'retry-after': String(wait),
      },
    },
  )

/** The refusal while `client` waits before another PIN. */
function networkWait(client: string) {
  const left = attempts.waitLeft(client, Date.now())
  return left > 0 ? pinWait(Math.ceil(left / 1000)) : null
}

/** What `check` says of a PIN typed from `client`, or the refusal that tells
 * how long to wait. */
export async function triedPin<A>(
  client: string,
  check: () => Promise<Outcome<A>>,
): Promise<Outcome<A> | Response> {
  const early = networkWait(client)
  if (early) return early
  const checked = await check()
  // Others of hers were answered while this one was checked. No await from
  // here until it is counted.
  const late = networkWait(client)
  if (late) return late
  if (checked.exitCode === 0) return checked
  const { code, retryAfter } = checked.output.error
  if (code === 'invalid_usage') attempts.wrong(client, Date.now())
  return retryAfter === undefined ? checked : pinWait(retryAfter)
}
