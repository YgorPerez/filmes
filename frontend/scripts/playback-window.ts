import { readFileSync } from 'node:fs'

const languages = { en: ['en', 'eng'], ja: ['ja', 'jpn'] }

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
      languages[language].includes(lang ?? ''),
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
      !!pts &&
      !!position &&
      !!frame &&
      output === 'yes' &&
      Number(rate) > 0 &&
      pause === 'no' &&
      cache === 'no',
  }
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
      row.ready &&
      row.at > previous.at &&
      row.at - previous.at <= 500 &&
      row.position > previous.position &&
      row.frame > previous.frame &&
      row.pts > previous.pts
    )
  })
  if (!first) return null
  const end = first.at + windowMs
  let last = first
  let cacheMs = 0
  let unknownMs = 0
  let cue = first.cue
  const heights = new Set([first.height])
  for (const row of samples.slice(samples.indexOf(first) + 1)) {
    const interval = Math.min(row.at, end) - last.at
    if (interval <= 0) throw new Error('Non-monotonic sample clock')
    if (row.at - last.at > 500) unknownMs += interval
    else if (last.cache) cacheMs += interval
    else if (!last.ready) unknownMs += interval
    heights.add(row.height)
    cue ||= row.cue
    last = row
    if (last.at >= end) break
  }
  return {
    startMs: first.at - intent,
    complete: last.at >= end,
    elapsedMs: last.at - first.at,
    progress: last.position - first.position,
    duration: first.duration,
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
    console.log(
      JSON.stringify(
        desktopWindow(
          lines,
          intent,
          language,
          process.argv[5] === 'short' ? 10_000 : 600_000,
        ),
      ),
    )
  } catch {
    // The parser message can contain the private input.
    throw new Error('Invalid Desktop sample or clock')
  }
}
