import { useRouter } from '@tanstack/react-router'
import { useEffect, useState } from 'react'

// A tap on Continuar assistindo asks for the film in the address of the page it opens: `#continuar`, the episode of a
// Série de TV (`#tt…`), or `continuar=sim` in the Casa's pages. The page uses it once (#3912, spec #3911): the address
// drops it as the play starts, so Back and a reload find the player closed.

/** The address without what asks to play, the rest as it was. */
export function withoutPlayNow(address: string) {
  const url = new URL(address, 'https://finder.invalid')
  if (
    url.hash === '#continuar' ||
    (url.pathname.startsWith('/serie/') && /^#tt\d+$/.test(url.hash))
  )
    url.hash = ''
  // Only when it is there: taking one out writes the others again.
  if (url.pathname === '/perfis' && url.searchParams.has('continuar'))
    url.searchParams.delete('continuar')
  return url.pathname + url.search + url.hash
}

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
