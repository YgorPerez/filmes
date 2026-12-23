import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'

// Back pops one level of the phone's filters (spec #2709 D7, #2717): each level open is a history entry of its own, on
// the address the page already has, so the phone's Back (the gesture, the button) goes from a facet to the facets and
// from the facets out, and never leaves Explorar while they are open. As the popovers' entry (`dismiss.ts`), the
// entries go in past the router's patched `pushState`, and a `popstate` that leaves one is taken in the capture, before
// the router's listener hears it. A level closed another way (Voltar, Esc, Fechar) takes its entry out again; applying
// waits for that (`leave`), so the router's new address comes after them and one Back from it returns here.

/** The mark of the levels' entries. */
const MARK = 'filmesFilterLevel'

/** The level of the current entry: 0 on the page's own. */
function levelNow() {
  const state: unknown = window.history.state
  return state && typeof state === 'object' && MARK in state
    ? Number(state[MARK])
    : 0
}

/** The entry of `level`, on the address the page has, past the router. */
function pushLevel(level: number) {
  const state: unknown = window.history.state
  History.prototype.pushState.call(
    window.history,
    { ...(state && typeof state === 'object' ? state : {}), [MARK]: level },
    '',
    window.location.href,
  )
}

/** `depth` levels open, each an entry; Back calls `onBack`. `leave(then)`
 * takes every entry out and runs `then` once they are gone. */
export function useBackLevels(depth: number, onBack: () => void) {
  /** Entries of ours in the history now. */
  const pushed = useRef(0)
  /** `popstate`s of our own `history.go` still to come. */
  const ours = useRef(0)
  const afterOurs = useRef<(() => void) | undefined>(undefined)
  const back = useRef(onBack)
  useLayoutEffect(() => {
    back.current = onBack
  })

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      if (ours.current > 0) {
        event.stopImmediatePropagation()
        ours.current--
        if (ours.current > 0) return
        const next = afterOurs.current
        afterOurs.current = undefined
        next?.()
        return
      }
      // Still on the last level: it was a popover's entry over it that
      // went (`dismiss.ts`), a menu of Rápidos (#2969).
      if (pushed.current === 0 || levelNow() === pushed.current) return
      event.stopImmediatePropagation()
      pushed.current--
      back.current()
    }
    window.addEventListener('popstate', onPop, { capture: true })
    return () =>
      window.removeEventListener('popstate', onPop, { capture: true })
  }, [])

  const pop = useCallback((n: number, then?: () => void) => {
    pushed.current -= n
    ours.current += 1
    afterOurs.current = then
    window.history.go(-n)
  }, [])

  // In the commit, so the entry is there before the next event.
  useLayoutEffect(() => {
    while (pushed.current < depth) {
      pushed.current++
      pushLevel(pushed.current)
    }
    if (pushed.current > depth && ours.current === 0)
      pop(pushed.current - depth)
  }, [depth, pop])

  return useCallback(
    (then: () => void) => {
      if (pushed.current === 0 || ours.current > 0) then()
      else pop(pushed.current, then)
    },
    [pop],
  )
}
