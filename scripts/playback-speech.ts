import { homedir } from 'node:os'
import { cleanClips, retainClip, type ClipPermit } from './playback-clips.ts'
import type { LabTrial } from '../frontend/scripts/playback-chromium.ts'
import { randomUUID } from 'node:crypto'
import {
  isolatedOutput,
  type Request,
  type Capture,
} from './playback-output.ts'
import { spawnSync } from 'node:child_process'

type Output = Omit<Capture, 'window'> & {
  pcm: Int16Array | null
}
type Trial = Pick<LabTrial, 'seconds' | 'intent'>
export type Fixture = Trial & {
  element: {
    evaluate(fn: typeof isolatedOutput, request: Request): Promise<Capture>
  }
}

type Collect<T> = (trial: T, request: Request) => Promise<Capture>

async function collect<T extends Trial>(
  trial: T,
  role: Request['role'],
  capture: Collect<T>,
): Promise<Output> {
  const run = randomUUID()
  const { window, ...observations } = await capture(trial, {
    run,
    role,
    seconds: trial.seconds,
    intent: structuredClone(trial.intent),
  })
  const bound =
    window?.run === run &&
    window.role === role &&
    identifier(window.revision) !== null
  const requested = observations.requested ?? {
    route: null,
    file: null,
    original: '',
  }
  const effective = observations.effective ?? {
    route: null,
    file: null,
    track: null,
  }
  const unknownFile =
    role === 'control' && requested.file === null && effective.file === null
  const validFile =
    unknownFile ||
    (identifier(requested.file) !== null && identifier(effective.file) !== null)
  return {
    ...observations,
    advertised: Array.isArray(observations.advertised)
      ? observations.advertised
      : [],
    requested: {
      route: identifier(requested.route),
      file: identifier(requested.file),
      original: language(requested.original) ?? '',
    },
    effective: {
      route: identifier(effective.route),
      file: identifier(effective.file),
      track: identifier(effective.track),
    },
    decodedBytes: identifier(observations.decodedBytes),
    pcm:
      !observations.failure &&
      bound &&
      validFile &&
      identifier(requested.route) !== null &&
      identifier(effective.route) !== null &&
      window.pcm
        ? Int16Array.from(window.pcm)
        : null,
  }
}

type Speech = {
  language: string
  probability: number
  segments: number
  speechMs: number
}
type Recognize = (pcm: Int16Array) => Speech | null

function identifier(value: unknown) {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    ? value
    : null
}

function continuity(requested: number | null, effective: number | null) {
  if (requested === null || effective === null) return 'unknown'
  return requested === effective ? 'same' : 'changed'
}

function language(code: string | null) {
  return typeof code === 'string' && /^[a-z]{2,3}$/.test(code) ? code : null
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
  if (output.failure)
    return { ...evidence, verdict: 'inconclusive', reason: output.failure }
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
  permit?: ClipPermit & { home: string },
) {
  if (permit) cleanClips(permit.home)
  const report = await compare(
    trial,
    recognize,
    (input, request) => input.element.evaluate(isolatedOutput, request),
    originalOnly,
    permit,
    permit?.home,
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
  if (request.role === 'primary') cleanClips()
  const { chromiumOutput } =
    await import('../frontend/scripts/playback-chromium.ts')
  return chromiumOutput(trial, request)
}

export async function verifySpeech(
  trial: LabTrial,
  worker: SpeechWorker,
  originalOnly?: () => LabTrial | Promise<LabTrial>,
  permit?: ClipPermit,
) {
  if (process.env.NODE_ENV === 'production')
    throw new Error('production-capture-disabled')
  const report = await compare(
    trial,
    offlineWhisper(worker),
    observe,
    originalOnly,
    permit,
  )
  return { source: 'chromium' as const, ...report }
}

async function compare<T extends Trial>(
  trial: T,
  recognize: Recognize,
  capture: Collect<T>,
  originalOnly?: () => T | Promise<T>,
  permit?: ClipPermit,
  home = homedir(),
) {
  const original = language(trial.intent?.requested?.original ?? null)
  const output = await collect(trial, 'primary', capture)
  const primary = inspect(output, recognize)
  if (original && primary.route === 'same' && primary.file === 'same')
    await retainClip(home, permit, 'primary', primary.verdict, output.pcm)
  if (!original || primary.verdict !== 'inconclusive' || !originalOnly)
    return { primary, control: null }
  try {
    const control = await originalOnly()
    const sample = await collect(control, 'control', capture)
    if (sample.failure)
      return { primary, control: inspect(sample, recognize, true) }
    if (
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
    const result = inspect(sample, recognize, true)
    if (result.file !== 'changed')
      await retainClip(home, permit, 'control', result.verdict, sample.pcm)
    return { primary, control: result }
  } catch {
    // Extraction and capture errors can contain private media paths or URLs.
    return {
      primary,
      control: {
        verdict: 'inconclusive',
        reason: 'control-failed',
        speech: null,
      },
    }
  }
}

// Run only in the isolated lab, after collecting the window. The worker never
// receives the requested language, track labels or a path to the media.
type SpeechWorker = { executable: string; model: string; vadModel: string }

function offlineWhisper({
  executable,
  model,
  vadModel,
}: SpeechWorker): Recognize {
  return (pcm) => {
    const result = spawnSync(executable, [model, vadModel], {
      input: pcm,
      windowsHide: true,
      timeout: 60000,
      maxBuffer: 16384,
      encoding: 'utf8',
    })
    if (result.error || result.status !== 0) {
      console.error(
        'speech-worker',
        result.error?.name ?? result.signal ?? result.status,
      )
      return null
    }
    const line = result.stdout.trim()
    if (!/^[a-z]{2,3} (?:0(?:\.\d+)?|1) \d+ \d+$/.test(line)) {
      console.error('speech-worker', 'invalid-summary')
      return null
    }
    const [language, probability, segments, speechMs] = line.split(' ')
    return {
      language,
      probability: Number(probability),
      segments: Number(segments),
      speechMs: Number(speechMs),
    }
  }
}
