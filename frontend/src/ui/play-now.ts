// A tap on Continuar assistindo asks for the film in the address of the page it opens: `#continuar`, the episode of a
// Série de TV (`#tt…`), or `continuar=sim` in the Casa's pages. The page uses it once (#3912, spec #3911): the address
// drops it as the play starts, so Back and a reload find the player closed (`use-play-now.ts`). Every page loads this one.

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
