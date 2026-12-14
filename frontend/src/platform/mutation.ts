import type { MutationFields } from '#/content/form-fields'
import type { ErrorOutput } from '@filmes/engine'
import { currentOwner } from './auth'
import { serverEnv } from './server-env'

export type Mutation = {
  http: Request
  headers: Headers
  fields: MutationFields
  search: URLSearchParams
}
export type Result =
  | { to: string; status?: never; message?: never; value?: never }
  | { status: number; message?: string; to?: never; value?: never }
export const destination = (to: string): Result => ({ to })
export const rejected = (message: string, status: number): Result => ({
  message,
  status,
})
export const isResult = (value: object | null): value is Result =>
  value !== null && ('to' in value || 'status' in value)

/** The page gate does not cover mutations. Never take identity or origin from the payload. */
export function authorize<Owner extends object>(
  request: Mutation,
  owner: Owner | null,
  origin: string | undefined,
): Owner | Result {
  if (!owner) return destination('/entrar')
  if (request.headers.get('origin') !== origin)
    return rejected('Origem recusada', 403)
  return owner
}
export const identity = async (request: Request) => ({
  owner: await currentOwner(request),
  origin: serverEnv().APP_ORIGIN,
})

const BROKEN = new Set(['outdated_database', 'missing_database', 'internal'])

/** SQLite's busy refusal, which comes out as `internal` and passes. */
const BUSY = /database is (locked|busy)/

/** `falha` or `indisponivel` for an engine error a form has no reason of
 * its own for. */
export function failureOf(outcome: {
  output: ErrorOutput
}): 'falha' | 'indisponivel' {
  const { code, message } = outcome.output.error
  return BROKEN.has(code) && !BUSY.test(message) ? 'falha' : 'indisponivel'
}
