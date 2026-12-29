import type { AnyRouter } from '@tanstack/react-router'
import type { PageSpeedReport, SpeedPage } from '@filmes/engine'
import { wasHidden } from './page-openings'

// How fast the page the browser loaded was, for real people (#3484, spec #3469 D20). Four facts leave, once, as she
// leaves it or puts it behind: its kind, how long its main content took, how long the first touches waited, and whether
// this is a phone or a computer. Never the address, the title, a cookie or an identifier. The privacy policy says it
// (`privacy-policy.tsx`): a change here is a change there first. In the file every page loads after it is done
// (`saved-pages.ts`), since the browser keeps what it saw until then; so the first load has none of this.

/** The kind of a page, by the first part of its address; any other is
 * `other`. */
const KINDS = new Map<string | undefined, SpeedPage>([
  ['', 'home'],
  ['explorar', 'explore'],
  ['filme', 'film'],
  ['serie', 'series'],
  ['nome', 'name'],
  ['u', 'profile'],
  ['sessoes', 'session'],
  ['participar', 'session'],
])

/** The first interactions: the ones this soon after the first of them. */
const FIRST_MS = 10_000

type Seen = (entry: PerformanceEntry) => void

/** Hears what the browser tells of each type in `see`, also what it already
 * saw; returns how to stop, once it has told the rest. */
function hear(see: Partial<Record<string, Seen>>) {
  const stops = PerformanceObserver.supportedEntryTypes.map((type) => {
    const saw = see[type]
    if (!saw) return undefined
    const observer = new PerformanceObserver((list) =>
      list.getEntries().forEach(saw),
    )
    // Below 104 ms the browser keeps only the first touch for later; from here
    // on, any over 40.
    observer.observe({
      type,
      buffered: true,
      durationThreshold: 40,
    } as PerformanceObserverInit)
    return () => {
      observer.takeRecords().forEach(saw)
      observer.disconnect()
    }
  })
  return () => stops.forEach((stop) => stop?.())
}

/** A refusal is in the server's log. */
const send = (report: PageSpeedReport) =>
  void fetch('/api/velocidade', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(report),
    // Neither the login's cookie nor the page's address goes along.
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    // She may be closing it.
    keepalive: true,
  }).catch(() => {
    // No answer is no failure: it always leaves from a page being hidden, when
    // the phone may drop the network, and nothing she sees depends on it.
  })

let watching = false

/** Watches the page the browser loaded, whatever `router` opens after it. One
 * opened behind another is left out: it would look slow. */
export function watchSpeed(router: AnyRouter) {
  if (watching || !('PerformanceObserver' in window) || wasHidden()) return
  watching = true
  const [load] = performance.getEntriesByType('navigation')
  const { pathname } = new URL(load?.name || location.href)
  let content: number | undefined
  let answer: number | undefined
  let first = Infinity
  /** When she went on to another page; from the start if she already had. */
  let left = router.latestLocation.pathname === pathname ? Infinity : 0
  const answered: Seen = ({ startTime, duration }) => {
    first = Math.min(first, startTime)
    if (startTime < first + FIRST_MS)
      answer = Math.max(answer ?? 0, Math.round(duration))
  }
  const stop = hear({
    // The last one is the largest.
    'largest-contentful-paint': ({ startTime }) => {
      content = Math.round(startTime)
    },
    // It may be the touch that opened the next page.
    'first-input': answered,
    event: (entry) => {
      const { interactionId } = entry as PerformanceEventTiming
      if (interactionId && entry.startTime < left) answered(entry)
    },
  })
  const moved = router.subscribe('onBeforeNavigate', ({ pathChanged }) => {
    if (pathChanged) left = Math.min(left, performance.now())
  })
  document.addEventListener('visibilitychange', function leave() {
    if (!document.hidden) return
    document.removeEventListener('visibilitychange', leave)
    moved()
    stop()
    // With no connection the page came from the device, and nothing can go.
    if (navigator.onLine && (content ?? answer) !== undefined)
      send({
        page: KINDS.get(pathname.split('/')[1]) ?? 'other',
        device: matchMedia('(pointer: coarse)').matches ? 'phone' : 'computer',
        content,
        answer,
      })
  })
}
