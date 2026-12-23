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

export type EmblaProps = {
  viewport: HTMLElement | null
  ref: Ref<Api>
  /** Called by the stand-in when this module cannot load. */
  onUnavailable: (unavailable: boolean) => void
}

/** Attach drag to the existing list without remounting its focused links. */
export default function Embla({ viewport, ref }: EmblaProps) {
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
