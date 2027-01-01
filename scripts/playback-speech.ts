import type { LabTrial } from '../frontend/scripts/playback-chromium.ts'
import { randomUUID } from 'node:crypto'
import {
  isolatedOutput,
  type Observations,
  type Request,
  type Capture,
} from './playback-output.ts'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

type Output = Observations & { startMs: number; pcm: Int16Array | null }
export type Fixture = {
  seconds: number
  element: {
    evaluate(fn: typeof isolatedOutput, request: Request): Promise<Capture>
  }
}

type Collect<T> = (trial: T, request: Request) => Promise<Capture>

async function collect<T extends { seconds: number }>(
  trial: T,
  role: Request['role'],
  capture: Collect<T>,
): Promise<Output> {
  const run = randomUUID()
  const { window, ...observations } = await capture(trial, {
    run,
    role,
    seconds: trial.seconds,
  })
  const bound = window.run === run && window.role === role
  return {
    ...observations,
    pcm: bound && window.pcm ? Int16Array.from(window.pcm) : null,
  }
}

type Speech = {
  language: string
  probability: number
  segments: number
  speechMs: number
}
type Recognize = (pcm: Int16Array) => Speech | null

function continuity(requested: number | null, effective: number | null) {
  if (requested === null || effective === null) return 'unknown'
  return requested === effective ? 'same' : 'changed'
}

function language(code: string | null) {
  return code && /^[a-z]{2,3}$/.test(code) ? code : null
}

function summary(result: Speech | null) {
  if (!result) return null
  const { probability, segments, speechMs } = result
  return {
    language: language(result.language),
    probability,
    segments,
    speechMs,
  }
}

function inspect(output: Output, recognize: Recognize, control = false) {
  const { pcm, decodedBytes, startMs } = output
  const durationMs = pcm ? pcm.length / 16 : 0
  const silent = pcm && !pcm.some(Boolean)
  const speech = pcm && !silent ? summary(recognize(pcm)) : null
  const { requested, effective } = output
  const route = continuity(requested.route, effective.route)
  const file = continuity(requested.file, effective.file)
  const evidence = {
    advertised: output.advertised.map(language),
    requested: {
      route: requested.route,
      file: requested.file,
      original: language(requested.original),
    },
    effective: {
      route: effective.route,
      file: effective.file,
      track: effective.track,
    },
    decodedBytes,
    startMs,
    durationMs,
    speech,
    route,
    file,
  }
  if (
    route !== 'same' ||
    file === 'changed' ||
    (!control && file === 'unknown')
  ) {
    return { ...evidence, verdict: 'inconclusive', reason: 'unverified-path' }
  }
  if (silent) return { ...evidence, verdict: 'inconclusive', reason: 'silence' }
  if (!speech)
    return {
      ...evidence,
      verdict: 'inconclusive',
      reason: pcm ? 'recognition-unavailable' : 'unsupported-capture',
    }
  if (
    !speech.language ||
    !evidence.requested.original ||
    !(
      Number.isInteger(speech.segments) &&
      speech.segments >= 2 &&
      speech.speechMs >= 3000 &&
      speech.speechMs <= durationMs &&
      speech.probability >= 0.9 &&
      speech.probability <= 1
    )
  ) {
    return {
      ...evidence,
      verdict: 'inconclusive',
      reason: 'insufficient-dialogue',
    }
  }
  const verdict =
    speech.language === output.requested.original ? 'confirmed' : 'mismatch'
  return { ...evidence, verdict, reason: null }
}

export async function simulateSpeech(
  trial: Fixture,
  recognize: Recognize,
  originalOnly?: () => Fixture | Promise<Fixture>,
) {
  const report = await compare(
    trial,
    recognize,
    (input, request) => input.element.evaluate(isolatedOutput, request),
    originalOnly,
  )
  return { source: 'synthetic' as const, ...report }
}

async function observe(trial: LabTrial, request: Request) {
  if (
    'element' in trial ||
    'evaluate' in trial ||
    typeof trial.prepare !== 'function'
  )
    throw new Error('invalid-lab-trial')
  const { chromiumOutput } =
    await import('../frontend/scripts/playback-chromium.ts')
  return chromiumOutput(trial, request)
}

export async function verifySpeech(
  trial: LabTrial,
  worker: { python: string; modelCache: string },
  originalOnly?: () => LabTrial | Promise<LabTrial>,
) {
  const report = await compare(
    trial,
    offlineWhisper(worker.python, worker.modelCache),
    observe,
    originalOnly,
  )
  return { source: 'chromium' as const, ...report }
}

async function compare<T extends { seconds: number }>(
  trial: T,
  recognize: Recognize,
  capture: Collect<T>,
  originalOnly?: () => T | Promise<T>,
) {
  const output = await collect(trial, 'primary', capture)
  const primary = inspect(output, recognize)
  const control =
    primary.verdict === 'inconclusive' ? await originalOnly?.() : null
  const sample = control ? await collect(control, 'control', capture) : null
  const original = output.requested.original
  if (
    !sample ||
    sample.advertised.length !== 1 ||
    sample.advertised[0] !== original ||
    sample.requested.original !== original ||
    sample.effective.track !== 0 ||
    sample.requested.route !== sample.effective.route ||
    sample.requested.route === output.requested.route ||
    sample.requested.route === output.effective.route
  ) {
    return { primary, control: null }
  }
  return { primary, control: inspect(sample, recognize, true) }
}

// Run only in the isolated lab, after collecting the window. The worker never
// receives the requested language, track labels or a path to the media.
function offlineWhisper(python: string, modelCache: string): Recognize {
  const worker = fileURLToPath(new URL('./playback-speech.py', import.meta.url))
  return (pcm) => {
    const result = spawnSync(python, ['-B', worker, modelCache], {
      input: pcm,
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 16384,
      encoding: 'utf8',
    })
    if (result.status !== 0) {
      console.error(
        'speech-worker',
        result.error?.name ?? result.signal ?? result.status,
      )
      return null
    }
    const [language, probability, segments, speechMs] = result.stdout
      .trim()
      .split(' ')
    if (!/^[a-z]{2,3}$/.test(language)) return null
    return {
      language,
      probability: Number(probability),
      segments: Number(segments),
      speechMs: Number(speechMs),
    }
  }
}
