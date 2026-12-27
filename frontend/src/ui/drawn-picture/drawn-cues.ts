// Drive JASSUB from the player's clock. A drawn picture has no video frames
// (#3159), and a paused one has no new frame after a track change (#4204).

import type JASSUB from 'jassub'
import { drawingOf } from './drawing'

/** The canvas of JASSUB shows a draw only once two or three more came, which a
 * film that stands never asks for: it draws the same cue this many times. */
const DRAWS = 6

/** Has `renderer` draw the cue at each moment of a film until `signal`. */
export function followDrawn(
  renderer: JASSUB,
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  signal: AbortSignal,
  failed: () => void,
) {
  let last = ''
  let draws = 0
  let busy = false
  const draw = async (again: boolean) => {
    const { width, height } = drawingOf(video) ?? {
      width: video.videoWidth,
      height: video.videoHeight,
    }
    const expectedDisplayTime = performance.now()
    const frame = { mediaTime: video.currentTime, expectedDisplayTime }
    await renderer.manualRender({ ...frame, width, height }, again)
  }
  const follow = () => {
    if (signal.aborted) return
    requestAnimationFrame(follow)
    // JASSUB forgets a second draw is one when the first is still under way.
    if (busy || (!drawingOf(video) && !video.videoWidth)) return
    const time = video.currentTime + renderer.timeOffset
    const now = [time, canvas.clientWidth, canvas.clientHeight].join()
    draws = now === last ? draws + 1 : 1
    if (draws > DRAWS) return
    last = now
    busy = true
    void draw(draws > 1)
      .catch(failed)
      .finally(() => (busy = false))
  }
  void renderer.ready.then(follow, failed)
}
