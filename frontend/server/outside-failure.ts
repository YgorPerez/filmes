// What the server's log says of an outside service that failed (#3407): the
// service, what was asked of it and how it failed, and nothing else. An
// error's own text may carry a key, a link or a name, so it is never read.
import { DebridFailure } from './debrid-client'

/** A service answered with a status that is not a success, with a body
 * nothing can be read from, with nothing of what was asked, or refusing the
 * login. */
export class AnswerError extends Error {
  constructor(readonly said: number | 'malformed' | 'empty' | 'refused') {
    super(`answer ${said}`)
  }
}

/** `reply`, when it is a success; its status is thrown otherwise. */
export function successful(reply: Response) {
  if (!reply.ok) throw new AnswerError(reply.status)
  return reply
}

const status = (code: number) => `status ${code}`

/** The debrid service's own code says more than its status. */
function debridKind(error: DebridFailure) {
  const how = error.diagnostic?.split('/').at(-1)
  if (how === 'timeout' || how === 'malformed' || how === 'unsafe') return how
  if (how === 'transport') return 'unreachable'
  if (error.upstreamStatus === undefined) return 'failed'
  const code = error.upstreamCode
  return (
    status(error.upstreamStatus) + (code === undefined ? '' : ` code ${code}`)
  )
}

function kindOf(error: unknown) {
  if (error instanceof DebridFailure) return debridKind(error)
  if (error instanceof AnswerError)
    return typeof error.said === 'number' ? status(error.said) : error.said
  if (error instanceof SyntaxError) return 'malformed'
  if (error instanceof TypeError) return 'unreachable'
  const name = error instanceof Error ? error.name : ''
  return name === 'TimeoutError' || name === 'AbortError' ? 'timeout' : 'failed'
}

/** The code or else the name of an error, of its cause first; never its
 * text. */
export function errorCode(error: unknown) {
  if (!(error instanceof Error)) return 'unknown'
  const { cause } = error
  const said = [cause, error].flatMap((one) =>
    one instanceof Error ? [(one as { code?: unknown }).code, one.name] : [],
  )
  return (
    said.find(
      (word): word is string =>
        typeof word === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,49}$/.test(word),
    ) ?? 'unknown'
  )
}

const REPEAT_MS = 10 * 60_000
/** The lines written lately, and how many equal ones came since. */
const written = new Map<string, { until: number; more: number }>()

/** Writes one line for the failure, such as `outside: deepl translate: status
 * 503`. An equal one in the next ten minutes is only counted, and the count
 * goes on the next line written. `service` and `operation` are fixed words of
 * the code, never something read. */
export function outsideFailed(
  service: string,
  operation: string,
  error: unknown,
) {
  const line = `outside: ${service} ${operation}: ${kindOf(error)}`
  const now = Date.now()
  const last = written.get(line)
  if (last && last.until > now) {
    last.more++
    return
  }
  written.set(line, { until: now + REPEAT_MS, more: 0 })
  console.warn(last?.more ? `${line} (and ${last.more} more before)` : line)
}

/** Forgets the lines written: for tests. */
export const forgetOutsideFailures = () => written.clear()
