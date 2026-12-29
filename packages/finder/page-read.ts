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

/** A read that goes on past the limit of a page, until the device gives it up:
 * `behind` what she sees, which no one waits for, or of someone `entering` her
 * profile, whose page keeps the limit itself and opens with the late answer. */
export type Wait = 'behind' | 'entering'

/** Reads a page inside the limit, or past it with `wait`. `again`: whether this failure is worth
 * asking again, and not an answer such as a refusal. */
export function readPage<T>(
  read: () => Promise<T>,
  again: (error: unknown) => boolean,
  wait?: Wait,
): Promise<T> {
  let over = false
  const answer = read().catch((error: unknown) => {
    if (over || !again(error)) throw error
    return read()
  })
  const page = deadline(answer, PAGE_LIMIT_MS).finally(() => {
    over = true
  })
  if (!wait) return page
  // Whoever waits hears it from `answer`; the limit only ends the repeat.
  page.catch(() => undefined)
  return answer
}
