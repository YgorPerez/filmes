import { getRequest, setResponseHeader } from '@tanstack/react-start/server'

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
