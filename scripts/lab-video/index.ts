import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { referenceSamples, referenceTimeline } from '../playback-reference.ts'

type Profile = {
  height: number
  fps: Parameters<typeof referenceTimeline>[0] | '24-60'
  hdr: boolean
}
type Control = 'clean' | 'impaired'
const sizes = [
  { height: 720, fps: 23.976 },
  { height: 1080, fps: 25 },
  { height: 1080, fps: '24-60' },
  { height: 1440, fps: 50 },
  { height: 2160, fps: 30 },
] as const
export const profiles = sizes.flatMap((size) =>
  [false, true].map((hdr) => ({ ...size, hdr })),
)

const width = 160
const height = 96
const frameSize = width * height
const encoder = (profile: Profile) => (profile.hdr ? 'libx265' : 'libx264')
const dimensions = (profile: Profile) => ({
  width: Math.round((profile.height * 16) / 9),
  height: profile.height,
})

// One second at each rate. A 120 Hz clock represents both periods exactly.
export function videoTimeline({ fps }: Profile, control: Control) {
  const frames =
    fps === '24-60'
      ? [
          ...referenceTimeline(24)
            .frames.slice(0, 24)
            .map((f) => f.atMs),
          ...referenceTimeline(60)
            .frames.slice(0, 60)
            .map((f) => 1000 + f.atMs),
        ]
      : referenceTimeline(fps).frames.map((f) => f.atMs)
  return frames.map((atMs, i) => {
    const impaired = control === 'impaired'
    const top = impaired && i >= 8 && i < 12 ? 7 : i
    return {
      atMs,
      top,
      bottom: impaired && i === 20 ? 19 : top,
      damage: impaired && i === 32,
    }
  })
}

function pictures(profile: Profile, control: Control) {
  const timeline = referenceTimeline(profile.fps === '24-60' ? 60 : profile.fps)
  const plan = videoTimeline(profile, control)
  if (profile.fps === '24-60') {
    for (const frame of timeline.frames)
      frame.flash = [12, 54].includes(frame.frameId)
  }
  const { frames } = referenceSamples(timeline, 'clean')
  return Buffer.concat(
    plan.map(({ top, bottom, damage }) => {
      const picture = Buffer.from(frames[top])
      const middle = frameSize * 2
      if (bottom !== top) frames[bottom].copy(picture, middle, middle)
      // Drop a white macroblock into the black band below the moving bar.
      if (damage)
        for (let y = 68; y < 84; y++)
          picture.fill(255, (y * width + 72) * 4, (y * width + 88) * 4)
      return picture
    }),
  )
}

function run(tool: 'ffmpeg' | 'ffprobe', args: string[], input?: Buffer) {
  const result = spawnSync(tool, ['-v', 'error', '-cpucount', '1', ...args], {
    windowsHide: true,
    input,
    maxBuffer: 4 * 1024 * 1024,
    timeout: 120000,
  })
  if (result.error) throw result.error
  if (result.status !== 0 || result.stderr.length)
    throw new Error(
      tool + ' ' + (result.signal ?? (result.status || 'decode-error')),
    )
  return result.stdout
}

function encode(file: string, profile: Profile, control: Control) {
  const { hdr, fps } = profile
  const size = dimensions(profile)
  const filters = [
    ...(fps === '24-60'
      ? ['settb=1/120', "setpts='if(lt(N,24),5*N,120+2*(N-24))'"]
      : []),
    ...(hdr
      ? [
          'format=gbrpf32le',
          'zscale=pin=709:tin=linear:min=gbr:rin=full:p=2020:t=smpte2084:m=2020_ncl:r=limited:npl=1000',
          'format=yuv420p10le',
        ]
      : []),
    'scale=' +
      size.width +
      ':' +
      size.height +
      ':flags=neighbor:out_color_matrix=' +
      (hdr ? 'bt2020' : 'bt709'),
  ]
  run(
    'ffmpeg',
    [
      '-n',
      '-filter_threads',
      '1',
      '-f',
      'rawvideo',
      '-pixel_format',
      'bgr0',
      '-video_size',
      '160x96',
      '-framerate',
      fps === '24-60' ? '60' : fps === 23.976 ? '24000/1001' : String(fps),
      '-i',
      'pipe:0',
      '-vf',
      filters.join(','),
      '-fps_mode',
      'passthrough',
      ...(fps === '24-60' ? ['-enc_time_base', '1:120'] : []),
      '-c:v',
      encoder(profile),
      '-threads',
      '1',
      '-preset',
      'ultrafast',
      '-crf',
      '16',
      '-pix_fmt',
      hdr ? 'yuv420p10le' : 'yuv420p',
      '-color_primaries',
      hdr ? 'bt2020' : 'bt709',
      '-color_trc',
      hdr ? 'smpte2084' : 'bt709',
      '-colorspace',
      hdr ? 'bt2020nc' : 'bt709',
      ...(hdr
        ? [
            '-x265-params',
            'pools=none:frame-threads=1:wpp=0:log-level=error:info=0:hdr10=1',
            '-tag:v',
            'hvc1',
          ]
        : []),
      file,
    ],
    pictures(profile, control),
  )
}

function counter(frame: Buffer, row: number) {
  let id = 0
  for (let bit = 0; bit < 8; bit++)
    if (frame[row * width + 20 * bit + 10] > 127) id |= 1 << bit
  return id
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseProbe(value: unknown) {
  if (
    !record(value) ||
    !Array.isArray(value.streams) ||
    value.streams.length !== 1 ||
    !record(value.streams[0]) ||
    !Array.isArray(value.frames) ||
    !value.frames.length
  )
    throw new Error('video-probe')
  const times = value.frames.map((frame: unknown) => {
    if (
      !record(frame) ||
      typeof frame.pts_time !== 'string' ||
      !/^\d+(?:\.\d+)?$/u.test(frame.pts_time) ||
      !Number.isFinite(Number(frame.pts_time))
    )
      throw new Error('video-clock')
    return Number(frame.pts_time) * 1000
  })
  return { stream: value.streams[0], times }
}

export function verifyVideo(file: string, profile: Profile, control: Control) {
  const { hdr } = profile
  const probe = parseProbe(
    JSON.parse(
      run('ffprobe', [
        '-threads',
        '1',
        '-select_streams',
        'v:0',
        '-show_entries',
        'stream=width,height,pix_fmt,color_transfer,color_primaries,color_space:frame=pts_time',
        '-of',
        'json',
        file,
      ]).toString(),
    ),
  )
  const expected = {
    ...dimensions(profile),
    pix_fmt: hdr ? 'yuv420p10le' : 'yuv420p',
    color_transfer: hdr ? 'smpte2084' : 'bt709',
    color_primaries: hdr ? 'bt2020' : 'bt709',
    color_space: hdr ? 'bt2020nc' : 'bt709',
  }
  if (
    Object.entries(expected).some(([key, value]) => probe.stream[key] !== value)
  )
    throw new Error('video-format')
  const pixels = run('ffmpeg', [
    '-threads',
    '1',
    '-i',
    file,
    '-filter_threads',
    '1',
    '-vf',
    'scale=160:96:flags=neighbor',
    '-pix_fmt',
    'gray',
    '-fps_mode',
    'passthrough',
    '-f',
    'rawvideo',
    'pipe:1',
  ])
  const plan = videoTimeline(profile, control)
  if (
    probe.times.length !== plan.length ||
    pixels.length !== plan.length * frameSize
  )
    throw new Error('video-coverage')
  for (const [i, { atMs, top, bottom, damage }] of plan.entries()) {
    const time = probe.times[i]
    if (!Number.isFinite(time) || Math.abs(time - atMs) > 0.01)
      throw new Error('video-clock ' + i)
    const frame = pixels.subarray(i * frameSize, (i + 1) * frameSize)
    if (counter(frame, 4) !== top || counter(frame, 92) !== bottom)
      throw new Error('video-counter ' + i)
    const patch = frame[76 * width + 80] > 127
    const adjacent = frame[76 * width + 40] > 127
    if (damage ? !patch || adjacent : patch !== adjacent)
      throw new Error('video-damage ' + i)
  }
}

export function videoId(profile: Profile, control: Control) {
  return [
    'video-v1',
    profile.height + 'p',
    profile.fps,
    profile.hdr ? 'pq' : 'sdr',
    control,
  ].join('-')
}

export function generateVideoPack(
  folder: string,
  selection: readonly Profile[] = profiles,
) {
  mkdirSync(folder, { recursive: true })
  const encoders = run('ffmpeg', ['-encoders']).toString().split(/\s+/)
  const filters = run('ffmpeg', ['-filters']).toString().split(/\s+/)
  const unavailable = new Set<string>()
  const entries = []
  for (const profile of selection) {
    const codec = encoder(profile)
    if (!encoders.includes(codec)) {
      unavailable.add(codec)
      continue
    }
    if (profile.hdr && !filters.includes('zscale')) {
      unavailable.add('zscale')
      continue
    }
    for (const control of ['clean', 'impaired'] as const) {
      const id = videoId(profile, control)
      const path = id + '.mp4'
      const file = join(folder, path)
      encode(file, profile, control)
      verifyVideo(file, profile, control)
      const data = readFileSync(file)
      entries.push({
        id,
        path,
        sha256: createHash('sha256').update(data).digest('hex'),
        bytes: data.length,
        license: 'AGPL-3.0-only',
        source: 'scripts/playback-reference.ts#v1',
      })
    }
  }
  return { entries, unavailable: [...unavailable] }
}

if (import.meta.main) {
  const folder = process.argv[2]
  if (!folder)
    throw new Error('usage: node scripts/lab-video/index.ts <empty-folder>')
  const result = generateVideoPack(folder)
  console.log(JSON.stringify(result))
  if (result.unavailable.length) process.exitCode = 1
}
