// Who hears Back before the router (#3641): the popovers (`dismiss.ts`) and the levels of the phone's filters
// (`back-levels.ts`) take the `popstate` that leaves an entry of their own, or the router would read the same page
// again. Chrome calls the listeners of a `popstate` in the order they were added, the capture ones too, so this one is
// added as the module loads, and `router.tsx` loads it before it makes the router.

/** Whether the `popstate` was its own; then nobody else hears it. */
type Taker = () => boolean

const takers = new Set<Taker>()

if (typeof window !== 'undefined')
  window.addEventListener(
    'popstate',
    (event) => {
      for (const take of takers) {
        if (!take()) continue
        event.stopImmediatePropagation()
        return
      }
    },
    { capture: true },
  )

/** Asks `take` at each `popstate`, after those that came before; returns how
 * to stop. */
export function takeBack(take: Taker) {
  takers.add(take)
  return () => void takers.delete(take)
}
