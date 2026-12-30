import { readFileSync } from 'node:fs'

const languages = { en: new Set(['en', 'eng']), ja: new Set(['ja', 'jpn']) }

function validClock(values: string[]) {
  return values.every((value) => !!value && Number.isFinite(Number(value)))
}

function read(line: string, language: keyof typeof languages) {
  const [
    at,
    position,
    duration,
    height,
    frame,
    cache,
    pause,
    pts,
    cue,
    tracks,
    ,
    output,
    rate,
  ] = JSON.parse(line) as [
    number,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    boolean,
    string[][],
    string,
    string,
    string,
  ]
  const original = tracks.some(
    ([type, , lang, selected]) =>
      type === 'audio' &&
      selected === 'yes' &&
      languages[language].has(lang ?? ''),
  )
  return {
    at,
    position: Number(position),
    duration: Number(duration),
    height: Number(height),
    frame: Number(frame),
    pts: Number(pts),
    cache: cache === 'yes',
    cue,
    ready:
      original &&
      validClock([position, frame, pts]) &&
      output === 'yes' &&
      Number(rate) > 0 &&
      pause === 'no' &&
      (cache === 'no' || cache === 'yes'),
  }
}

function advancing(
  previous: ReturnType<typeof read>,
  row: ReturnType<typeof read>,
) {
  return (
    row.at > previous.at &&
    row.at - previous.at <= 500 &&
    !jumped(previous, row) &&
    row.position > previous.position &&
    row.frame > previous.frame &&
    row.pts > previous.pts
  )
}

/** One uninterrupted attempt from Retestar.ps1. Decoder evidence only. */
export function desktopWindow(
  lines: string[],
  intent: number,
  language: keyof typeof languages,
  windowMs = 600_000,
) {
  const samples = lines
    .filter(Boolean)
    .map((line) => read(line, language))
    .filter((row) => row.at >= intent)
  const first = samples.find((row, i) => {
    const previous = samples[i - 1]
    return (
      previous?.ready &&
      !previous.cache &&
      !row.cache &&
      row.ready &&
      advancing(previous, row)
    )
  })
  if (!first) return null
  return {
    startMs: first.at - intent,
    duration: first.duration,
    ...measureWindow(
      first,
      samples.slice(samples.indexOf(first) + 1),
      windowMs,
    ),
  }
}

type Sample = Omit<ReturnType<typeof read>, 'duration' | 'pts'> & {
  pts?: number
  waitingMs?: number
}

function jumped(last: Sample, row: Sample) {
  // Allow for a frame boundary and non-atomic reads at 1x.
  const limit = (row.at - last.at + 150) / 1000
  return (
    row.position < last.position ||
    row.position - last.position > limit ||
    (row.pts !== undefined &&
      last.pts !== undefined &&
      (row.pts < last.pts || row.pts - last.pts > limit)) ||
    row.frame < last.frame
  )
}

export function measureWindow(
  first: Sample,
  samples: Sample[],
  windowMs: number,
) {
  const end = first.at + windowMs
  let last = first
  let waitMs = 0
  let cacheMs = 0
  let unknownMs = 0
  let cue = first.cue
  const heights = new Set([first.height])
  for (const row of samples) {
    const interval = Math.min(row.at, end) - last.at
    if (interval <= 0) throw new Error('Non-monotonic sample clock')
    if (
      row.at - last.at > 500 ||
      !last.ready ||
      !row.ready ||
      jumped(last, row)
    )
      unknownMs += interval
    else if (last.cache) {
      cacheMs += interval
      waitMs += interval
    } else if (
      row.position === last.position ||
      row.frame === last.frame ||
      (row.pts !== undefined && row.pts === last.pts)
    )
      waitMs += interval
    else
      waitMs += Math.min(interval, (row.waitingMs ?? 0) - (last.waitingMs ?? 0))
    heights.add(row.height)
    cue ||= row.cue
    last = row
    if (last.at >= end) break
  }
  unknownMs += Math.max(0, end - last.at)
  const elapsedMs = last.at - first.at
  const progress = last.position - first.position
  const audioProgress =
    last.pts !== undefined && first.pts !== undefined
      ? last.pts - first.pts
      : progress
  const consistent = [progress, audioProgress].every(
    (seconds) =>
      seconds * 1000 <= elapsedMs + 500 &&
      seconds * 1000 >= elapsedMs - waitMs - 500,
  )
  const complete = last.at >= end && unknownMs === 0 && consistent
  const fixedQuality = heights.size === 1 && first.height > 0
  const enoughProgress =
    Math.min(progress, audioProgress) * 1000 > elapsedMs - 6000
  let verdict = 'inconclusive'
  if (complete && fixedQuality && windowMs === 600_000) {
    if (waitMs >= 6000) verdict = 'fail'
    else if (enoughProgress) verdict = 'pass'
  }
  return {
    complete,
    waitMs,
    verdict,
    elapsedMs,
    progress,
    consistent,
    heights: [...heights],
    cacheMs,
    unknownMs,
    cue,
  }
}

// Pipe one completed, isolated run. Never echo input on a parse error.
if (import.meta.main) {
  const [language, from, to] = process.argv.slice(2)
  const intent = Number(from)
  const stop = Number(to)
  if (
    (language !== 'ja' && language !== 'en') ||
    !Number.isSafeInteger(intent) ||
    !Number.isSafeInteger(stop) ||
    stop <= intent
  )
    throw new Error('Expected en or ja, intent and stop in Unix milliseconds')
  try {
    const lines = readFileSync(0, 'utf8')
      .split(/\r?\n/)
      .filter((line) => line && (JSON.parse(line) as [number])[0] < stop)
    const result = desktopWindow(
      lines,
      intent,
      language,
      process.argv[5] === 'short' ? 10_000 : 600_000,
    )
    console.log(
      JSON.stringify(result ?? { verdict: 'inconclusive', reason: 'no-start' }),
    )
  } catch {
    // The parser message can contain the private input.
    throw new Error('Invalid Desktop sample or clock')
  }
}
