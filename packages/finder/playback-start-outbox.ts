import type { StartReport } from './playback-start.ts'
import { measure, notMeasured } from './playback-start-guard.ts'
import { isReport } from './playback-start-validation.ts'

type Store = Pick<
  Storage,
  'getItem' | 'setItem' | 'removeItem' | 'length' | 'key'
>
type Post = (report: StartReport) => Promise<boolean>
const retry = new Map<string, ReturnType<typeof setTimeout>>()
const sending = new Map<string, string>()
type Pending = { report: StartReport; key: string; body: string }
// A tab from before `version` and `reopen` deletes what it does not know under
// its own prefix. What it left there is still sent.
const prefix = 'finder.pending-starts.'
const before = 'finder.pending-start.'
// A value is when it was kept, then the report. The browser lists its keys in
// no order of ours. What an older tab kept has no time, and counts as older.
const keptAt = (body: string | null) => Number.parseInt(body ?? '') || 0

const LONGEST = 65536

// One snapshot per play and Cast side. Never persist the transport or its
// credentials. Resume only through a fresh transport for the same surface.
export function startOutbox(
  scope: 'site' | 'shared' | 'tv' | 'receiver',
  post: Post,
  storage: Store | undefined = measure(() => globalThis.localStorage),
  today = () => new Date().toISOString().slice(0, 10),
) {
  const keyOf = (report: StartReport, under = prefix) =>
    under +
    scope +
    '.' +
    report.id +
    '.' +
    (report.mode === 'cast' ? report.from : 'whole')
  function current(report: StartReport) {
    const day = report.timeline?.day
    const now = today()
    return day && day <= now && Date.parse(now) - Date.parse(day) < 7 * 86400000
  }
  function keysOf(store: Store) {
    const keys: string[] = []
    for (let i = 0; i < store.length; i++) {
      const key = store.key(i)
      if (key?.startsWith(prefix) || key?.startsWith(before)) keys.push(key)
    }
    return keys
  }
  function waiting(store: Store) {
    const reports: Pending[] = []
    for (const key of keysOf(store)) {
      const body = store.getItem(key)
      const report: unknown =
        body &&
        body.length <= LONGEST &&
        measure(() => JSON.parse(body.slice(body.indexOf('{'))))
      if (!body || !isReport(report) || !current(report)) {
        store.removeItem(key)
        continue
      }
      reports.push({ key, body, report })
    }
    return reports
  }
  function keep(report: StartReport) {
    if (!storage || !isReport(report) || !current(report)) return
    return measure(() => {
      const key = keyOf(report)
      const body = Date.now() + JSON.stringify(report)
      if (body.length > LONGEST) return
      const pending = keysOf(storage).filter((other) => other !== key)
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
    if (!storage) return
    const pending = measure(() => waiting(storage)) ?? []
    for (const entry of pending) {
      if (
        sending.get(entry.key) === entry.body ||
        (entry.key !== keyOf(entry.report) &&
          entry.key !== keyOf(entry.report, before)) ||
        !current(entry.report)
      )
        continue
      if (measure(() => storage.getItem(entry.key)) === entry.body)
        await deliver(entry)
    }
  }
  const send = async (report: StartReport) => {
    if (!isReport(report) || (report.timeline && !current(report))) return false
    const entry = keep(report)
    return entry ? deliver(entry) : post(report)
  }
  const resumed = storage ? drain() : Promise.resolve()
  return Object.assign(send, { keep, drain, resumed })
}
