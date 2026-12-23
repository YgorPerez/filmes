import { useEffect, useRef, useState } from 'react'

/** Whether a poster failed to load, so its cover says the title. One that
 * failed before hydration fired no `onError` React saw: it is looked at when
 * it mounts. */
export function useBrokenImage() {
  const [broken, setBroken] = useState(false)
  const image = useRef<HTMLImageElement>(null)
  useEffect(() => {
    const img = image.current
    if (img?.complete && img.naturalWidth === 0) setBroken(true)
  }, [])
  return { broken, image, onError: () => setBroken(true) }
}
