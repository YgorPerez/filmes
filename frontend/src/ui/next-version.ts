import type { BlockerFn, useRouter } from '@tanstack/react-router'
import { syncingEdits, hasPendingEdits, subscribeEdits } from '#/content/edits'
import { ARRIVAL_KEY, follow, type Location } from './came-from'
import { holdsUnsaved, submitting } from './mutation-submit'

// The next version of the site (#3171): its worker waits in the browser, and
// a tab takes it by loading a page again, whatever worker is active. So each
// tab changes by itself, and none waits for another.

type Router = ReturnType<typeof useRouter>

/** The version `worker` belongs to; undefined when it does not say. */
function buildOf(worker: ServiceWorker) {
  return new Promise<unknown>((resolve) => {
    const { port1, port2 } = new MessageChannel()
    const done = (build?: unknown) => {
      window.clearTimeout(timeout)
      port1.close()
      resolve(build)
    }
    const timeout = window.setTimeout(done, 10000)
    port1.onmessage = ({ data }) => done(data)
    worker.postMessage('finder-build', [port2])
  })
}

/** Whether `worker` is of another version than this tab's page. */
export async function isNext(worker: ServiceWorker) {
  const build = await buildOf(worker)
  return build !== undefined && build !== document.documentElement.dataset.build
}

/** Calls `changed` now and as a worker of `reg` changes state. */
export function watchWorkers(
  reg: ServiceWorkerRegistration,
  changed: (worker: ServiceWorker | null) => void,
  signal: AbortSignal,
) {
  const observe = () => {
    const worker = reg.installing ?? reg.waiting
    const tell = () => changed(worker)
    tell()
    worker?.addEventListener('statechange', tell, { signal })
  }
  observe()
  reg.addEventListener('updatefound', observe, { signal })
  navigator.serviceWorker.addEventListener('controllerchange', observe, {
    signal,
  })
}

/** Something a new document would cut short: a save, a video, a cast. */
export const working = () =>
  !navigator.onLine ||
  syncingEdits() ||
  submitting() ||
  hasPendingEdits() ||
  holdsUnsaved() ||
  document.querySelector(
    'video, audio, [data-player], [data-playing], [data-casting], [aria-busy=true]',
  ) !== null

const TYPED =
  'textarea, [contenteditable=true], input:not([type=checkbox], [type=radio], [type=range], [type=submit], [type=button])'

/** What the page before may leave open: text being typed, or a toast that
 * still offers Desfazer. */
const unfinished = () =>
  document.activeElement?.matches(TYPED) === true ||
  document.querySelector('.ds-toast') !== null ||
  [...document.querySelectorAll('textarea')].some(({ value }) => value !== '')

/** Goes on to `to` in a new document, which keeps the history entry the
 * router made for it (`arrive`) and the way in. */
function openDocument(from: Location, to: Location) {
  follow(from, to)
  try {
    sessionStorage.setItem(
      ARRIVAL_KEY,
      JSON.stringify([window.location.origin + to.href, to.state]),
    )
  } catch {
    // No storage: the page opens as the first of the tab.
  }
  window.location.assign(to.href)
}

/** How often, at most, a change of page asks the site for a new version. */
const ASK_EVERY_MS = 10 * 60_000

/** Opens the next new page in a document of its own once a version waits.
 * Back and forward stay in this one, which has the pages as she left them. */
export function takeNextVersion(
  router: Router,
  reg: ServiceWorkerRegistration,
  signal: AbortSignal,
) {
  if (signal.aborted) return
  let waits = false
  async function look() {
    const worker = reg.waiting
    waits = worker !== null && (await isNext(worker))
    // This tab is on it already: the worker takes over if no other is open.
    if (worker && !waits && !working()) worker.postMessage('finder-update')
  }
  watchWorkers(reg, () => void look(), signal)
  // An edit that waits holds the version, and what waits is only known once
  // it is read (`hasPendingEdits`).
  signal.addEventListener(
    'abort',
    subscribeEdits(() => void look()),
  )
  // The browser only looks for a new worker as a document loads, and the
  // router's pages are none: a tab left open would keep the old version. A
  // worker that was too busy to say its build is asked again too.
  let asked = Date.now()
  const turned = router.subscribe('onResolved', ({ pathChanged }) => {
    if (!pathChanged) return
    if (reg.waiting) return void look()
    if (Date.now() - asked < ASK_EVERY_MS) return
    asked = Date.now()
    void reg.update().catch(() => {})
  })
  signal.addEventListener('abort', turned)
  const unblock = router.history.block({
    enableBeforeUnload: false,
    blockerFn({
      action,
      currentLocation,
      nextLocation,
    }: Parameters<BlockerFn>[0]) {
      if (
        !waits ||
        action !== 'PUSH' ||
        nextLocation.pathname === currentLocation.pathname ||
        working() ||
        unfinished()
      )
        return false
      openDocument(currentLocation, nextLocation)
      return true
    },
  })
  signal.addEventListener('abort', unblock)
}
