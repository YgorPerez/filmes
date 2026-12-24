// The styled subtitle over a drawn picture (#3159). JASSUB follows an element
// by its frames, and this one has none: each draw is asked for here.

import type JASSUB from 'jassub'
import { drawingOf } from './drawing'

/** The canvas of JASSUB shows a draw only once two or three more came, which a
 * film that stands never asks for: it draws the same cue this many times. */
const DRAWS = 6

/** Has `renderer` draw the cue of each moment of a film whose picture the page
 * draws, until `signal`. */
export function followDrawn(
  renderer: JASSUB,
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
) {
  let last = ''
  let draws = 0
  let busy = false
  const draw = async (again: boolean) => {
    const { width, height } = drawingOf(video)!
    const expectedDisplayTime = performance.now()
    const frame = { mediaTime: video.currentTime, expectedDisplayTime }
    await renderer.manualRender({ ...frame, width, height }, again)
  }
  const follow = () => {
    if (signal.aborted) return
    requestAnimationFrame(follow)
    // JASSUB forgets a second draw is one when the first is still under way.
    if (busy || !drawingOf(video)) return
    const time = video.currentTime + renderer.timeOffset
    const now = [time, canvas.clientWidth, canvas.clientHeight].join()
    draws = now === last ? draws + 1 : 1
    if (draws > DRAWS) return
    last = now
    // One that fails draws nothing: the film plays on.
    busy = true
    void draw(draws > 1)
      .catch(() => undefined)
      .finally(() => (busy = false))
  }
  void renderer.ready.then(follow, () => undefined)
}
