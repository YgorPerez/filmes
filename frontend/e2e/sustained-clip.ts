// The marked clip of the sustained playback check (#2579, map #2567): an MKV
// with H.264 and two AAC tracks, English and German, cut in 5-second marks.
// Mark k (the 5-second slice of the timeline, counted modulo 8) paints the
// picture one of eight colors and plays one tone on each track, English at
// 400 + 100·k Hz and German at 1300 + 100·k Hz; a white box runs along the
// top so two frames always differ. The test reads the mark from the picture,
// the speaker and the subtitle and compares them with the clock.
//
//   node e2e/sustained-clip.ts <out.mkv> [seconds] [height] [video kbit/s]
//
// The committed e2e/sustained.mkv is `sustained.mkv 60 180 100`; a long run
// makes its own, e.g. `45min-1080.mkv 2700 1080 5000` (the bit rate is held
// constant with filler, so the transfer weighs what a real file would).
// Plain `node` with the ffmpeg on the PATH; the e2e only reads the result.

import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

export const MARK_SECONDS = 5
export const MARKS = 8
/** The tone of mark `k` on each track. */
export const toneOf = (k: number, track: 'eng' | 'ger') =>
  (track === 'eng' ? 400 : 1300) + 100 * k
/** The picture of mark `k`: each color channel low (40) or high (215) by
 * one bit of k. */
export const colorOf = (k: number) =>
  [k & 1, k & 2, k & 4].map((bit) => (bit ? 215 : 40))

const CYCLE = MARK_SECONDS * MARKS

function make(out: string, seconds: number, height: number, kbits: number) {
  const work = mkdtempSync(join(tmpdir(), 'sustained-'))
  try {
    encode(work, out, seconds, height, kbits)
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

function encode(
  work: string,
  out: string,
  seconds: number,
  height: number,
  kbits: number,
) {
  const width = Math.round((height * 16) / 9 / 2) * 2
  const cycle = join(work, 'cycle.mkv')
  const mark = `mod(floor(T/${MARK_SECONDS}),${MARKS})`
  const level = (bit: number) =>
    `if(lt(Y,4)*lt(mod(X-T*8,64),8),255,40+175*mod(floor(${mark}/${bit}),2))`
  const x264 = [
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-pix_fmt',
    'yuv420p',
    '-g',
    '48',
    '-keyint_min',
    '48',
    '-sc_threshold',
    '0',
    '-b:v',
    `${kbits}k`,
    '-minrate',
    `${kbits}k`,
    '-maxrate',
    `${kbits}k`,
    '-bufsize',
    `${kbits * 2}k`,
    '-x264-params',
    'nal-hrd=cbr:force-cfr=1',
  ]
  // One cycle of the eight marks, drawn small and scaled up, then copied in a
  // loop: the picture repeats every 40 s, the clock keeps counting.
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    `color=c=black:s=64x36:r=24:d=${CYCLE}`,
    '-vf',
    `geq=r='${level(1)}':g='${level(2)}':b='${level(4)}',scale=${width}:${height}:flags=neighbor`,
    ...x264,
    cycle,
  ])
  const tone = (base: number) =>
    `aevalsrc='sin(2*PI*(${base}+100*mod(floor(t/${MARK_SECONDS}),${MARKS}))*t)':s=48000:d=${seconds}`
  execFileSync('ffmpeg', [
    '-hide_banner',
    '-loglevel',
    'error',
    '-y',
    '-stream_loop',
    '-1',
    '-i',
    cycle,
    '-f',
    'lavfi',
    '-i',
    tone(400),
    '-f',
    'lavfi',
    '-i',
    tone(1300),
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-map',
    '2:a',
    '-t',
    String(seconds),
    '-c:v',
    'copy',
    '-c:a',
    'aac',
    '-b:a',
    '32k',
    '-ac',
    '1',
    '-metadata:s:a:0',
    'language=eng',
    '-metadata:s:a:1',
    'language=ger',
    // The index at the front: a seek reads it without the end of the file.
    '-cues_to_front',
    '1',
    out,
  ])
}

if (import.meta.main) {
  const [out, seconds = '60', height = '180', kbits = '100'] =
    process.argv.slice(2)
  if (!out)
    throw new Error('usage: sustained-clip.ts <out.mkv> [s] [h] [kbit/s]')
  make(out, Number(seconds), Number(height), Number(kbits))
}
