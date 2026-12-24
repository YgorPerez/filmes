// How the page plays a picture this browser cannot decode: the one place that
// says it, for the resolver (`convertedPictures`) and for the player
// (`pictureWay`). HEVC in ordinary colours is converted to H.264 (#2878), and
// HDR is drawn straight on the player (#3159), both with a decoder in
// WebAssembly that wants several threads. A phone would spend its battery on
// it, and the app plays the file by itself.

const PHONE = /Android|iPhone|iPad|iPod|Mobile/
const THREADS = 4

let slow = false

let hdr: boolean | undefined

/** Why the page gave up a picture. Until it is loaded again it asks for files
 * that need less: none it converts or draws once this computer fell behind the
 * film (`slow`), none in HDR once it lost the graphics card (`graphics`). */
export function pictureFailed(reason: string) {
  if (reason === 'slow') slow = true
  if (reason === 'graphics') hdr = false
}

/** Whether this browser draws an HDR picture for an ordinary screen: it has
 * WebGL for the colours, in a worker. */
function drawsHdr() {
  hdr ??= webgl()
  return hdr
}

/** What a file says of its picture. */
export type Picture = {
  codec: string | null
  /** The lines it is coded in. */
  height: number
  /** In degrees, as a phone films. */
  rotation: number
  /** Brighter or wider than an ordinary screen shows. */
  hdr: boolean
  /** How its signal becomes light, by the name browsers give it. */
  transfer?: string | null
}

/** Converted to H.264, or drawn by the page, with the light it is in. */
export type PictureWay =
  | { way: 'converted' }
  | { way: 'drawn'; transfer: 'pq' | 'hlg' }

/** The most lines: 2160p is four times the work of 1080p. */
const MAX_HEIGHT = 1088

/** How the page plays a picture the browser does not decode; undefined when it
 * cannot. A profile of Dolby Vision is one more way to draw. */
export function pictureWay(picture: Picture): PictureWay | undefined {
  const { codec, height, hdr, rotation, transfer } = picture
  if (codec !== 'hevc' || height > MAX_HEIGHT) return undefined
  if (!hdr) return { way: 'converted' }
  if (rotation || !drawsHdr()) return undefined
  return transfer === 'pq' || transfer === 'hlg'
    ? { way: 'drawn', transfer }
    : undefined
}

function webgl() {
  if (typeof OffscreenCanvas === 'undefined') return false
  const gl = new OffscreenCanvas(1, 1).getContext('webgl2')
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
  return Boolean(gl)
}

/** The video codecs this browser converts, and `HDR` when it draws a picture
 * in HDR. */
export function convertedPictures(): string[] {
  const able =
    !slow &&
    typeof VideoEncoder !== 'undefined' &&
    typeof WebAssembly !== 'undefined' &&
    navigator.hardwareConcurrency >= THREADS &&
    !PHONE.test(navigator.userAgent)
  if (!able) return []
  return drawsHdr() ? ['HEVC', 'HDR'] : ['HEVC']
}
