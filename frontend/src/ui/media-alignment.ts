import { isMetered, onWifi } from '@filmes/finder/playback-outcome'
import type { ReadAlignment } from '@filmes/finder/slow-change'

export const readAlignment: ReadAlignment = async (video, at, signal) => {
  const device = navigator as Navigator & { deviceMemory?: number }
  if (
    signal.aborted ||
    !onWifi() ||
    isMetered() ||
    (device.deviceMemory ?? 0) < 4 ||
    !/^https?:/.test(video.currentSrc) ||
    typeof VideoDecoder === 'undefined' ||
    typeof AudioDecoder === 'undefined' ||
    typeof OffscreenCanvas === 'undefined'
  )
    return null
  const { decodeAlignment } = await import('./decode-alignment')
  return decodeAlignment(video, at, signal)
}
