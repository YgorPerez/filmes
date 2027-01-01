// Offline only. Run with node from the checkout root to regenerate the decoded
// controls for both players. No output device, network or external input.
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { observe } from './player-pilot.ts'

function pipe(input: string | Buffer, command: string, ...args: string[]) {
  return execFileSync(command, ['-v', 'error', ...args], {
    input,
    windowsHide: true,
  })
}

function decode(name: string) {
  const file = 'pipe:0'
  const start = name === 'captions' ? '300' : '100'
  const media = pipe(
    `1\n00:00:00,${start} --> 00:00:00,700\nAqui\n`,
    'ffmpeg',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=64x48:rate=4:duration=1',
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=437:sample_rate=8000:duration=1',
    '-f',
    'srt',
    '-i',
    file,
    '-vf',
    name === 'film'
      ? 'null'
      : (name === 'cut' ? 'reverse,' : '') + 'scale=128:96:flags=neighbor',
    '-af',
    name === 'audio'
      ? 'aloop=loop=1:size=8000,atrim=start=0.05:end=1.05,asetpts=PTS-STARTPTS'
      : name === 'shifted'
        ? 'asetpts=PTS+0.05/TB'
        : 'anull',
    '-c:v',
    'ffv1',
    '-c:a',
    'pcm_s16le',
    '-disposition:a',
    'original',
    '-metadata:s:a',
    'language=jpn',
    '-c:s',
    'srt',
    '-metadata:s:s',
    'language=por',
    '-metadata:s:s',
    'title=pt-BR',
    '-metadata',
    'edition=control-1',
    '-f',
    'matroska',
    'pipe:1',
  )
  const run = (command: string, ...args: string[]) =>
    pipe(media, command, ...args)
  const frames = run(
    'ffmpeg',
    '-i',
    file,
    '-vf',
    'scale=64:48:flags=neighbor,format=yuv420p,extractplanes=y,scale=8:6:flags=area',
    '-f',
    'rawvideo',
    '-',
  )
  const pcm = run('ffmpeg', '-i', file, '-f', 's16le', '-')
  const cue = run('ffmpeg', '-i', file, '-f', 'srt', '-')
    .toString()
    .trim()
    .split(/\r?\n/)
  const timing = run(
    'ffprobe',
    '-select_streams',
    's',
    '-show_entries',
    'packet=pts_time,duration_time',
    '-of',
    'csv=p=0',
    file,
  )
    .toString()
    .trim()
    .split(',')
    .map(Number)
  const times = run(
    'ffprobe',
    '-select_streams',
    'v',
    '-show_entries',
    'frame=pts_time',
    '-of',
    'csv=p=0',
    file,
  )
    .toString()
    .trim()
    .split(/\s+/)
    .map((t) => Number(t) * 1000)
  const track = JSON.parse(
    run(
      'ffprobe',
      '-select_streams',
      'a',
      '-show_streams',
      '-show_frames',
      '-of',
      'json',
      file,
    ).toString(),
  ) as {
    frames: { pts_time?: string; nb_samples: number }[]
    streams: { tags: { language: string }; disposition: { original: number } }[]
  }
  // Raw s16le drops timestamps. Map its sample offsets back to decoded
  // audio frames, including any discontinuity within a 32-sample window.
  function audioTime(offset: number) {
    let first = 0
    let start: number | null = null
    for (const frame of track.frames) {
      const end = first + frame.nb_samples
      if (end > offset) {
        if (!frame.pts_time) return null
        const at = Math.round(Number(frame.pts_time) * 8000) + offset - first
        if (start !== null && start !== at) return null
        start = at
        if (end >= offset + 32) return start / 8
      }
      first = end
    }
    return null
  }
  const edition = run(
    'ffprobe',
    '-show_entries',
    'format_tags=edition',
    '-of',
    'default=nw=1:nk=1',
    file,
  )
    .toString()
    .trim()
  const language = run(
    'ffprobe',
    '-select_streams',
    's',
    '-show_entries',
    'stream_tags=title',
    '-of',
    'default=nw=1:nk=1',
    file,
  )
    .toString()
    .trim()
  return {
    edition,
    language: track.streams[0].tags.language,
    role: track.streams[0].disposition.original ? 'original' : 'unknown',
    captions: {
      language,
      cues: [
        {
          start: timing[0] * 1000,
          end: (timing[0] + timing[1]) * 1000,
          text: cue[2],
        },
      ],
    },
    samples: times.map((ms, i) => ({
      ms,
      luma: frames.subarray(i * 48, i * 48 + 48).toString('hex'),
      audioMs: audioTime(ms * 8),
      pcm: pcm.subarray(ms * 16, ms * 16 + 64).toString('hex'),
    })),
  }
}

const controls = Object.fromEntries(
  ['film', 'aligned', 'cut', 'audio', 'shifted', 'captions'].map((name) => [
    name,
    decode(name),
  ]),
)
const trial = observe()
const place = {
  atMs: 250,
  revision: 1,
  original: 'jpn',
  network: 'wired',
  extraBytes: 0,
}
for (const [name, expected] of Object.entries({
  aligned: 'aligned',
  cut: 'scene',
  audio: 'audio',
  shifted: 'audio',
  captions: 'captions',
})) {
  const result = trial.preview(place, controls.film, controls[name])
  if (result !== expected)
    throw new Error(`Expected ${expected}, got ${result}`)
  console.log(name, result)
}
writeFileSync(
  'packages/finder/alignment-golden.json',
  JSON.stringify(controls, null, 2) + '\n',
)
