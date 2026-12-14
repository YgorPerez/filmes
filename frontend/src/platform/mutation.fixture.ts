import type { Mutation } from './mutation'

export function mutation(
  url: string,
  { body, headers }: RequestInit,
): Mutation {
  const http = new Request(url, { headers, method: 'POST' })
  const fields = body instanceof FormData ? body : new FormData()
  if (typeof body === 'string' || body instanceof URLSearchParams)
    for (const [name, value] of new URLSearchParams(body))
      fields.append(name, value)
  return {
    http,
    headers: http.headers,
    fields,
    search: new URL(url).searchParams,
  }
}
