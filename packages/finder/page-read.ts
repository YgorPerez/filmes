// How long a page may take to open (#3169, #3170, spec #3166 D16 and D17), the same on the site, the phone and the TV.
// While it opens there is only its skeleton. A read that fails is asked once more by itself; one that is only slow
// never is, since that slows the server further. At the limit, or at the second failure, NOT_OPENED says so.

/** From the start of the read, its repeat included. */
export const PAGE_LIMIT_MS = 10_000

export const NOT_OPENED = {
  title: 'Esta página não abriu',
  home: 'Ir para o início',
}

/** A read that fails as a timeout when it says nothing for `ms`. */
export function deadline<T>(read: Promise<T>, ms: number) {
  let timer: ReturnType<typeof setTimeout>
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(Object.assign(new Error('Page timed out'), { code: 'timeout' })),
      ms,
    )
  })
  return Promise.race([read, timeout]).finally(() => clearTimeout(timer))
}

/** Reads a page inside the limit. `again`: whether this failure is worth
 * asking again, and not an answer such as a refusal. */
export function readPage<T>(
  read: () => Promise<T>,
  again: (error: unknown) => boolean,
): Promise<T> {
  let over = false
  const answer = read().catch((error: unknown) => {
    if (over || !again(error)) throw error
    return read()
  })
  return deadline(answer, PAGE_LIMIT_MS).finally(() => {
    over = true
  })
}
