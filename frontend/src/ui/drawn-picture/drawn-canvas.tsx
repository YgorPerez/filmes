import { useEffect, useRef } from 'react'
import type { Drawing } from './drawing'

/** The drawn picture's place, over the element and under the subtitles. */
export function DrawnCanvas({
  drawing: { canvas, fit },
  picture,
}: {
  drawing: Drawing
  /** How the picture fills the player (`object-*`). */
  picture: string
}) {
  const place = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const box = place.current
    box?.replaceChildren(canvas)
    const drawn = box?.querySelector('canvas')
    if (drawn) drawn.className = 'size-full ' + picture
    fit()
  }, [canvas, picture, fit])
  return (
    <div
      ref={place}
      data-drawn
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 bg-subtitle-edge"
    />
  )
}
