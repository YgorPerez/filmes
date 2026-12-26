// Who hears Back before the router (#3641): the popovers (`dismiss.ts`) take the `popstate` that leaves their own entry,
// or the router would read the same page again. Chrome calls the listeners of a `popstate` in the order they were
// added, the capture ones too, so this one is added as the module loads, and `router.tsx` loads it before it makes the
// router.

/** Whether the `popstate` was its own; then nobody else hears it. */
type Taker = () => boolean

let taker: Taker | undefined

if (typeof window !== 'undefined')
  window.addEventListener(
    'popstate',
    (event) => {
      if (taker?.()) event.stopImmediatePropagation()
    },
    { capture: true },
  )

/** Asks `take` first, at each `popstate`. */
export const takeBack = (take: Taker) => {
  taker = take
}
