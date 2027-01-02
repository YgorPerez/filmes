import {
  CandidatePace,
  type PreviewPlace,
  type PreviewEvidence,
} from '@filmes/finder/slow-file'

// Times are wall milliseconds. Frequencies identify synthetic tracks only.
export function observe() {
  const result = {
    start: null as number | null,
    failure: '',
    stalls: 0,
    waiting: 0,
  }
  let last = 0
  let advanced = 0
  let counted = 0
  return {
    result,
    preview(
      place: PreviewPlace,
      film: PreviewEvidence,
      candidate: PreviewEvidence,
    ) {
      return new CandidatePace().preview(place)(place, film, candidate)
    },
    deadline(ms: number, seconds: number) {
      if (result.start === null) return ms >= 20000 ? 'timeout' : 'running'
      return ms - result.start >= seconds * 1000 ? 'complete' : 'running'
    },
    sample(ms: number, frames: number, hz: number) {
      if (Math.abs(hz - 880) < 30) result.failure = 'alternate'
      const gap = ms - advanced
      if (result.start !== null && gap >= 500) {
        if (!counted) result.stalls++
        result.waiting += gap - counted
        counted = gap
      }
      if (last && frames > last && Math.abs(hz - 440) < 30) {
        result.start ??= ms
        advanced = ms
        counted = 0
      }
      last = frames
    },
  }
}

const hashes = new Map([
  [
    '/1080-long.mkv',
    '2ec7219797394997bf0be515640e83d77ee08883d8db14e7acb3fc2bb029d9c6',
  ],
  [
    '/2160-long.mkv',
    '577db5e467efe5006dcdbe9d8d1f351a5812522942bfd21694c22a74a6275eec',
  ],
  [
    '/1080.mkv',
    'bfc79a7722f1b2ec89d95835baadda320f124f650595b0871636a97acb1fe0ac',
  ],
  [
    '/2160.mkv',
    '56d4c1d2a852a455efada66ae2170947545493e7e13cab1404e079212230c2c8',
  ],
])

export function fixture(path: string) {
  const sha256 = hashes.get(path)
  if (!sha256) throw new Error('unknown fixture')
  const height = path.startsWith('/1080') ? 1080 : 2160
  const long = path.includes('long')
  return {
    sha256,
    height,
    width: (height * 16) / 9,
    seconds: long ? 660 : 12,
    original: 440,
    alternate: long ? 880 : null,
    cues: long
      ? ([
          ['INÍCIO', 1],
          ['CHEGADA', 631],
        ] as const)
      : [],
  }
}

type Window = {
  start: number | null
  duration?: number
  waiting?: number
  failure?: string
}

type Capture = {
  path: string
  sha256: string
  run: Window
  error?: string | number
  cancel?: boolean
  cpu?: number
  peak?: number
  width?: number
  canvas?: number
  height?: number
  track?: number
  hz?: number[]
  seek?: Window
  beforeSeek?: { time: number; frames: number }
  cues?: readonly (readonly [string, number])[]
  cleanup?: string
  left?: number
}

type Fixture = ReturnType<typeof fixture>

function cueSync(row: Capture, expected: Fixture) {
  return !expected.cues.length || row.run.start === null
    ? null
    : expected.cues.every(([text, time]) =>
        row.cues?.some(
          ([cue, at]) => cue === text && Math.abs(at - time) <= 0.5,
        ),
      )
}

function matchesPicture(row: Capture, expected: Fixture) {
  return (
    row.width === expected.width &&
    (row.canvas === undefined || row.canvas === expected.width) &&
    row.height === expected.height &&
    sustained(row.beforeSeek)
  )
}

function sustained(before: Capture['beforeSeek']) {
  return !!before && before.time >= 594 && before.frames >= 594 * 12
}

function matchesAudio(row: Capture, expected: Fixture) {
  return (
    row.track === 1 &&
    !!row.hz?.length &&
    row.hz.every((hz) => Math.abs(hz - expected.original) < 30)
  )
}

function finished(row: Capture) {
  return (
    row.cleanup === 'closed' &&
    row.left === 0 &&
    row.cpu !== undefined &&
    row.peak !== undefined
  )
}

function recovered(seek: Capture['seek']) {
  return (seek?.start ?? null) !== null && !seek?.failure
}

function status(row: Capture, error: Capture['error'] | null) {
  if (row.cancel) return 'cancelled'
  return error !== null || row.run.start === null ? 'failed' : 'started'
}

function withinPlaybackBudget(run: Window) {
  return (
    run.start !== null && run.start <= 8000 && (run.waiting ?? Infinity) < 6000
  )
}

export function report(row: Capture) {
  const { start } = row.run
  const error = row.error ?? (row.run.failure || null)
  const expected = fixture(row.path)
  const sync = cueSync(row, expected)
  const complete = start !== null && (row.run.duration ?? 0) - start >= 600000
  const recovery = row.seek?.start ?? null
  const eligible =
    !row.cancel &&
    error === null &&
    row.sha256 === expected.sha256 &&
    complete &&
    withinPlaybackBudget(row.run) &&
    matchesPicture(row, expected) &&
    matchesAudio(row, expected) &&
    sync === true &&
    recovered(row.seek) &&
    finished(row)
  return {
    eligible,
    complete,
    sync,
    recovery,
    status: status(row, error),
    error,
    start,
    waiting: start === null ? null : (row.run.waiting ?? null),
    cpu: row.cpu ?? null,
    peak: row.peak ?? null,
  }
}
