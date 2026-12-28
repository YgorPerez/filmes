import type { PlaybackPreferences } from '@filmes/finder/settings'

// What the page of a TV's browser asks the site (#4024). Each request says it
// is the page's, which is what makes the TV's cookie count
// (`platform/web-tv.ts`). The cookies themselves, the one of a PIN included,
// never show up here.

/** Runs on Chromium 68, which has no `AbortSignal.timeout`. */
const ANSWER_MS = 15_000
/** The search for a file asks other services first. */
const SOURCE_MS = 90_000

export type Code = {
  code: string
  pollToken: string
  qrSvg: string
  /** Both in seconds. */
  expiresIn: number
  interval: number
}
/** Whoever a title plays as. */
export type Profile = {
  person: string
  name: string
  locked?: boolean
  playbackProfile: PlaybackPreferences
}
export type Casa = {
  household: string
  name: string
  /** Whether the Casa may play at all, and who has terms to accept. */
  playback: boolean
  playbackTerms?: { pending: string[] }
  profiles: Profile[]
}
export type Answer = { status: number; body: unknown } | null
/** What the player asks, by the last segment of its address. */
export type Asking = (
  action:
    | 'transmitir'
    | 'resolver'
    | 'posicao'
    | 'assistida'
    | 'legendas'
    | 'conversao'
    | 'desfecho',
  body: object,
  cancel?: AbortController,
) => Promise<Answer>

type Options = {
  cancel?: AbortController
  body?: object
  bearer?: string
  wait?: number
}

/** `wait`: its message is the seconds until another PIN is taken. */
export type Unlocked =
  | 'opened'
  | { code: 'pin' }
  | { code: 'wait'; message: string }
  | null
function unlocked(answer: Answer): Unlocked {
  switch (answer?.status) {
    case 200:
      return 'opened'
    case 403:
      return { code: 'pin' }
    case 429: {
      const { wait = 60 } = answer.body as { wait?: number }
      return { code: 'wait', message: String(wait) }
    }
    default:
      return null
  }
}

type Request = typeof fetch
const pageFetch: Request = (...asked) => fetch(...asked)

/** Asks the site as `device`, whose cookie then counts: the page of a TV, or
 * the receiver of a Chromecast (#4029). */
export function asker(device: string, request: Request = pageFetch) {
  /** The answer, or null when none came. */
  return async function ask(
    action: string,
    { body = {}, cancel, bearer, wait = ANSWER_MS }: Options = {},
  ): Promise<Answer> {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'x-finder-device': device,
    }
    if (bearer) headers['authorization'] = `Bearer ${bearer}`
    const late = new AbortController()
    const abort = () => late.abort()
    cancel?.signal.addEventListener('abort', abort)
    const timer = setTimeout(abort, wait)
    try {
      const answer = await request('/api/tv/' + action, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify(body),
        signal: late.signal,
        // The last place is said as the TV goes off, and how the play went.
        keepalive: action === 'posicao' || action === 'desfecho',
      })
      const said = await answer.text()
      return {
        status: answer.status,
        body: said ? (JSON.parse(said) as unknown) : null,
      }
    } catch (error) {
      // The screen says there is no connection, and it is asked again.
      console.warn('TV page:', action, (error as Error).name)
      return null
    } finally {
      cancel?.signal.removeEventListener('abort', abort)
      clearTimeout(timer)
    }
  }
}
export const askingBy =
  (ask: ReturnType<typeof asker>): Asking =>
  (action, body, cancel) =>
    ask(action, {
      body,
      cancel,
      wait: action === 'resolver' ? SOURCE_MS : ANSWER_MS,
    })

export function tvSite(request?: Request) {
  const ask = asker('web-tv', request)
  return {
    asking: askingBy(ask),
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
      const answer = await ask('token', { bearer: pollToken })
      if (answer?.status === 200) return 'confirmed'
      return answer?.status === 410 ? 'expired' : 'waiting'
    },
    /** Whether the PIN opened the profile, or why not, as `pinRefusal` takes
     * it. */
    async unlock(person: string, pin: string) {
      const answer = await ask('desbloquear', { body: { person, pin } })
      return unlocked(answer)
    },
    /** What the PIN opened is closed with the player. */
    lock: () => ask('trancar'),
  }
}
export type TvSite = ReturnType<typeof tvSite>
