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

/** Beside the reports, so that whatever ends them ends it: a play of `id` has
 * no end yet (#6328). */
const MARK = '.open'
export const isMark = (key: string) => key.endsWith(MARK)

/** A page cannot see whether another one is alive, but the browser takes a lock
 * from a page that dies, and only then. Old TVs have none: nothing is marked. */
const pageLocks = () =>
  measure(() => globalThis.navigator?.locks as LockManager | undefined)

/** Marks the play `id` for as long as it has no end, with what `body` says once
 * the browser gives the lock; the player waits for nothing. Gives how to say
 * that it ended. A mark is there only while its lock is held, unless the page
 * died. */
export function markOpen(
  scope: StartScope,
  id: string,
  storage: PendingStore,
  body: () => string | undefined,
) {
  const key = PENDING + scope + '.' + id + MARK
  let ended = false
  let release = () => {}
  measure(() => {
    pageLocks()
      ?.request(key, () => {
        const text = ended ? undefined : body()
        if (!text) return
        storage.setItem(key, text)
        return new Promise<void>((done) => (release = done))
      })
      .catch(notMeasured)
  })
  return () => {
    if (ended) return
    ended = true
    measure(() => storage.removeItem(key))
    release()
  }
}

/** `tell`, once no page has the play of the mark `key`. */
async function whenDead(key: string, tell: () => Promise<void>) {
  await pageLocks()?.request(key, { ifAvailable: true }, (lock) =>
    lock ? tell() : undefined,
  )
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
/** What the server takes: a report, or that a play was cut off. */
export type StartMessageBody = { start: unknown } | { cut: { id: string } }
type Post = (scope: StartScope, body: StartMessageBody) => Promise<boolean>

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

/** One try of each, all at once, for a second at most. That a play was cut off
 * goes after its report, and not without it. */
async function tryOnce(
  left: readonly Left[],
  post: Post,
  told?: (one: Left) => void,
) {
  if (!left.length) return
  let timer: ReturnType<typeof setTimeout> | undefined
  const unsent = new Set<string | undefined>()
  async function send(one: Left, message: StartMessageBody) {
    if (!current(reportIn(one.body), utcDay())) return
    if (!(await post(one.scope, message))) return
    unsent.delete(playOf(one.key))
    told?.(one)
  }
  const each = (kind: readonly Left[], tell: (one: Left) => Promise<void>) =>
    Promise.all(kind.map((one) => tell(one).catch(notMeasured)))
  const reports = left.filter(({ key }) => !isMark(key))
  for (const { key } of reports) unsent.add(playOf(key))
  const marks = left.filter(({ key }) => isMark(key))
  await Promise.race([
    each(reports, async (one) => send(one, { start: reportIn(one.body) })).then(
      () =>
        each(marks, async (one) => {
          const id = playOf(one.key)
          if (id && !unsent.has(id))
            await whenDead(one.key, () => send(one, { cut: { id } }))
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

const playOf = (key: string) => key.split('.')[3]
/** What was told leaves the device, unless a player still open said more. */
const dropFrom =
  (storage: PendingStore) =>
  ({ key, body }: Left) =>
    measure(() => {
      if (storage.getItem(key) === body) storage.removeItem(key)
    })

/** As a page opens: tells of the plays `player` left in pages that died. One
 * whose report still waits here is for the next time. */
export async function tellCuts(
  scopes: readonly StartScope[],
  post: Post,
  storage: PendingStore | undefined,
  player: Player = '',
) {
  if (!storage) return
  const cut = measure(() => {
    const waiting = new Set(
      pendingKeys(storage)
        .filter((key) => !isMark(key))
        .map(playOf),
    )
    return leftIn(scopes, storage).filter(
      ({ key, body }) =>
        isMark(key) && playerIn(body) === player && !waiting.has(playOf(key)),
    )
  })
  await tryOnce(cut ?? [], post, dropFrom(storage))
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
  return async (scope, message) => {
    const body = JSON.stringify(message)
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

/** The same of whoever this page opened, by her. */
export const tellSiteCuts = async (storage: PendingStore | undefined) =>
  here && tellCuts(SITE, sitePost(here), storage, here)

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
  await tryOnce(left, sitePost(player), dropFrom(storage))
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
    void tellSiteCuts(storage)
  })
}
