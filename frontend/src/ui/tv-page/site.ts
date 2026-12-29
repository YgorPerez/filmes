import { unnamedFailure } from '@filmes/finder/playback-recovery'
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
/** Too many asked from this network, no reply, none in time, or one that is a
 * failure of the service. */
export type NoCode = 'busy' | 'offline' | 'late' | 'service'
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
/** `body`: null when the reply had none, or one that is not of the site, as the
 * page a gateway puts in its place. `named`: the reason in its header, which a
 * gateway leaves. `status`: 0 when the time for it ran out.
 * Null when no reply came. */
export type Answer = {
  status: number
  body: unknown
  named?: string | null
} | null
/** Why there is no Casa to show, as the resolver's word for it. */
export type NoCasa = { error: string }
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
    // A gateway may refuse as well: only the site knows the PIN.
    case 403:
      return answer.body ? { code: 'pin' } : null
    case 429: {
      const { wait = 60 } = (answer.body ?? {}) as { wait?: number }
      return { code: 'wait', message: String(wait) }
    }
    default:
      return null
  }
}

/** What a reply says; null when it is not the site's. */
function read(said: string): unknown {
  try {
    const body: unknown = JSON.parse(said)
    return typeof body === 'object' ? body : null
  } catch {
    // `asker` logs the status of a reply with nothing in it to read.
    return null
  }
}
/** Whether it is what was asked for, with something in it to read. */
export const isRead = (
  answer: Answer,
): answer is { status: 200; body: object } =>
  answer?.status === 200 && Boolean(answer.body)
/** What there is to log of one that is not: its status, or that none came, or
 * none in time. */
export const answered = (answer: Answer) =>
  answer?.status || (answer ? 'late' : 'no answer')
/** Why a reply that is not of use is not. */
export function failureOf(answer: Answer) {
  if (!answer) return 'network_error'
  return answer.status === 0
    ? 'network_timeout'
    : unnamedFailure(answer.status, answer.named)
}
/** The same for the screens there are before a title. */
export function troubleOf(error: string): NoCode {
  if (error === 'network_error') return 'offline'
  if (error === 'network_timeout') return 'late'
  return 'service'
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
    const stop = new AbortController()
    let late = false
    const abort = () => stop.abort()
    cancel?.signal.addEventListener('abort', abort)
    const timer = setTimeout(() => {
      late = true
      abort()
    }, wait)
    try {
      const answer = await request('/api/tv/' + action, {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify(body),
        signal: stop.signal,
        // The last place is said as the TV goes off, and how the play went.
        keepalive: action === 'posicao' || action === 'desfecho',
      })
      const said = await answer.text().catch((error: unknown) => {
        if (answer.ok || cancel?.signal.aborted) throw error
        // A refusal that was cut short still has its status.
        return ''
      })
      const { status } = answer
      const readable = read(said)
      // Nobody else may tell of it: before a title there is no one to ask.
      if (status >= 500 || (!readable && status !== 204))
        console.warn('TV page:', action, status)
      return {
        status,
        body: readable,
        named: answer.headers.get('X-Finder-Error'),
      }
    } catch (error) {
      // The screen says that no reply came, or none in time.
      console.warn('TV page:', action, late ? 'late' : (error as Error).name)
      return late ? { status: 0, body: null } : null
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
    /** The Casa of this TV; `out` when it is in none, or why the site could
     * not say. */
    async casa(): Promise<Casa | 'out' | NoCasa> {
      const answer = await ask('perfis')
      if (isRead(answer)) return answer.body as Casa
      if (answer?.status === 401 || answer?.status === 410) return 'out'
      return { error: failureOf(answer) }
    },
    /** A new code to show, or why there is none. */
    async code(): Promise<Code | NoCode> {
      const answer = await ask('codigo')
      if (isRead(answer)) return answer.body as Code
      return answer?.status === 429 ? 'busy' : troubleOf(failureOf(answer))
    },
    /** What became of the code. Once `confirmed`, the browser has the TV's
     * cookie. */
    async confirmed({
      pollToken,
    }: Code): Promise<'confirmed' | 'waiting' | 'expired'> {
      const answer = await ask('token', { bearer: pollToken })
      if (isRead(answer)) return 'confirmed'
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
