import useEmblaCarousel from 'embla-carousel-react'
import { useEffect, useRef, useImperativeHandle, type Ref } from 'react'
import { inSheet } from './utils'

export type Api = ReturnType<typeof useEmblaCarousel>[1] | null

/** A sideways wheel (a trackpad, Shift and the wheel) pages the row: the
 * viewport hides its overflow, so the browser would do nothing with it,
 * or go back a page. One page per gesture. */
function useWheel(api: Api) {
  useEffect(() => {
    if (!api) return
    const root = api.rootNode()
    let last = 0
    const wheel = (event: WheelEvent) => {
      if (
        inSheet(event.target) ||
        Math.abs(event.deltaX) <= Math.abs(event.deltaY)
      )
        return
      event.preventDefault()
      if (event.timeStamp - last < 600 || Math.abs(event.deltaX) < 4) return
      last = event.timeStamp
      if (event.deltaX > 0) api.scrollNext()
      else api.scrollPrev()
    }
    root.addEventListener('wheel', wheel, { passive: false })
    return () => root.removeEventListener('wheel', wheel)
  }, [api])
}

/** Turns the row to the page of `slot`, unless it is whole in view. */
export function showSlot(api: NonNullable<Api>, slot: Element) {
  const root = api.rootNode()
  root.scrollLeft = 0
  // The row's padding is the bleed past the column, which the page may clip.
  const bleed = parseFloat(getComputedStyle(api.containerNode()).paddingLeft)
  const view = root.getBoundingClientRect()
  const card = slot.getBoundingClientRect()
  const inView =
    card.left >= view.left + bleed - 1 && card.right <= view.right - bleed + 1
  if (inView) return
  showCard(api, api.slideNodes().indexOf(slot as HTMLElement))
}

/** Turns the row to the page that has the card. */
export function showCard(api: NonNullable<Api>, index: number) {
  const page = api
    .internalEngine()
    .slideRegistry.findIndex((group) => group.includes(index))
  if (page >= 0) api.scrollTo(page, true)
}

type EmblaProps = {
  viewport: HTMLElement | null
  /** The page it opens on. */
  start: number | undefined
  ref: Ref<Api>
}

/** Attach drag to the existing list without remounting its focused links. */
export default function Embla({ viewport, start, ref }: EmblaProps) {
  const root = useRef<HTMLElement | null>(null)
  const [attach, api] = useEmblaCarousel({
    align: () => {
      const list = root.current?.firstElementChild
      return list
        ? Number.parseFloat(getComputedStyle(list).paddingLeft) || 0
        : 0
    },
    containScroll: 'trimSnaps',
    slidesToScroll: 'auto',
    // An explicit undefined would take the place of Embla's own 0, and the row would not move.
    startIndex: start ?? 0,
    watchFocus: false,
    // A finger or a wheel in a card's sheet is not the row's.
    watchDrag: (_, event) => !inSheet(event.target),
  })
  useWheel(api)
  useEffect(() => {
    root.current = viewport
    attach(viewport)
  }, [attach, viewport])
  useImperativeHandle(ref, () => api, [api])
  return null
}
