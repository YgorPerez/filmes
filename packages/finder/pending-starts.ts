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
export const FORGET_SITE_STARTS = `try {for (const k of Object.keys(localStorage)) if (/^finder\\.((pending-starts?|starts-login)\\.site(\\.|$)|starts-of$)/.test(k)) localStorage.removeItem(k)} catch {}`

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

type Left = { key: string; scope: StartScope; body: string }
type Post = (scope: StartScope, start: unknown) => Promise<boolean>

/** What waits in `scopes`, the newest first. */
function leftIn(scopes: readonly StartScope[], storage: PendingStore) {
  const left: Left[] = []
  for (const key of pendingKeys(storage)) {
    const scope = scopes.find((each) => key.split('.')[2] === each)
    const body = scope && storage.getItem(key)
    if (body) left.push({ key, scope, body })
  }
  return left.sort((a, b) => keptAt(b.body) - keptAt(a.body))
}

/** One try of each, all at once, for a second at most. */
async function tryOnce(
  left: readonly Left[],
  post: Post,
  told?: (one: Left) => void,
) {
  if (!left.length) return
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    Promise.all(
      left.map(async (one) => {
        try {
          const report = reportIn(one.body)
          if (current(report, utcDay()) && (await post(one.scope, report)))
            told?.(one)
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

/** Signing out, or a login that ended: nothing of it stays, whatever the
 * network says. `post` gets one try of each, and the page waits for it a
 * second at most. */
export async function forgetStarts(
  scopes: readonly StartScope[],
  storage: PendingStore | undefined,
  post?: Post,
) {
  const left = measure(() => {
    if (!storage) return
    for (const scope of scopes) storage.removeItem(LOGIN + scope)
    const gone = leftIn(scopes, storage)
    // Also the ones with nothing in them.
    for (const key of pendingKeys(storage))
      if (scopes.some((each) => key.split('.')[2] === each))
        storage.removeItem(key)
    return gone
  })
  if (post && left) await tryOnce(left, post)
}

/** Whose starts wait in this browser, by slug. "Quem vai assistir?" opens
 * nobody, and leaves them to who picks: herself, or another. */
const PERSON = 'finder.starts-of'
const SITE: readonly StartScope[] = ['site', 'shared']

/** By what a start is sent from a page of the site: the profile it was played
 * in, which the site refuses while another is open, or the Casa this browser
 * entered, whose access is the same in every profile. */
function sitePost(by: { person: string | undefined } | 'casa'): Post {
  const person = by === 'casa' ? undefined : by.person
  let room = KEEPALIVE_ROOM
  return async (scope, start) => {
    const body = JSON.stringify({ start })
    room -= body.length
    const casa = by === 'casa' || scope === 'shared'
    const { ok, status } = await fetch(
      `/api/${casa ? 'casa' : 'tv'}/desfecho`,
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
    return ok
  }
}

/** Signing out of the site, whose browser has either login. */
export const forgetSiteStarts = (storage: PendingStore | undefined) =>
  forgetStarts(
    SITE,
    storage,
    sitePost({ person: globalThis.document?.documentElement.dataset.profile }),
  )

/** Before a change to `next`'s profile, while the one they were played in can
 * still send them. What is not told stays: the change may be refused. */
export async function tellStartsBefore(
  next: string | undefined,
  storage: PendingStore | undefined,
) {
  const person = measure(() => storage?.getItem(PERSON))
  if (!storage || !person || person === next) return
  const left = measure(() => leftIn(SITE, storage)) ?? []
  await tryOnce(left, sitePost({ person }), ({ key, body }) =>
    measure(() => {
      // A player still open may have said more since.
      if (storage.getItem(key) === body) storage.removeItem(key)
    }),
  )
}

/** `person`'s profile is open: nothing of another's stays. The Casa's own
 * browser opens a profile by its address alone, with nothing before it, and
 * may send them here. */
export function startsOf(
  person: string,
  storage: PendingStore | undefined,
  casa: boolean,
) {
  measure(() => {
    const before = storage?.getItem(PERSON)
    if (before === person) return
    if (before)
      void forgetStarts(SITE, storage, casa ? sitePost('casa') : undefined)
    storage?.setItem(PERSON, person)
  })
}
