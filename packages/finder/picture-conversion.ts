// How the page plays a picture this browser cannot decode: the one place that
// says it, for the resolver (`convertedPictures`) and for the player
// (`pictureWay`). HEVC in ordinary colours is converted to H.264 (#2878), and
// HDR is drawn straight on the player (#3159), both with a decoder in
// WebAssembly that wants several threads. A phone would spend its battery on
// it, and the app plays the file by itself. Dolby Vision plays from its base
// layer, as the HDR or the ordinary picture it is (#3160), and is drawn with the
// metadata of each frame when it has none (#3161).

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
  /** This browser decodes it as it is. */
  decoded: boolean
  /** The lines it is coded in. */
  height: number
  /** In degrees, as a phone films. */
  rotation: number
  /** Brighter or wider than an ordinary screen shows. */
  hdr: boolean
  /** How its signal becomes light, by the name browsers give it. */
  transfer?: string | null
  dolbyVision?: DolbyVision
}

/** What a picture in Dolby Vision is without its metadata: one of its own, the
 * `base` layer (profiles 7 and 8), or colours that only the `metadata` of each
 * frame makes right (profile 5), or `unreadable`, which nobody may show. */
export type DolbyVision = 'base' | 'metadata' | 'unreadable'

/** Profile 5 as a browser that decodes it by itself knows it. */
export const DOLBY_VISION = 'dvh1.05.06'

/** How a drawn picture's signal becomes light: by a curve of its own, or by the
 * metadata of each frame. */
export type Transfer = 'pq' | 'hlg' | 'dolby-vision'

/** Left to the browser, converted to H.264, or drawn by the page, with the
 * light it is in. */
export type PictureWay =
  | { way: 'copied' }
  | { way: 'converted' }
  | { way: 'drawn'; transfer: Transfer }

/** The most lines: 2160p is four times the work of 1080p. */
const MAX_HEIGHT = 1088

/** How the page plays a picture; undefined when it cannot. A browser that
 * decodes HEVC takes Dolby Vision without a base layer for it, and shows it in
 * green and purple. */
export function pictureWay(picture: Picture): PictureWay | undefined {
  const { codec, dolbyVision, height, hdr, rotation, transfer } = picture
  if (dolbyVision === 'unreadable') return undefined
  const metadata = dolbyVision === 'metadata'
  if (picture.decoded && !metadata) return { way: 'copied' }
  if (codec !== 'hevc' || height > MAX_HEIGHT || !able()) return undefined
  // A base layer that does not say what it is could be in HDR.
  if (!metadata && !hdr)
    return dolbyVision && !transfer ? undefined : { way: 'converted' }
  if (rotation || !drawsHdr()) return undefined
  if (metadata) return { way: 'drawn', transfer: 'dolby-vision' }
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

/** Whether this computer has what decoding a picture by itself takes. */
const able = () =>
  !slow &&
  typeof VideoEncoder !== 'undefined' &&
  typeof WebAssembly !== 'undefined' &&
  navigator.hardwareConcurrency >= THREADS &&
  !PHONE.test(navigator.userAgent)

/** The video codecs this browser converts, and `HDR` when it draws a picture
 * in HDR, with `DV` when a file may name only Dolby Vision. */
export function convertedPictures(): string[] {
  if (!able()) return []
  return drawsHdr() ? ['HEVC', 'HDR', 'DV'] : ['HEVC']
}
