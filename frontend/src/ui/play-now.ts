// A tap on Continuar assistindo asks for the film in the address of the page it opens: `#continuar`, the episode of a
// Série de TV (`#tt…`), or `continuar=sim` in the Casa's pages. The page uses it once (#3912, spec #3911): the address
// drops it as the play starts, so Back and a reload find the player closed (`use-play-now.ts`). Every page loads this one.
import { forgetStart, noteStart } from '@filmes/finder/start-intent'

function sameTabLink({
  target,
  button,
  ctrlKey,
  metaKey,
  shiftKey,
}: MouseEvent) {
  if (button || ctrlKey || metaKey || shiftKey) return
  const link = target instanceof Element ? target.closest('a') : null
  if (link?.href && link.target !== '_blank') return link
}

/** Keeps when she tapped a link that plays, for the page it opens: its load is
 * part of her wait (#4326). One that opens another tab says nothing there. */
export function followPlayTaps() {
  const hear = (event: MouseEvent) => {
    const link = sameTabLink(event)
    if (!link) return
    const { origin, pathname, search, hash } = new URL(link.href)
    const address = pathname + search + hash
    if (origin !== location.origin || withoutPlayNow(address) === address)
      return forgetStart()
    const episode = /^#(tt\d+)$/.exec(hash)?.[1]
    noteStart({ page: pathname, episode })
  }
  document.addEventListener('click', hear, true)
  return () => document.removeEventListener('click', hear, true)
}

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
