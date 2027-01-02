import type { StartReport } from './playback-start.ts'
import { measure, notMeasured } from './playback-start-guard.ts'
import {
  current,
  deviceStorage,
  isMark,
  isSite,
  keptAt,
  markOpen,
  PENDING,
  PENDING_BEFORE,
  pendingKeys,
  type PendingStore,
  playerHere,
  playerIn,
  replaced,
  reportIn,
  startsLogin,
  type StartScope,
  utcDay,
} from './pending-starts.ts'
import { isReport } from './playback-start-validation.ts'

type Post = (report: StartReport) => Promise<boolean>
const retry = new Map<string, ReturnType<typeof setTimeout>>()
const sending = new Map<string, string>()
type Pending = { report: StartReport; key: string; body: string }
const LONGEST = 65536

// One snapshot per play and Cast side. Never persist the transport or its
// credentials. Resume only through a fresh transport for the same surface, and
// on the site for the same profile in the same login.
export function startOutbox(
  scope: StartScope,
  post: Post,
  storage: PendingStore | undefined = deviceStorage(),
  today = utcDay,
) {
  const login = startsLogin(scope, storage)
  const player = isSite(scope) ? playerHere() : ''
  const over = () => login.over() || (!!player && replaced(player, storage))
  const keyOf = (report: StartReport, under = PENDING) =>
    under +
    scope +
    '.' +
    report.id +
    '.' +
    (report.mode === 'cast' ? report.from : 'whole')
  function waiting(store: PendingStore) {
    const reports: Pending[] = []
    for (const key of pendingKeys(store)) {
      if (isMark(key)) continue
      const body = store.getItem(key)
      const report: unknown =
        body && body.length <= LONGEST && measure(() => reportIn(body))
      if (!body || !isReport(report) || !current(report, today())) {
        store.removeItem(key)
        continue
      }
      if (key.split('.')[2] !== scope) continue
      if (playerIn(body) === player) reports.push({ key, body, report })
      else store.removeItem(key)
    }
    return reports
  }
  const signed = (kept: object) =>
    `${Date.now()}${player ? '|' + player : ''}${JSON.stringify(kept)}`
  /** The play `id` began here; gives how to say that it ended. */
  function open(id: string) {
    if (!storage || player === undefined || !login.kept) return () => {}
    return markOpen(scope, id, storage, () =>
      over() ? undefined : signed({ timeline: { day: today() } }),
    )
  }
  function keep(report: StartReport) {
    if (!storage || player === undefined || !login.kept || over()) return
    if (!isReport(report) || !current(report, today())) return
    return measure(() => {
      const key = keyOf(report)
      const body = signed(report)
      if (body.length > LONGEST) return
      const pending = pendingKeys(storage).filter(
        (other) => other !== key && !isMark(other),
      )
      if (pending.length >= 16) {
        const age = new Map(
          pending.map((other) => [other, keptAt(storage.getItem(other))]),
        )
        pending.sort((a, b) => age.get(a)! - age.get(b)!)
        for (const old of pending.slice(0, -15)) storage.removeItem(old)
      }
      storage.setItem(key, body)
      return { key, body, report }
    })
  }
  function later() {
    if (retry.has(scope)) return
    retry.set(
      scope,
      setTimeout(() => {
        retry.delete(scope)
        void drain()
      }, 60000),
    )
  }
  async function deliver({ report, key, body }: Pending) {
    sending.set(key, body)
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
      const deadline = new Promise<boolean>((resolve) => {
        timeout = setTimeout(() => {
          console.warn('playback start: timeout')
          resolve(false)
        }, 15000)
      })
      if (await Promise.race([post(report), deadline])) {
        measure(() => {
          if (storage?.getItem(key) === body) storage.removeItem(key)
        })
        return true
      }
    } catch (error) {
      notMeasured(error)
    } finally {
      clearTimeout(timeout)
      if (sending.get(key) === body) sending.delete(key)
    }
    later()
    return false
  }
  async function drain() {
    // Whoever signed in since sends nothing of hers.
    if (!storage || player === undefined || over()) return
    const pending = measure(() => waiting(storage)) ?? []
    for (const entry of pending) {
      if (
        sending.get(entry.key) === entry.body ||
        (entry.key !== keyOf(entry.report) &&
          entry.key !== keyOf(entry.report, PENDING_BEFORE)) ||
        !current(entry.report, today())
      )
        continue
      if (measure(() => storage.getItem(entry.key)) === entry.body)
        await deliver(entry)
    }
  }
  const send = async (report: StartReport) => {
    if (!isReport(report) || (report.timeline && !current(report, today())))
      return false
    // Nobody to tell: no try of this page comes back for it.
    if (over()) return true
    const entry = keep(report)
    return entry ? deliver(entry) : post(report)
  }
  const resumed = storage ? drain() : Promise.resolve()
  return Object.assign(send, { keep, open, drain, resumed })
}
