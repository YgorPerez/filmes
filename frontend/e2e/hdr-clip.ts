// The clips of the picture the page draws itself (spec #3157): HEVC in HDR10
// or in HLG, with the sounds `CLIPS` gives each, a tone of their own.
// The left half is #c85028 and the right half #808080, as an ordinary screen
// shows them with its white at 203 cd/m² (ITU-R BT.2408); along the top, on
// black, a white box says the time: its left edge is `BOX_PER_SECOND` of the
// width further each second, and it starts over every `BOX_SECONDS`.
//
//   node e2e/hdr-clip.ts <folder> <name>
//
// Plain `node` with the ffmpeg on the PATH; the e2e only reads the result.

import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'

export const LEFT = [0xc8, 0x50, 0x28] as const
export const RIGHT = [0x80, 0x80, 0x80] as const
export const BOX_SECONDS = 20
export const BOX_PER_SECOND = 1 / BOX_SECONDS

const WIDTH = 640
const HEIGHT = 360
const FPS = 24
const STRIP = 40
const BOX = 32

type Transfer = 'pq' | 'hlg'
type Sound = {
  language: string
  tone: number
  /** What FFmpeg encodes it with. */
  codec?: string[]
  /** As long as the picture, unless given. */
  seconds?: number
}
type Clip = {
  transfer: Transfer
  seconds: number
  /** Frames from a keyframe to the next. */
  keyframes?: number
  /** x265's, the lower the better. */
  quality?: number
  sounds: Sound[]
}

const GERMAN: Sound = { language: 'ger', tone: 880 }
const ENGLISH: Sound = { language: 'eng', tone: 440 }

/** The committed clips, by name. */
const CLIPS: Record<string, Clip> = {
  'hdr-tracks': { transfer: 'pq', seconds: 20, sounds: [GERMAN, ENGLISH] },
  'hlg-tracks': { transfer: 'hlg', seconds: 8, sounds: [GERMAN, ENGLISH] },
  // Every frame is a keyframe, for longer than the page reads ahead.
  'hdr-intra': {
    transfer: 'pq',
    seconds: 36,
    keyframes: 1,
    quality: 36,
    sounds: [GERMAN],
  },
  // Over a tenth of the fixture's episodes: the player refuses less (#5929).
  'hdr-episode': {
    transfer: 'pq',
    seconds: 190,
    quality: 28,
    sounds: [{ ...GERMAN, codec: ['aac', '-b:a', '16k'] }],
  },
  // The sounds of a disc.
  'hdr-disc': {
    transfer: 'pq',
    seconds: 8,
    sounds: [
      { ...GERMAN, codec: ['dca', '-strict', '-2', '-b:a', '256k'] },
      { ...ENGLISH, codec: ['truehd', '-strict', '-2'] },
      { language: 'ger', tone: 1320, codec: ['ac3', '-b:a', '64k'] },
    ],
  },
  // One sound longer than the picture, one shorter, both by more than the
  // page reads ahead; and 10 s from a keyframe to the next.
  'hdr-long': {
    transfer: 'pq',
    seconds: 80,
    keyframes: 240,
    sounds: [
      { ...GERMAN, seconds: 116, codec: ['aac', '-b:a', '24k'] },
      { ...ENGLISH, seconds: 40, codec: ['aac', '-b:a', '24k'] },
    ],
  },
}

/** Light, in cd/m², to an HDR10 signal (SMPTE ST 2084). */
function pq(light: number) {
  const p = (light / 10_000) ** 0.1593017578125
  return ((0.8359375 + 18.8515625 * p) / (1 + 18.6875 * p)) ** 78.84375
}

/** The light of a scene, from 0 to 1, to an HLG signal (ARIB STD-B67). */
const hlg = (scene: number) =>
  scene <= 1 / 12
    ? Math.sqrt(3 * scene)
    : 0.17883277 * Math.log(12 * scene - 0.28466892) + 0.55991073

/** The luma and chroma, in 10 bits, of a color of an ordinary screen. */
function code(color: readonly number[], transfer: Transfer) {
  const [r, g, b] = color.map((level) => 203 * (level / 255) ** 2.4)
  const wide = [
    0.6274 * r! + 0.3293 * g! + 0.0433 * b!,
    0.0691 * r! + 0.9195 * g! + 0.0114 * b!,
    0.0164 * r! + 0.088 * g! + 0.8956 * b!,
  ]
  // What a screen of 1000 cd/m² does to the scene, undone (BT.2100).
  const luminance = 0.2627 * wide[0]! + 0.678 * wide[1]! + 0.0593 * wide[2]!
  const scene = luminance ? (luminance / 1000) ** (1 / 1.2) / luminance : 0
  const [red, green, blue] = wide.map((light) =>
    transfer === 'pq' ? pq(light) : hlg(light * scene),
  )
  const y = 0.2627 * red! + 0.678 * green! + 0.0593 * blue!
  return [
    Math.round(64 + 876 * y),
    Math.round(512 + (896 * (blue! - y)) / 1.8814),
    Math.round(512 + (896 * (red! - y)) / 1.4746),
  ]
}

/** The planes of the frame at `time`, one after the other. */
function frame(time: number, transfer: Transfer) {
  const [left, right, black, white] = [
    LEFT,
    RIGHT,
    [0, 0, 0],
    [255, 255, 255],
  ].map((color) => code(color, transfer))
  const from = Math.round((time % BOX_SECONDS) * BOX_PER_SECOND * WIDTH)
  const at = (x: number, y: number) => {
    if (y >= STRIP) return x < WIDTH / 2 ? left! : right!
    return x >= from && x < from + BOX ? white! : black!
  }
  const plane = (part: number, step: number) =>
    Uint16Array.from(
      { length: (WIDTH / step) * (HEIGHT / step) },
      (_, index) => {
        const row = Math.floor(index / (WIDTH / step))
        return at((index % (WIDTH / step)) * step, row * step)[part]!
      },
    )
  return [plane(0, 1), plane(1, 2), plane(2, 2)].map(({ buffer }) =>
    Buffer.from(buffer),
  )
}

async function make(
  out: string,
  { transfer, seconds, keyframes = 48, quality = 16, sounds }: Clip,
) {
  const curve = transfer === 'pq' ? 'smpte2084' : 'arib-std-b67'
  const inputs = sounds.flatMap(({ tone, seconds: own = seconds }) => [
    '-f',
    'lavfi',
    '-i',
    `sine=f=${tone}:r=48000:d=${own}`,
  ])
  const tracks = sounds.flatMap(
    ({ language, codec = ['aac', '-b:a', '48k'] }, index) => {
      const [name, ...options] = codec
      return [
        '-map',
        `${index + 1}:a`,
        `-c:a:${index}`,
        name!,
        // Each option of a codec is of its own track.
        ...options.map((option) =>
          option === '-b:a' ? `-b:a:${index}` : option,
        ),
        `-metadata:s:a:${index}`,
        `language=${language}`,
      ]
    },
  )
  const ffmpeg = spawn(
    'ffmpeg',
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'yuv420p10le',
      '-s',
      `${WIDTH}x${HEIGHT}`,
      '-r',
      String(FPS),
      '-i',
      'pipe:0',
      ...inputs,
      '-map',
      '0:v',
      '-vf',
      `setparams=range=tv:color_primaries=bt2020:color_trc=${curve}:colorspace=bt2020nc`,
      '-c:v',
      'libx265',
      '-preset',
      'medium',
      '-crf',
      String(quality),
      '-x265-params',
      `log-level=error:info=0:keyint=${keyframes}:min-keyint=${keyframes}:scenecut=0:repeat-headers=1:colorprim=bt2020:transfer=${curve}:colormatrix=bt2020nc${transfer === 'pq' ? ':hdr10=1' : ''}`,
      ...tracks,
      '-ac',
      '1',
      // Where each keyframe is, at the start: a slow page reads no end.
      '-cues_to_front',
      '1',
      out,
    ],
    { stdio: ['pipe', 'inherit', 'inherit'], windowsHide: true },
  )
  const exit = once(ffmpeg, 'exit')
  for (let index = 0; index < seconds * FPS; index++)
    for (const plane of frame(index / FPS, transfer))
      if (!ffmpeg.stdin.write(plane)) await once(ffmpeg.stdin, 'drain')
  ffmpeg.stdin.end()
  const [status] = (await exit) as [number]
  if (status) throw new Error(`ffmpeg ended with ${status}`)
}

if (import.meta.main) {
  const [folder, name] = process.argv.slice(2)
  const clip = CLIPS[name ?? '']
  if (!folder || !clip)
    throw new Error(
      `usage: hdr-clip.ts <folder> <${Object.keys(CLIPS).join('|')}>`,
    )
  await make(join(folder, name + '.mkv'), clip)
}
