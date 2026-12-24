// The picture the page draws over an element that plays the sound alone
// (#3159), as the player sees it: apart from what draws it (page.ts), which
// comes with the page's own reader of a file (embedded-audio-stream.ts).

import { useCallback, useSyncExternalStore } from 'react'

export type Drawing = {
  readonly canvas: HTMLCanvasElement
  /** The picture's own proportions, which the element does not know. */
  readonly width: number
  readonly height: number
  /** `starting` until the film's first frame, `waiting` while the film stands
   * for its picture. */
  readonly state: 'starting' | 'waiting' | 'showing'
  /** Takes the canvas's place in the player again, after it changed. */
  readonly fit: () => void
}

/** The element says it when the picture over it changes. */
export const DRAWING_CHANGED = 'drawingchange'
const drawings = new WeakMap<HTMLVideoElement, Drawing>()
const begun = new WeakSet<HTMLVideoElement>()

export const drawingOf = (video: HTMLVideoElement) => drawings.get(video)

/** Whether `video` ever had a frame drawn over it: from there on, a switch of
 * audio is no start of a film. */
export const hasBegun = (video: HTMLVideoElement) => begun.has(video)

export function setDrawing(video: HTMLVideoElement, drawing?: Drawing) {
  if (drawing?.state === 'showing') begun.add(video)
  if (drawing) drawings.set(video, drawing)
  else drawings.delete(video)
  video.dispatchEvent(new Event(DRAWING_CHANGED))
}

/** The picture drawn over `video`; undefined while the browser shows it. */
export function useDrawing(video: HTMLVideoElement | null) {
  const subscribe = useCallback(
    (changed: () => void) => {
      video?.addEventListener(DRAWING_CHANGED, changed)
      return () => video?.removeEventListener(DRAWING_CHANGED, changed)
    },
    [video],
  )
  return useSyncExternalStore(
    subscribe,
    () => (video ? drawingOf(video) : undefined),
    () => undefined,
  )
}
