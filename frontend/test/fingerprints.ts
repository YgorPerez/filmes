// Synthetic Impressões do áudio (#1947): random points stand for sound
// nobody else has, and a stretch copied with a few bits flipped stands for
// the same sound heard again (another episode, another release).
import { POINTS_PER_SECOND } from '../server/audio-markers'

export function fingerprints(seed = 1947) {
  function random() {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    return seed
  }
  const at = (s: number) => Math.round(s * POINTS_PER_SECOND)
  const sound = (seconds: number) =>
    Uint32Array.from({ length: at(seconds) }, () => random() | 1)
  /** The same sound, as another decoder hears it: up to 2 bits differ. */
  const heard = (points: Uint32Array) =>
    points.map((p) => {
      const flips = random() % 3
      let q = p
      for (let i = 0; i < flips; i++) q ^= 1 << (random() % 32)
      return q || 1
    })
  const join = (...parts: Uint32Array[]) => {
    const out = new Uint32Array(parts.reduce((n, p) => n + p.length, 0))
    let i = 0
    for (const p of parts) {
      out.set(p, i)
      i += p.length
    }
    return out
  }
  const theme = sound(50)
  const endTheme = sound(70)
  /** An episode: a cold open of `open` s, the 50 s intro, the body (20 min)
   * and 70 s of credits. */
  const episode = (open: number, body = sound(20 * 60)) =>
    join(sound(open), heard(theme), body, heard(endTheme))
  return { at, sound, heard, join, theme, endTheme, episode }
}

/** The points as a device uploads them: base64 of little-endian 32 bits. */
export const uploaded = (points: Uint32Array) =>
  Buffer.from(points.buffer, points.byteOffset, points.byteLength).toString(
    'base64',
  )
