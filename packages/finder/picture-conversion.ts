// Whether this browser converts a picture it cannot decode (#2878): HEVC, as
// H.264, with a decoder in WebAssembly that wants several threads. A phone
// would spend its battery on it, and the app plays the file by itself.

const PHONE = /Android|iPhone|iPad|iPod|Mobile/
const THREADS = 4

let slow = false

/** The page converted a picture slower than it plays: until it is loaded
 * again it asks for files that need none. */
export function pictureTooSlow() {
  slow = true
}

let hdr: boolean | undefined

/** Whether this browser brings an HDR picture to an ordinary screen (#3138):
 * it takes 10-bit frames, and has WebGL for the colours. */
export function convertsHdr() {
  hdr ??= tenBitFrames() && webgl()
  return hdr
}

function tenBitFrames() {
  if (typeof VideoFrame === 'undefined') return false
  try {
    new VideoFrame(new Uint8Array(12), {
      // Newer than TypeScript's list of formats.
      format: 'I420P10' as VideoPixelFormat,
      codedWidth: 2,
      codedHeight: 2,
      timestamp: 0,
    }).close()
    return true
  } catch {
    return false
  }
}

function webgl() {
  if (typeof OffscreenCanvas === 'undefined') return false
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2')
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return Boolean(gl)
}

/** The video codecs this browser converts, and `HDR` when it does so with a
 * picture in HDR. */
export function convertedPictures(): string[] {
  const able =
    !slow &&
    typeof VideoEncoder !== 'undefined' &&
    typeof WebAssembly !== 'undefined' &&
    navigator.hardwareConcurrency >= THREADS &&
    !PHONE.test(navigator.userAgent)
  if (!able) return []
  return convertsHdr() ? ['HEVC', 'HDR'] : ['HEVC']
}
