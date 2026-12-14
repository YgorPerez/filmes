type Options = { signal?: AbortSignal; fetch?: typeof fetch }
type Call<T, R> = (options: Options & { data: T }) => Promise<R>
export type Submit = (
  address: string,
  form: FormData,
  options?: Options,
) => Promise<object>

export function submit<T, R>(
  call: Call<T, R>,
  read: (form: FormData, url: URL) => T,
) {
  return async (address: string, form: FormData, options: Options = {}) =>
    call({
      ...options,
      data: read(form, new URL(address, 'https://app.invalid')),
    })
}

export function segment(url: URL, index = 2) {
  return decodeURIComponent(url.pathname.split('/')[index] ?? '')
}

export function upload(form: FormData, url: URL) {
  form.set('_search', url.search)
  return form
}
