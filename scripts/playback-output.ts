// Pass to locator.evaluate in an isolated headless browser launched with
// --mute-audio. The harness owns the source, original selection and position.
// Use a fresh element for each trial: a media element can only be bound once.
export async function isolatedOutput(element: Element, seconds: number) {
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
  const startMs = Math.round(element.currentTime * 1000)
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
      timer = window.setTimeout(() => resolve('timeout'), (seconds + 5) * 1000)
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
    return { startMs, pcm: Array.from(samples) }
  } catch (error) {
    return {
      reason:
        error instanceof DOMException ? 'unsupported-media' : 'capture-failed',
    }
  } finally {
    window.clearTimeout(timer)
    element.pause()
    await context.close()
  }
}
