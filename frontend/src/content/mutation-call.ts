type Options = { signal?: AbortSignal; fetch?: typeof fetch }
type Call<T, R> = (options: Options & { data: T }) => Promise<R>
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

/** Keep the route parameter separate from the submitted controls. */
export function routeInput<K extends string, T>(
  key: K,
  controls: { decode: (input: T) => T },
) {
  return (data: Record<K, string> & { input: T }) => ({
    id: data[key],
    input: controls.decode(data.input),
  })
}
