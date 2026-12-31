// Which containers this browser opens by itself from a link the page cannot
// read (#3315). For an MKV its word is worth nothing: Edge on Windows answers
// `maybe` to `canPlayType` and refuses the file, and a Chromium may answer
// nothing and play it. So a tiny one is opened, once a page, with the type a
// Real-Debrid link has.

import { extensionVersion } from './extension'

/** One black frame in H.264 and 0.2 s of silence in AAC, by ffmpeg:
 * `-f lavfi -i color=black:s=16x16:r=5:d=0.2 -f lavfi -i anullsrc=cl=mono
 * -frames:v 1 -shortest -c:v libx264 -profile:v baseline -c:a aac -b:a 8k`. The probe never seeks, so only the Info,
 * Tracks and Cluster are kept in the segment, without tags or indexes. */
export const MKV_PROBE =
  'GkXfo6NChoEBQveBAULygQRC84EIQoKIbWF0cm9za2FCh4EEQoWBAhhTgGcBAAAAAAABpBVJqWamv4RoGLhyKtexgw9CQE2AhExhdmZXQYRMYXZmRImIQGqgAAAAAAAWVK5rQOy/hLjt+nquAQAAAAAAAIHXgQFzxYgAAAAAAAAAAZyBACK1nIN1bmSIgQCGj1ZfTVBFRzQvSVNPL0FWQ4OBASPjg4QL68IA4JCwgRC6gRCagQJVsIRVuYEBVe6BAOwBAAAAAAAAAgAAY6KmAULACv/hABZnQsAK2R7ARAAAAwAEAAADACg8SJkgAQAFaMuDyyCuAQAAAAAAAFPXgQJzxYgAAAAAAAAAApyBACK1nIN1bmSIgQCGhUFfQUFDVqqEAUWFVYOBAiPjg4QBRYVV4ZGfgQG1iEDncAAAAAAAYmSBIFXugQBjooURiFblAB9DtnVAgb+EVnW74+eBAKOIggAAgAEYIAejkoEAAIAAAAAKZYiED/JigADD7qOIggAVgAEYIAejiIIAKoABGCAHo4iCAECAARggB6OIggBVgAEYIAejiIIAaoABGCAHo4iCAICAARggB6OIggCVgAEYIAejiIIAqoABGCAHo4iCAMCAARggBw=='

/** How long a play waits to know: the browser opens it in milliseconds. */
const PROBE_MS = 1000

/** Only Chromium's engine was seen to play an MKV this way. Safari and any
 * other browser are never asked. */
const isChromium = () =>
  (
    navigator as { userAgentData?: { brands?: { brand: string }[] } }
  ).userAgentData?.brands?.some(({ brand }) => brand === 'Chromium') === true

/** Whether the clip opens, by the browser that is asked. */
export function opensMkv(clip: string) {
  const bytes = Uint8Array.from(atob(clip), (c) => c.charCodeAt(0))
  const url = URL.createObjectURL(
    new Blob([bytes], { type: 'application/octet-stream' }),
  )
  const video = document.createElement('video')
  video.muted = true
  video.preload = 'auto'
  return new Promise<boolean>((resolve) => {
    const opened = (yes: boolean) => () => {
      URL.revokeObjectURL(url)
      resolve(yes)
    }
    video.addEventListener('loadeddata', opened(true), { once: true })
    video.addEventListener('error', opened(false), { once: true })
    video.src = url
  })
}

let mkv: Promise<boolean> | undefined

const late = () =>
  new Promise<boolean>((resolve) => {
    window.setTimeout(() => resolve(false), PROBE_MS)
  })

/** Whether the clip opens. One that says nothing in time holds back only the
 * first to ask, and its answer still counts once it comes. */
function probedMkv() {
  if (!mkv) {
    const opening = opensMkv(MKV_PROBE)
    mkv = Promise.race([opening, late()])
    void opening.then(() => (mkv = opening))
  }
  return mkv
}

/** What the page tells the resolver of the links it cannot read: the
 * containers the browser opens by itself, and whether the Extensão do Finder,
 * which reads a Real-Debrid link and no other (#3453), is here. The Extension
 * leaves its mark before any script of the page runs, and is looked for again
 * at each request. Beside the Motor (`motor`), which reads any track, the MKV is
 * told apart (`opensMkv`, #6014): it says how the file that was chosen plays,
 * and the order of the files, which goes by the containers, stays. */
export async function linkCapabilities(motor = false) {
  const extension = extensionVersion() !== undefined
  const probe = document.createElement('video')
  const nativeContainers = ['mp4', 'webm'].filter(
    (container) => probe.canPlayType(`video/${container}`) !== '',
  )
  const mkv = isChromium() && (await probedMkv())
  if (motor) return { nativeContainers, extension, opensMkv: mkv || undefined }
  if (mkv) nativeContainers.unshift('mkv')
  return { nativeContainers, extension }
}
