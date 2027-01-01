type Path = { route: number | null; file: number | null }
export type Observations = {
  advertised: (string | null)[]
  requested: Path & { original: string }
  effective: Path & { track: number | null }
  decodedBytes: number | null
}

export type Request = {
  intent?: Pick<Observations, 'requested' | 'advertised'>
  run: string
  role: 'primary' | 'control'
  seconds: number
}
export type Capture = Observations & {
  failure?:
    | 'binding-failed'
    | 'preparation-failed'
    | 'locator-failed'
    | 'capture-failed'
  startMs: number
  window: {
    revision: number | null
    role: Request['role']
    run: string
    pcm: number[] | null
  }
}

// The isolated player installs one live record per element before playback.
// Replace it on every new play. Increment revision even for a switch back.
type Playback = Observations & {
  element: HTMLMediaElement
  role: Request['role']
  revision: number
  used?: boolean
}

export async function isolatedOutput(
  element: Element,
  request: Request,
): Promise<Capture> {
  const media = element as HTMLMediaElement & { labPlayback?: Playback }
  const state = media.labPlayback
  const intent = request.intent
  const expected = intent?.requested
  function validId(value: number | null) {
    return value !== null && Number.isSafeInteger(value) && value >= 0
  }
  function matches(
    actual: Observations['requested'],
    target: Observations['requested'],
  ) {
    return (
      actual?.route === target.route &&
      actual.file === target.file &&
      actual.original === target.original
    )
  }
  if (
    !state ||
    state.element !== media ||
    state.role !== request.role ||
    state.used ||
    !validId(state.revision) ||
    !state.requested ||
    !validId(state.requested.route) ||
    !(
      validId(state.requested.file) ||
      (request.role === 'control' && state.requested.file === null)
    ) ||
    typeof state.requested.original !== 'string' ||
    !/^[a-z]{2,3}$/.test(state.requested.original) ||
    (expected
      ? !matches(state.requested, expected)
      : request.role === 'primary' || intent !== undefined)
  ) {
    return {
      failure: 'binding-failed',
      advertised: intent?.advertised ?? [],
      requested: expected ?? { route: null, file: null, original: '' },
      effective: { route: null, file: null, track: null },
      decodedBytes: null,
      startMs: 0,
      window: {
        revision: null,
        run: request.run,
        role: request.role,
        pcm: null,
      },
    }
  }
  state.used = true
  const { role, revision } = state
  const requested = { ...state.requested }
  const advertised = Array.isArray(state.advertised)
    ? [...state.advertised]
    : []
  const startMs = Math.round(media.currentTime * 1000)
  const result = await capture(media, request.seconds)
  const continuous =
    state === media.labPlayback &&
    state.element === media &&
    state.revision === revision &&
    matches(state.requested, requested) &&
    state.role === role
  if ('reason' in result) console.error(result.reason)
  return {
    ...(!continuous && { failure: 'binding-failed' as const }),
    requested,
    advertised,
    effective: { ...state.effective },
    decodedBytes: state.decodedBytes,
    startMs,
    window: {
      revision: continuous ? revision : null,
      run: request.run,
      role,
      pcm: continuous && 'pcm' in result ? result.pcm : null,
    },
  }
  // Evaluate only in an isolated headless browser launched with
  // --mute-audio. The harness owns the source, original selection and position.
  // Use a fresh element for each trial: a media element can only be bound once.
  async function capture(
    element: Element,
    seconds: number,
  ): Promise<{ reason: string } | { pcm: number[] }> {
    if (
      !(element instanceof HTMLMediaElement) ||
      !element.paused ||
      !Number.isInteger(seconds) ||
      seconds < 1 ||
      seconds > 30
    ) {
      return { reason: 'invalid-trial' } as const
    }
    let context: AudioContext
    try {
      context = new AudioContext({ sampleRate: 16000 })
    } catch (error) {
      return {
        reason:
          error instanceof DOMException
            ? 'unsupported-context'
            : 'context-failed',
      }
    }

    const samples = new Int16Array(seconds * context.sampleRate)
    const sourceUrl = element.currentSrc
    let position = 0
    let timer: number | undefined
    try {
      const source = context.createMediaElementSource(element)
      const gain = context.createGain()
      gain.gain.value = 0
      // A local page may have no secure context for audio worklets. This
      // callback copies only the mono input and never writes to the output.
      const tap = context.createScriptProcessor(2048, 1, 1)
      source.connect(tap).connect(gain).connect(context.destination)
      const end = new Promise<string>((resolve) => {
        timer = window.setTimeout(
          () => resolve('timeout'),
          (seconds + 5) * 1000,
        )
        tap.onaudioprocess = (event) => {
          if (
            element.currentSrc !== sourceUrl ||
            element.seeking ||
            element.ended
          ) {
            resolve('source-interrupted')
            return
          }
          const block = event.inputBuffer.getChannelData(0)
          for (const value of block) {
            samples[position++] = Math.max(
              -32768,
              Math.min(32767, Math.round(value * 32768)),
            )
            if (position === samples.length) {
              resolve('complete')
              break
            }
          }
        }
      })
      const reason = await Promise.race([
        Promise.all([context.resume(), element.play()]).then(() => end),
        end,
      ])
      if (reason !== 'complete') return { reason }
      return { pcm: Array.from(samples) }
    } catch (error) {
      return {
        reason:
          error instanceof DOMException
            ? 'unsupported-media'
            : 'capture-failed',
      }
    } finally {
      window.clearTimeout(timer)
      element.pause()
      await context.close()
    }
  }
}
