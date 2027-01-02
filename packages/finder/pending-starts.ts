// The playback starts that wait on this device for the server
// (`playback-start-outbox.ts`), as they leave it: with their seven days, or
// with the login they were played in. Apart from the outbox: every page of the
// site loads this, and only a player the rest.
import { measure, notMeasured } from './playback-start-guard.ts'
import { PAGE_ACCESS, PAGE_PROFILE } from './web-profile.ts'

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

/** A value is when it was kept, on the site whose it is (`Player`), then the
 * report. The browser lists its keys in no order of ours. What an older tab
 * kept has no time, and counts as older. */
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

/** A login that ended: nothing of it stays. */
export function forgetStarts(
  scopes: readonly StartScope[],
  storage: PendingStore | undefined,
) {
  measure(() => {
    if (!storage) return
    for (const scope of scopes) storage.removeItem(LOGIN + scope)
    for (const key of pendingKeys(storage))
      if (scopes.some((each) => key.split('.')[2] === each))
        storage.removeItem(key)
  })
}

/** On the site, who played and the login it was in: `<access>|<slug>`. The
 * access is the mark the server draws in each page (`startsAccess`), which
 * opens nothing. Each start has its own, so what waits is sent only by the
 * same two, whatever page came between. */
type Player = string
/** Whose the browser is now. */
const PLAYER = 'finder.starts-of'
const SITE: readonly StartScope[] = ['site', 'shared']
export const isSite = (scope: StartScope) => SITE.includes(scope)

/** Of the page's own login. Undefined where it has none, and on the server. */
export const pageAccess = () =>
  globalThis.document?.documentElement.dataset.access
const accessOf = (player: Player) => player.slice(0, player.indexOf('|'))
const personOf = (player: Player) => player.slice(player.indexOf('|') + 1)
/** '' for one kept before it said so. */
export const playerIn = (body: string): Player =>
  body.slice(0, body.indexOf('{')).replace(/^\d*\|?/, '')

/** Who this page opened, which another tab may have changed since. */
let here: Player | undefined
export const playerHere = () => here
/** Whose the browser is, when it is in this page's login. */
function playerNow(storage: PendingStore): Player | undefined {
  const player = storage.getItem(PLAYER)
  return player?.includes('|') && accessOf(player) === pageAccess()
    ? player
    : undefined
}
/** Whether another opened the site in this browser after `player`. */
export function replaced(player: Player, storage: PendingStore | undefined) {
  const now = measure(() => storage?.getItem(PLAYER))
  return !!now && now !== player
}

/** How a start of `player` is sent: by the profile it was played in, which the
 * site refuses while another is open, or by the Casa this browser entered
 * (`casa`), whose access is the same in every profile. */
function sitePost(player: Player, casa = false): Post {
  let room = KEEPALIVE_ROOM
  return async (scope, start) => {
    const body = JSON.stringify({ start })
    room -= body.length
    const { ok, status } = await fetch(
      `/api/${casa || scope === 'shared' ? 'casa' : 'tv'}/desfecho`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          [PAGE_ACCESS]: accessOf(player),
          ...(!casa && { [PAGE_PROFILE]: personOf(player) }),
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

/** What `player` left waiting. */
const leftBy = (player: Player | undefined, storage: PendingStore) =>
  player
    ? leftIn(SITE, storage).filter(({ body }) => playerIn(body) === player)
    : []

/** Signing out of the site, whose browser has either login: nothing stays,
 * whatever the network says. Who signs out gets one try of each, and the page
 * waits for it a second at most. */
export async function forgetSiteStarts(storage: PendingStore | undefined) {
  if (!storage) return
  const player = measure(() => playerNow(storage))
  const left = measure(() => leftBy(player, storage)) ?? []
  forgetStarts(SITE, storage)
  measure(() => storage.removeItem(PLAYER))
  if (player) await tryOnce(left, sitePost(player))
}

/** Before a change to `next`'s profile, while the one they were played in can
 * still send them. What is not told stays: the change may be refused. */
export async function tellStartsBefore(
  next: string | undefined,
  storage: PendingStore | undefined,
) {
  const player = storage && measure(() => playerNow(storage))
  if (!player || personOf(player) === next) return
  const left = measure(() => leftBy(player, storage)) ?? []
  await tryOnce(left, sitePost(player), ({ key, body }) =>
    measure(() => {
      // A player still open may have said more since.
      if (storage.getItem(key) === body) storage.removeItem(key)
    }),
  )
}

/** `person`'s profile is open: nothing stays but what she played in this
 * login. The Casa's own browser opens a profile by its address alone, with
 * nothing before it: what the last one played in this same stay is sent here. */
export function startsOf(
  person: string,
  storage: PendingStore | undefined,
  casa: boolean,
) {
  const access = pageAccess()
  const player = (here = access && `${access}|${person}`)
  measure(() => {
    if (!storage) return
    const before = playerNow(storage)
    const last =
      casa && before && before !== player ? leftBy(before, storage) : []
    for (const key of pendingKeys(storage))
      if (
        SITE.some((each) => key.split('.')[2] === each) &&
        (!player || playerIn(storage.getItem(key) ?? '') !== player)
      )
        storage.removeItem(key)
    if (before) void tryOnce(last, sitePost(before, true))
    if (player) storage.setItem(PLAYER, player)
    else storage.removeItem(PLAYER)
  })
}
