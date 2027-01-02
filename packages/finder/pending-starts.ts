// The playback starts that wait on this device for the server
// (`playback-start-outbox.ts`), as they leave it: with their seven days, or
// with the login they were played in. Apart from the outbox: every page of the
// site loads this, and only a player the rest.
import { measure, notMeasured } from './playback-start-guard.ts'
import { PAGE_PROFILE } from './web-profile.ts'

export type PendingStore = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem' | 'length' | 'key'
>
/** Whose login sends them. The receiver of a Cast has none. */
export type StartScope = 'site' | 'shared' | 'tv' | 'receiver'
type Waiting = { timeline?: { day?: string } }

// A tab from before `version` and `reopen` deletes what it does not know under
// its own prefix. What it left there is still sent.
export const PENDING = 'finder.pending-starts.'
export const PENDING_BEFORE = 'finder.pending-start.'
/** One for each login. It goes as she signs out, so what a tab left open still
 * says is neither kept nor sent by whoever signs in next. */
const LOGIN = 'finder.starts-login.'
/** The longest signing out waits for what was not sent. */
const FORGET_MS = 1000
/** Browsers share 64 KB among the requests that outlive a page. */
const KEEPALIVE_ROOM = 60000

/** For the login page, which runs no other script. */
export const FORGET_SITE_STARTS = `try {for (const k of Object.keys(localStorage)) if (/^finder\\.(pending-starts?|starts-login)\\.site(\\.|$)/.test(k)) localStorage.removeItem(k)} catch {}`

/** With no write to ask for it: the TV page keeps nothing until it plays. */
export const deviceStorage = () => measure(() => globalThis.localStorage)

export function pendingKeys(storage: PendingStore) {
  const keys: string[] = []
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i)
    if (key?.startsWith(PENDING) || key?.startsWith(PENDING_BEFORE))
      keys.push(key)
  }
  return keys
}

/** A value is when it was kept, then the report. The browser lists its keys in
 * no order of ours. What an older tab kept has no time, and counts as older. */
export const keptAt = (body: string | null) => Number.parseInt(body ?? '') || 0
export const reportIn = (body: string): unknown =>
  JSON.parse(body.slice(body.indexOf('{')))

export const utcDay = () => new Date().toISOString().slice(0, 10)
/** Seven days from the day it was played, however often it was tried. */
export function current(report: unknown, now: string) {
  const day = (report as Waiting | null)?.timeline?.day
  return !!day && day <= now && Date.parse(now) - Date.parse(day) < 7 * 86400000
}

/** Whether the login a player opened in is over. Nothing says so where the
 * browser refused the key: then nothing is kept either. */
export function startsLogin(
  scope: StartScope,
  storage: PendingStore | undefined,
) {
  const key = LOGIN + scope
  const mine = measure(() => {
    const open = storage?.getItem(key)
    if (open || !storage) return open
    const fresh = Array.from(crypto.getRandomValues(new Uint32Array(4))).join(
      '.',
    )
    storage.setItem(key, fresh)
    return fresh
  })
  return {
    kept: !!mine,
    over: () => !!mine && measure(() => storage?.getItem(key)) !== mine,
  }
}

/** As a page opens, with or without a play in it. */
export function expireStarts(storage: PendingStore | undefined, now = utcDay) {
  measure(() => {
    if (!storage) return
    for (const key of pendingKeys(storage)) {
      const report = measure(() => reportIn(storage.getItem(key) ?? ''))
      if (!current(report, now())) storage.removeItem(key)
    }
  })
}

/** Signing out, or a login that ended: nothing of it stays, whatever the
 * network says. `post` gets one try of each, all at once, and the page waits
 * for it a second at most. */
export async function forgetStarts(
  scopes: readonly StartScope[],
  storage: PendingStore | undefined,
  post?: (scope: StartScope, start: unknown) => Promise<unknown>,
) {
  const left: { scope: StartScope; body: string }[] = []
  measure(() => {
    if (!storage) return
    for (const scope of scopes) storage.removeItem(LOGIN + scope)
    for (const key of pendingKeys(storage)) {
      const scope = scopes.find((each) => key.split('.')[2] === each)
      if (!scope) continue
      const body = storage.getItem(key)
      storage.removeItem(key)
      if (body) left.push({ scope, body })
    }
  })
  if (!post || !left.length) return
  left.sort((a, b) => keptAt(b.body) - keptAt(a.body))
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    Promise.all(
      left.map(async ({ scope, body }) => {
        try {
          const report = reportIn(body)
          if (current(report, utcDay())) await post(scope, report)
        } catch (error) {
          notMeasured(error)
        }
      }),
    ),
    new Promise<void>((resolve) => {
      timer = setTimeout(() => {
        console.warn('playback start: timeout')
        resolve()
      }, FORGET_MS)
    }),
  ])
  clearTimeout(timer)
}

/** The same of a page of the site, whose browser has either login. `person`:
 * whose profile is open by now, when it is not the page's. */
export function forgetSiteStarts(
  storage: PendingStore | undefined,
  person = globalThis.document?.documentElement.dataset.profile,
) {
  let room = KEEPALIVE_ROOM
  return forgetStarts(['site', 'shared'], storage, async (scope, start) => {
    const body = JSON.stringify({ start })
    room -= body.length
    const { ok, status } = await fetch(
      `/api/${scope === 'shared' ? 'casa' : 'tv'}/desfecho`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(person && { [PAGE_PROFILE]: person }),
        },
        body,
        keepalive: room > 0,
        redirect: 'error',
      },
    )
    if (!ok) console.warn('playback start: not told:', status)
  })
}
