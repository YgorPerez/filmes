import { isMetered, onWifi } from '@filmes/finder/playback-outcome'
import { heldTo } from '@filmes/finder/media-reading'
import { ENOUGH_MS } from '@filmes/finder/slow-file'
import type { ReadAlignment } from '@filmes/finder/slow-change'

function allowed(video: HTMLVideoElement, at: number) {
  const device = navigator as Navigator & { deviceMemory?: number }
  return (
    onWifi() &&
    !isMetered() &&
    (device.deviceMemory ?? 0) >= 4 &&
    /^https?:/.test(video.currentSrc) &&
    typeof VideoDecoder !== 'undefined' &&
    'AudioDecoder' in globalThis &&
    heldTo(video) - at >= ENOUGH_MS * video.playbackRate &&
    typeof OffscreenCanvas !== 'undefined'
  )
}

const read: ReadAlignment = async (video, at, signal) => {
  if (signal.aborted || !allowed(video, at)) return null
  const { decodeAlignment } = await import('./decode-alignment')
  return decodeAlignment(video, at, signal)
}

export const readAlignment = Object.assign(read, { allowed })
