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

/** The video codecs this browser converts. */
export function convertedPictures(): string[] {
  const able =
    !slow &&
    typeof VideoEncoder !== 'undefined' &&
    typeof WebAssembly !== 'undefined' &&
    navigator.hardwareConcurrency >= THREADS &&
    !PHONE.test(navigator.userAgent)
  return able ? ['HEVC'] : []
}
