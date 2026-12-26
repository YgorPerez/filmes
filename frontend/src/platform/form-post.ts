import { getRequest, setResponseHeader } from '@tanstack/react-start/server'
import type { MutationFields } from '#/content/form-fields'
import type { ErrorOutput } from '@filmes/engine'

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

export function requestContext() {
  const http = getRequest()
  setResponseHeader('Cache-Control', 'private, no-store')
  return { http, headers: http.headers }
}
export function context(fields: URLSearchParams | FormData, search = '') {
  if (typeof search !== 'string') throw new Error('Invalid query')
  return {
    ...requestContext(),
    fields,
    search: new URLSearchParams(search),
  }
}

export function parameter(value: unknown) {
  if (typeof value !== 'string' || !value || /[/\\\0]/.test(value))
    throw new Error('Invalid parameter')
  return value
}

export function multipart(data: FormData) {
  if (!(data instanceof FormData)) throw new Error('Expected upload')
  const search = data.get('_search')
  if (typeof search !== 'string') throw new Error('Missing query')
  data.delete('_search')
  return { fields: data, search }
}

export type Mutation = {
  http: Request
  headers: Headers
  fields: MutationFields
  search: URLSearchParams
}
/** The page gate does not cover mutations. Never take identity or origin from the payload. */
export function authorize<Owner extends object>(
  request: Pick<Mutation, 'headers'>,
  owner: Owner | null,
  origin: string | undefined,
): Owner | Result {
  if (!owner) return destination('/entrar')
  if (request.headers.get('origin') !== origin)
    return rejected('Origem recusada', 403)
  return owner
}
// Storybook loads the form helpers without Start's server transform. Resolve
// the account and environment only when a server handler needs them.
/** The login and the site's origin, strict (#3676): it fails in a profile
 * someone else opened. An ordinary form asks `actingIdentity`. */
export async function identity(request: Request) {
  const [{ currentOwner }, { serverEnv }] = await Promise.all([
    import('./owners'),
    import('./server-env'),
  ])
  return { owner: await currentOwner(request), origin: serverEnv().APP_ORIGIN }
}

/** As `identity`, for a form of an ordinary page (#3676): the Pessoa whose
 * profile is in use, also when someone else opened it. */
export async function actingIdentity(request: Request) {
  const [{ currentActor }, { serverEnv }] = await Promise.all([
    import('./owners'),
    import('./server-env'),
  ])
  return { owner: await currentActor(request), origin: serverEnv().APP_ORIGIN }
}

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
