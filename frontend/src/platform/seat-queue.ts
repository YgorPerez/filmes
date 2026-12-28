import type { Deadline } from './seat-comparison'
import type { Observation } from './seat-cache'

type Job = {
  id: string
  run: () => Promise<Observation>
  controller: AbortController
  waiters: Map<Deadline, PromiseWithResolvers<Observation | null>>
}

const capacity = 64
const purchases: Job[] = []
const comparisons: Job[] = []
const latest = new Map<string, Job>()
let running = 0

function forget(job: Job) {
  if (latest.get(job.id) === job) latest.delete(job.id)
}

async function start(job: Job) {
  running++
  try {
    const result = await job.run()
    for (const waiter of job.waiters.values()) waiter.resolve(result)
  } catch (error) {
    // The batch logs timeouts. Other failures go to the listing reporter.
    for (const waiter of job.waiters.values()) waiter.reject(error)
  } finally {
    running--
    forget(job)
    dispatch()
  }
}

function dispatch() {
  if (running >= 2) return
  while (purchases.length || comparisons.length) {
    const next = purchases.shift() ?? comparisons.shift()!
    // Timers expiring in the same tick can run after a slot is released.
    for (const deadline of next.waiters.keys()) deadline.expired()
    if (next.waiters.size) {
      void start(next)
      return
    }
  }
}

function subscribe(job: Job, deadline: Deadline) {
  if (job.waiters.size >= capacity) {
    console.warn('Cinema reader waiter capacity exceeded')
    return null
  }
  const { signal } = deadline
  const waiter = Promise.withResolvers<Observation | null>()
  job.waiters.set(deadline, waiter)
  function leave() {
    waiter.resolve(null)
    job.waiters.delete(deadline)
    if (job.waiters.size) return
    forget(job)
    for (const queue of [purchases, comparisons]) {
      const index = queue.indexOf(job)
      if (index >= 0) queue.splice(index, 1)
    }
    job.controller.abort()
  }
  signal.addEventListener('abort', leave, { once: true })
  return waiter.promise.finally(() =>
    signal.removeEventListener('abort', leave),
  )
}

export function enqueue(
  id: string,
  purchase: boolean,
  deadline: Deadline,
  read: (signal: AbortSignal, isLatest: () => boolean) => Promise<Observation>,
) {
  const active = latest.get(id)
  if (!purchase && active) return subscribe(active, deadline)
  // Leave one place for checkout even when comparisons saturate the queue.
  const limit = purchase ? capacity : capacity - 1
  if (running + purchases.length + comparisons.length >= limit) {
    latest.delete(id)
    console.warn('Cinema reader capacity exceeded')
    return null
  }
  const controller = new AbortController()
  const job: Job = {
    id,
    controller,
    run: () => read(controller.signal, () => latest.get(id) === job),
    waiters: new Map(),
  }
  latest.set(id, job)
  const result = subscribe(job, deadline)
  const queue = purchase ? purchases : comparisons
  queue.push(job)
  dispatch()
  return result
}
