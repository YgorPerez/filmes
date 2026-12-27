import { useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { withoutPlayNow } from './play-now'

/** Drops it from the address once the page `uses` it. The entry stays the same
 * one, with its state, so Back goes to the page before. The router is not
 * told: it would read the page again, and it knows the old address until she
 * leaves (`withoutPlayNow` in what is made of it). */
export function useDropPlayNow(uses: boolean) {
  const history = useRouter({ warn: false })?.history
  useEffect(() => {
    if (!uses) return
    // What the router still has to write, as `/perfis` opens, has it too.
    history?.flush()
    const { pathname, search, hash } = window.location
    History.prototype.replaceState.call(
      window.history,
      window.history.state,
      '',
      withoutPlayNow(pathname + search + hash),
    )
  }, [uses, history])
}

/** Whether the address `asks` to play as the page opens, which stays so while
 * the page does; the address drops it. */
export function usePlayNow(asks: boolean) {
  const [asked] = useState(asks)
  useDropPlayNow(asked)
  return asked
}
