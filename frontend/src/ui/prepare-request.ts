import { useEffect, useEffectEvent } from 'react'
import { sessionPrepareSubmit } from '#/content/session-mutations'

// O que assistir? sends its form ahead of Recomendar (#1583), so the server computes the Recomendação it would open
// and writes nothing: Recomendar then takes that list, or waits for the rest of it, instead of starting one.

/** Where the form goes ahead of Recomendar. */
const PREPARE_PATH = '/sessoes/nova/preparar'

/** How long the form she has not touched waits (#4542). She was seen to press
 * Recomendar 1.3 s after the page loaded, and each moment before that is one
 * less to wait; half a second lets the page make its first reads and costs
 * nothing to who only passes by. */
const UNTOUCHED_DELAY = 500

/** How long a request she changed rests: she may be choosing still. */
const CHANGED_DELAY = 2500

/** How many requests one visit prepares, the untouched one too: each is a
 * whole Recomendação on the server. */
const PREPARED_MAX = 3

/** What the preparations of one visit to the page share, over the form's
 * remounts (a Casa tapped, the draft put back). */
export function prepareVisit() {
  let left = PREPARED_MAX
  let touched = false
  return {
    /** She changed the form, or may have. */
    touch: () => {
      touched = true
    },
    /** Her Sessão opened: no more of them. */
    end: () => {
      left = 0
    },
    delay: () => (touched ? CHANGED_DELAY : UNTOUCHED_DELAY),
    /** Takes one of the visit's preparations, or false with none left. */
    take: () => left > 0 && left-- > 0,
  }
}

export type PrepareVisit = ReturnType<typeof prepareVisit>

/** Prepares the request `data` once it rests, while the page is visible.
 * Another request, a hidden page or leaving gives it up, unless Recomendar
 * is already `sending`: then it may be what she waits for. `read` gives the
 * form as it stands, as Recomendar will. Nothing waits on the answer. */
export function usePrepare({
  data,
  read,
  sending,
  visit,
}: {
  data: FormData | null
  read: () => FormData | null
  sending: boolean
  visit: PrepareVisit
}) {
  // The same request read again is no change.
  const asked = data && JSON.stringify([...data])
  const isSending = useEffectEvent(() => sending)
  const post = useEffectEvent(async (signal: AbortSignal) => {
    const form = read()
    if (form === null || !visit.take()) return
    try {
      await sessionPrepareSubmit(PREPARE_PATH, form, { signal })
    } catch {
      // The server logs why it did not prepare one. What is left is a page
      // that gave up or a request that never got there, and Recomendar, which
      // computes the list itself, says that when she presses it.
    }
  })
  useEffect(() => {
    if (asked === null) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let page: AbortController | undefined
    let answered = false
    const start = () => {
      if (page || document.visibilityState !== 'visible') return
      clearTimeout(timer)
      timer = setTimeout(() => {
        if (isSending()) return
        const { signal } = (page = new AbortController())
        void post(signal).then(() => {
          answered = !signal.aborted
        })
      }, visit.delay())
    }
    const giveUp = () => {
      clearTimeout(timer)
      if (answered || isSending()) return
      page?.abort()
      page = undefined
    }
    const onVisibility = () =>
      document.visibilityState === 'visible' ? start() : giveUp()
    start()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', giveUp)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', giveUp)
      giveUp()
    }
  }, [asked, visit])
}
