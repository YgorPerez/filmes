import { Context, Effect, Schema } from 'effect'
import type { ServiceId } from './service-ids.ts'

// How a request to a source or to a connected service fails, and what the log may say of it.

/** The source did not answer as it should: the network, a refused key, a
 * usage limit. Only a transient one is tried again. */
export class SourceFailure extends Schema.TaggedError<
  SourceFailure,
  { readonly brand: unique symbol }
>()('SourceFailure', {
  /** Shown in the warning: "HTTP 503", "Request limit reached!". */
  reason: Schema.String,
  transient: Schema.Boolean,
  /** Seconds before the next request, when the server rate limits us. */
  retryAfter: Schema.optionalKey(Schema.Int),
}) {}

/** The `fetch` the sources call: the global one, unless an effect provides another (tests do, so no test reaches the
 * network). Plain `fetch`, not `effect/http`'s HttpClient: that module is flagged unstable, and the lint denies the warning. */
export const Fetch = Context.Reference<typeof globalThis.fetch>(
  '@filmes/engine/sources/Fetch',
  {
    defaultValue: () => globalThis.fetch,
  },
)

/** What failed on the way: the deepest cause's message ("connect
 * ECONNREFUSED ..."), as Python shows the `URLError`'s reason. */
export const networkReason = (error: unknown): string => {
  let message = String(error)
  let cause = error
  while (cause instanceof Error) {
    message = cause.message
    cause = cause.cause
  }
  return message
}

/** Why a POST did not reach the source; its cause may quote what it sent. */
export const NO_CONNECTION = 'erro de conexão'

// A rejected connection may include the grant or an address in its message.
// Keep only known network and store codes, including fetch's nested cause.
const connectionCodes = new Set([
  'ECONNRESET',
  'ECONNREFUSED',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'ETIMEDOUT',
  'EACCES',
  'ENOSPC',
  'ERR_SQLITE_ERROR',
])

export const connectionFailure = (error: unknown) => {
  if (error instanceof Error && error.name === 'TimeoutError')
    return 'timed out'
  for (const item of [error, error instanceof Error ? error.cause : null]) {
    if (
      item &&
      typeof item === 'object' &&
      'code' in item &&
      typeof item.code === 'string' &&
      connectionCodes.has(item.code)
    )
      return item.code
  }
  return NO_CONNECTION
}

/** What the log may say of a failure: its status, the network's code or that
 * the time ran out. The rest of a reason can quote an address. */
export const failureKind = ({ reason }: SourceFailure) =>
  /^(?:HTTP \d{3}(?:\/\d{3})?(?: [a-z_]{1,40})?|timed out|resposta não é JSON)$|\bE[A-Z_]{4,}\b/.exec(
    reason,
  )?.[0] ?? 'failed'

// The daily anime map needs no service-specific suffix after an HTTP
// status. Only known connection codes may come from a longer message.
export const mapDownloadFailure = (failure: SourceFailure) => {
  const status = /^HTTP [1-5]\d{2}\b/.exec(failure.reason)
  if (status) return status[0]
  const kind = failureKind(failure)
  return connectionCodes.has(kind) ||
    kind === 'timed out' ||
    kind === 'resposta não é JSON'
    ? kind
    : 'failed'
}

/** Logs why a request to a connected service failed: which one, at what, and
 * the kind of the failure, never a title nor a token. */
export const logServiceFailure = (
  service: ServiceId,
  doing: 'read' | 'send',
  failure: SourceFailure,
) =>
  Effect.logWarning(
    `connected service ${service}: ${doing} failed: ${failure.reason === NO_CONNECTION ? 'no connection' : failureKind(failure)}`,
  )
