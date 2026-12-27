// What the page of a TV's browser asks the site (#4024). Each request says it
// is the page's, which is what makes the TV's cookie count
// (`platform/web-tv.ts`). The cookie itself never shows up here.

/** Runs on Chromium 68, which has no `AbortSignal.timeout`. */
const ANSWER_MS = 15_000

export type Code = {
  code: string
  pollToken: string
  qrSvg: string
  /** Both in seconds. */
  expiresIn: number
  interval: number
}
export type Casa = { household: string; name: string }

export function tvSite(request: typeof fetch = (...asked) => fetch(...asked)) {
  /** The answer, or null when none came. */
  async function ask(action: string, bearer?: string) {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'x-finder-device': 'web-tv',
    }
    if (bearer) headers['authorization'] = `Bearer ${bearer}`
    const late = new AbortController()
    const timer = setTimeout(() => late.abort(), ANSWER_MS)
    try {
      const answer = await request('/api/tv/' + action, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: '{}',
        signal: late.signal,
      })
      return { status: answer.status, body: (await answer.json()) as unknown }
    } catch (error) {
      // The screen says there is no connection, and it is asked again.
      console.warn('TV page:', action, (error as Error).name)
      return null
    } finally {
      clearTimeout(timer)
    }
  }
  return {
    /** The Casa of this TV; `out` when it is in none, and null when the site
     * could not say. */
    async casa(): Promise<Casa | 'out' | null> {
      const answer = await ask('perfis')
      if (answer?.status === 200) return answer.body as Casa
      if (answer?.status === 401 || answer?.status === 410) return 'out'
      return null
    },
    /** A new code to show, or why there is none. */
    async code(): Promise<Code | 'busy' | 'offline'> {
      const answer = await ask('codigo')
      if (answer?.status === 200) return answer.body as Code
      return answer?.status === 429 ? 'busy' : 'offline'
    },
    /** What became of the code. Once `confirmed`, the browser has the TV's
     * cookie. */
    async confirmed({
      pollToken,
    }: Code): Promise<'confirmed' | 'waiting' | 'expired'> {
      const answer = await ask('token', pollToken)
      if (answer?.status === 200) return 'confirmed'
      return answer?.status === 410 ? 'expired' : 'waiting'
    },
  }
}
export type TvSite = ReturnType<typeof tvSite>
