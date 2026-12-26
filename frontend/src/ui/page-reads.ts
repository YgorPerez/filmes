import { readPage } from '@filmes/finder/page-read'
import { PROFILE_REFUSED, siteFetch } from '@filmes/finder/web-profile'

// How the site reads from the server (#3169, spec #3166 D17): every server function's read has a page's time and is
// asked once more when it fails. In the entry, as what each read goes through (`vite.config.ts` gives it to Start).

/** The server broke on the read; its answer says how. */
class Broken extends Error {
  readonly response: Response
  constructor(response: Response) {
    super('The server failed')
    this.response = response
  }
}

let drop: (() => Promise<void>) | undefined

/** While a page opens behind a video: a read that fails calls `give`, which
 * drops that page, and fails only once the router has left it: until then
 * its error would end the video. */
export const behindVideo = (give?: () => Promise<void>) => void (drop = give)

/** `fetch` for the server functions. A change she makes goes as it is. */
export async function readFetch(url: string, init: RequestInit) {
  if (init.method !== 'GET') return siteFetch(url, init)
  try {
    return await readPage(
      async () => {
        const response = await siteFetch(url, init)
        // Asked again, what the profile does not open stays closed.
        if (response.status >= 500 && !response.headers.has(PROFILE_REFUSED))
          throw new Broken(response)
        return response
      },
      // With no connection the page waits for it instead.
      () => navigator.onLine && !init.signal?.aborted,
    )
  } catch (error) {
    await drop?.()
    if (error instanceof Broken) return error.response
    throw error
  }
}
