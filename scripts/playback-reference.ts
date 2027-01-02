import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const rates = [23.976, 24, 25, 30, 50, 60] as const
type Rate = (typeof rates)[number]
type Control = 'clean' | 'impaired'

const width = 160
const height = 96
const frameBytes = width * height * 4
const samplesPerMs = 48

function stamp(atMs: number) {
  return { atMs, mediaMs: atMs }
}

export function referenceTimeline(fps: Rate) {
  const count = Math.round(fps * 2)
  const time = (id: number) =>
    fps === 23.976 ? (id * 1001) / 24 : (id * 1000) / fps
  const markers = [Math.round(fps / 2), Math.round(1.5 * fps)]
  const frames = Array.from({ length: count }, (_, frameId) => ({
    ...stamp(time(frameId)),
    frameId,
    flash: markers.includes(frameId),
  }))
  const tones = markers.map((id, i) => ({
    ...stamp(time(id)),
    durationMs: 100,
    channel: i === 0 ? ('left' as const) : ('right' as const),
    hz: i === 0 ? 440 : 880,
  }))
  const cues = ['Atenção à esquerda', 'Agora à direita'].map((text, i) => ({
    ...stamp(250 + i * 1000),
    durationMs: 500,
    text,
  }))
  return {
    version: 1 as const,
    origin: 'first-frame' as const,
    fps,
    durationMs: time(count),
    frames,
    tones,
    cues,
  }
}

type Timeline = ReturnType<typeof referenceTimeline>

// BGR0, with the same counter at both edges to expose split frames.
function picture({ frameId, flash }: Timeline['frames'][number]) {
  const pixels = Buffer.alloc(frameBytes)
  function box(x: number, y: number, w: number, h: number, rgb: number) {
    const color = Buffer.alloc(4)
    color.writeUInt32LE(rgb)
    for (let row = y; row < y + h; row++) {
      const start = (row * width + x) * 4
      pixels.fill(color, start, start + w * 4)
    }
  }
  for (const y of [0, 88]) {
    for (let bit = 0; bit < 8; bit++) {
      box(bit * 20, y, 20, 8, frameId & (1 << bit) ? 0xffffff : 0)
    }
  }
  const bars = [
    0, 0x101010, 0x808080, 0xffffff, 0xff0000, 0x00ff00, 0x0000ff, 0xffff00,
  ]
  bars.forEach((color, i) => box(i * 20, 8, 20, 24, color))
  box(0, 32, width, 32, 0x404040)
  box((frameId * 3) % 152, 32, 8, 32, 0xffffff)
  if (flash) box(0, 64, width, 24, 0xffffff)
  return pixels
}

function sound(timeline: Timeline, control: Control) {
  const pcm = Buffer.alloc(Math.round(timeline.durationMs * samplesPerMs) * 4)
  for (const tone of timeline.tones) {
    if (control === 'impaired' && tone.channel === 'right') continue
    const start = Math.round(tone.atMs * samplesPerMs)
    for (let i = 0; i < tone.durationMs * samplesPerMs; i++) {
      const value = Math.round(
        12000 * Math.sin((2 * Math.PI * tone.hz * i) / 48000),
      )
      pcm.writeInt16LE(
        value,
        (start + i) * 4 + (tone.channel === 'left' ? 0 : 2),
      )
    }
  }
  return pcm
}

function cueStart(atMs: number, control: Control) {
  return atMs + (control === 'impaired' ? 150 : 0)
}

function subtitles(timeline: Timeline, control: Control) {
  function timestamp(ms: number) {
    return (
      '00:00:0' +
      Math.floor(ms / 1000) +
      ',' +
      String(ms % 1000).padStart(3, '0')
    )
  }
  return (
    timeline.cues
      .map(({ atMs, durationMs, text }, i) => {
        const start = cueStart(atMs, control)
        return [
          i + 1,
          timestamp(start) + ' --> ' + timestamp(start + durationMs),
          text,
          '',
        ].join('\n')
      })
      .join('\n') + '\n'
  )
}

class MediaFailure extends Error {}

function run(tool: 'ffmpeg' | 'ffprobe', args: string[], input?: Buffer) {
  const result = spawnSync(tool, ['-v', 'error', ...args], {
    windowsHide: true,
    input,
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.status !== 0 || result.stderr?.length) {
    throw new MediaFailure(
      tool +
        ' ' +
        ((result.error && 'code' in result.error
          ? String(result.error.code)
          : result.signal) ??
          (result.status || 'decode-error')),
    )
  }
  return result.stdout
}

export function referenceSamples(timeline: Timeline, control: Control) {
  const frames = timeline.frames.map((frame, i) => {
    const freeze = control === 'impaired' && i >= 8 && i < 12
    return picture(freeze ? timeline.frames[7] : frame)
  })
  return {
    frames,
    audio: sound(timeline, control),
    cues: timeline.cues.map(({ atMs, mediaMs, durationMs }) => ({
      atMs: cueStart(atMs, control),
      mediaMs,
      durationMs,
    })),
  }
}

export function generateReference(folder: string, fps: Rate, control: Control) {
  const timeline = referenceTimeline(fps)
  const path = join(folder, fps + '-' + control + '.mkv')
  const scratch = path + '.inputs'
  mkdirSync(scratch)
  try {
    const audio = join(scratch, 'tone.pcm')
    const cues = join(scratch, 'pt-BR.srt')
    const samples = referenceSamples(timeline, control)
    writeFileSync(audio, samples.audio)
    writeFileSync(cues, subtitles(timeline, control))
    run(
      'ffmpeg',
      [
        '-n',
        '-f',
        'rawvideo',
        '-pixel_format',
        'bgr0',
        '-video_size',
        width + 'x' + height,
        '-framerate',
        fps === 23.976 ? '24000/1001' : String(fps),
        '-i',
        'pipe:0',
        '-f',
        's16le',
        '-ar',
        '48000',
        '-ac',
        '2',
        '-i',
        audio,
        '-i',
        cues,
        '-c:v',
        'ffv1',
        '-c:a',
        'pcm_s16le',
        '-c:s',
        'srt',
        '-metadata:s:s:0',
        'language=por',
        '-metadata:s:s:0',
        'title=PT-BR',
        path,
      ],
      Buffer.concat(samples.frames),
    )
    return path
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

function decode(path: string) {
  const read = (...args: string[]) =>
    run('ffmpeg', ['-i', path, ...args, 'pipe:1'])
  const times = run('ffprobe', [
    '-select_streams',
    'v:0',
    '-show_entries',
    'frame=pts_time',
    '-of',
    'csv=p=0',
    path,
  ])
    .toString()
    .trim()
    .split(/\r?\n/)
    .map((value) => Number(value) * 1000)
  return {
    times,
    pixels: read(
      '-map',
      '0:v',
      '-vsync',
      '0',
      '-pix_fmt',
      'bgr0',
      '-f',
      'rawvideo',
    ),
    audio: read('-map', '0:a', '-f', 's16le'),
    cues: read('-map', '0:s', '-f', 'srt').toString().replaceAll('\r', ''),
  }
}

function counter(frame: Buffer, y: number) {
  let id = 0
  for (let bit = 0; bit < 8; bit++) {
    if (frame[(width * y + bit * 20 + 10) * 4] > 127) id |= 1 << bit
  }
  return id
}

function inspect(timeline: Timeline, decoded: ReturnType<typeof decode>) {
  const { times, pixels, audio, cues } = decoded
  const expectedAudio = sound(timeline, 'clean')
  const expectedFrames = timeline.frames.length
  const observedFrames = pixels.length / frameBytes
  const coverage = {
    expectedFrames,
    observedFrames,
    expectedSamples: expectedAudio.length / 4,
    observedSamples: audio.length / 4,
  }
  if (
    times.length !== expectedFrames ||
    observedFrames !== expectedFrames ||
    !times.every(Number.isFinite) ||
    audio.length !== expectedAudio.length ||
    !cues.trim()
  ) {
    return { coverage, verdict: 'inconclusive', reason: 'incomplete-decode' }
  }
  const frames = timeline.frames.map((expected, i) => {
    const frame = pixels.subarray(i * frameBytes, (i + 1) * frameBytes)
    return {
      atMs: times[i],
      mediaMs: times[i],
      frameId: counter(frame, 4),
      bottomId: counter(frame, 92),
      matches: frame.equals(picture(expected)),
    }
  })
  const maxErrorMs = Math.max(
    ...frames.map((frame, i) =>
      Math.abs(frame.mediaMs - timeline.frames[i].mediaMs),
    ),
  )
  const defects: string[] = []
  if (maxErrorMs > 0.501) defects.push('timing')
  if (frames.some((frame) => !frame.matches)) defects.push('picture')
  if (!audio.equals(expectedAudio)) defects.push('audio')
  if (cues !== subtitles(timeline, 'clean')) defects.push('captions')
  return {
    coverage,
    frames,
    maxErrorMs,
    defects,
    verdict: defects.length ? 'failed' : 'passed',
    reason: defects.length ? 'reference-mismatch' : 'lossless-match',
  }
}

export function verifyReference(path: string, fps: Rate) {
  const source = {
    version: 1,
    source: 'synthetic-decode',
    origin: 'first-frame',
    fps,
  }
  try {
    return { ...source, ...inspect(referenceTimeline(fps), decode(path)) }
  } catch (error) {
    if (!(error instanceof MediaFailure)) throw error
    return {
      ...source,
      verdict: error.message.endsWith('ENOENT')
        ? 'unsupported'
        : 'inconclusive',
      reason: error.message,
    }
  }
}

if (import.meta.main) {
  const folder = process.argv[2]
  if (!folder) throw new Error('Provide a new output directory')
  mkdirSync(folder)
  console.log(folder)
  for (const fps of rates) {
    writeFileSync(
      join(folder, fps + '.json'),
      JSON.stringify(referenceTimeline(fps)),
    )
    for (const control of ['clean', 'impaired'] as const) {
      const path = generateReference(folder, fps, control)
      const report = verifyReference(path, fps)
      writeFileSync(path + '.json', JSON.stringify(report))
      console.log(fps, control, report.verdict, report.reason)
      if (report.verdict !== (control === 'clean' ? 'passed' : 'failed'))
        process.exitCode = 1
    }
  }
}
