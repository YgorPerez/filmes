// The pieces of Real-Debrid's converted version of a file (#2879), as a buffer
// of Media Source Extensions takes them. The site and the page of a TV's
// browser (#4026) both cut them here, so it runs on Chromium 68.
import { EmbeddedSwitchError } from './embedded-file'

export const CONVERTED_TYPE = 'video/mp4; codecs="avc1.640028, mp4a.40.2"'

const NAME = new TextDecoder()
export const boxName = (bytes: Uint8Array, at: number) =>
  NAME.decode(bytes.subarray(at + 4, at + 8))

/** The MP4 cut in what the buffer takes whole: the header (`ftyp` and
 * `moov`), then each fragment (`moof` and `mdat`). What is left when the
 * answer ends is half a fragment. */
export class Fragments {
  private pending = new Uint8Array(0)

  add(bytes: Uint8Array) {
    const whole: Uint8Array<ArrayBuffer>[] = []
    const joined = new Uint8Array(this.pending.length + bytes.length)
    joined.set(this.pending)
    joined.set(bytes, this.pending.length)
    const view = new DataView(joined.buffer)
    let from = 0
    let at = 0
    while (at + 8 <= joined.length) {
      const size = view.getUint32(at)
      if (size < 8) throw new EmbeddedSwitchError('format')
      if (at + size > joined.length) break
      const name = boxName(joined, at)
      at += size
      if (name !== 'moov' && name !== 'mdat') continue
      whole.push(joined.slice(from, at))
      from = at
    }
    this.pending = joined.slice(from)
    return whole
  }
}
