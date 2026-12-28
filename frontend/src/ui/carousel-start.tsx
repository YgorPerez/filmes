import { useEffect, useLayoutEffect, useRef, type ReactNode } from 'react'
import { useCarousel } from './shadcn/carousel'

// A row that opens at a card that is not its first (#4517): only a title's page has one, so what does it stays out of
// the carousel, which the Início loads. The `Carousel` around it does not take `deferDrag`: a row that took its place as
// the pointer came would move under it.

/** Scrolls the row to the card with the browser's own scroll, which is all
 * there is for a finger, and until Embla is there. */
function scrollToCard(viewport: Element, on: boolean, index: number) {
  const slot = viewport.querySelectorAll('[data-slot="carousel-item"]')[index]
  const list = viewport.firstElementChild
  if (!slot || !list) return
  const room = parseFloat(getComputedStyle(list).paddingLeft)
  // The list scrolls for a finger, and the viewport for a mouse.
  const scroller = on ? viewport : list
  scroller.scrollLeft +=
    slot.getBoundingClientRect().left -
    viewport.getBoundingClientRect().left -
    room
}

/** The `CarouselContent` in it opens at the card `start`. Another row in its
 * place, by its `key`, opens at its own. */
export function OpensAt({
  start,
  children,
}: {
  start: number
  children: ReactNode
}) {
  const { on, api, showCard } = useCarousel()
  const row = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const viewport = row.current?.firstElementChild
    if (viewport) scrollToCard(viewport, on, start)
  }, [on, start])
  useEffect(() => {
    // Right after another row took its place, Embla still has the old one.
    if (!api || !on || !row.current?.contains(api.rootNode())) return
    api.rootNode().scrollLeft = 0
    api.reInit()
    showCard(api, start)
  }, [api, on, showCard, start])
  return <div ref={row}>{children}</div>
}
