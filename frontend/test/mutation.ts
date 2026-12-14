import type { MutationFields } from '#/content/form-fields'
import type { Mutation } from '#/platform/form-post'

/** A server function sees the current request's headers separately from the
 * caller's fields. Only upload mutations carry files. */
export function mutation({
  fields,
  headers,
  search = new URLSearchParams(),
}: {
  fields: MutationFields | string
  headers: HeadersInit
  search?: URLSearchParams
}): Mutation {
  const http = new Request('https://cinema.example/_serverFn/test', {
    method: 'POST',
    headers,
  })
  return {
    http,
    headers: http.headers,
    search,
    fields: typeof fields === 'string' ? new URLSearchParams(fields) : fields,
  }
}
