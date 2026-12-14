type Controls<T> = { read(form: FormData): T; decode(value: T): T }

/** Submit the test's controls through the same mapping and validator as the page. */
export function submitted<T>(
  input: Controls<T>,
  fields: URLSearchParams | FormData | string,
) {
  const form = new FormData()
  for (const [name, value] of typeof fields === 'string'
    ? new URLSearchParams(fields)
    : fields)
    form.append(name, value)
  return input.decode(input.read(form))
}

export function command<T>(
  input: Controls<T>,
  {
    headers,
    fields,
    search = new URLSearchParams(),
  }: {
    headers: HeadersInit
    fields: URLSearchParams | FormData | string
    search?: URLSearchParams
  },
) {
  const http = new Request('https://cinema.example/_serverFn/test', {
    method: 'POST',
    headers,
  })
  return { http, headers: http.headers, search, data: submitted(input, fields) }
}
