import { readFileSync } from 'node:fs'
import { webPlayback } from '../frontend/test/web-playback.ts'
import {
  pairedPlaybackReport,
  type PlaybackTrial,
} from './paired-playback-report.ts'
import { controlReport, inspectionControls } from './playback-controls.ts'

function replay(device: Parameters<typeof webPlayback>[0]) {
  let time = 0
  const trace = webPlayback(device, () => time)
  let callback: VideoFrameRequestCallback | undefined
  const screen = Object.assign(new EventTarget(), {
    currentTime: 0,
    paused: false,
    seeking: false,
    textTracks: [] as { language: string }[],
    requestVideoFrameCallback(frame: VideoFrameRequestCallback) {
      callback = frame
      return 1
    },
    cancelVideoFrameCallback() {
      callback = undefined
    },
  })
  function action(
    kind: Parameters<typeof trace.intent>[0],
    atMs: number,
    mediaMs: number,
    event?: string,
  ) {
    time = atMs
    const intent = trace.intent(kind, mediaMs)
    time += 5
    screen.currentTime = mediaMs / 1000
    intent.accept(screen as unknown as HTMLVideoElement, 'original', (ms) =>
      Math.round(ms / 40),
    )
    time += 15
    if (event) screen.dispatchEvent(new Event(event))
    else
      callback?.(time, {
        mediaTime: screen.currentTime,
      } as VideoFrameCallbackMetadata)
  }
  screen.textTracks.push({ language: 'pt-BR' })
  action('start', 0, 0)
  action('pause', 400, 400, 'pause')
  action('seek', 600, 800, 'seeked')
  action('resume', 800, 800)
  time = 840
  const pending = trace.intent('switch', 800)
  pending.accept(screen as unknown as HTMLVideoElement, 'original')
  const late = callback
  time += 10
  pending.cancel()
  screen.textTracks = []
  action('switch', 880, 800)
  late?.(time, { mediaTime: 0 } as VideoFrameCallbackMetadata)
  action('stop', 2000, 1920, 'emptied')
  return trace.report()
}

const devices = ['PHONE', 'ANDROID_TV', 'FIRE_TV'] as const
function android(rows: string, device: (typeof devices)[number]) {
  const lines = rows.split(/\r?\n/)
  const controls = [false, true].map((impaired) => {
    const prefix = device + ',' + impaired + ','
    const matches = lines.filter((row) => row.startsWith(prefix))
    const fields = matches[0]?.slice(prefix.length)
    if (
      matches.length !== 1 ||
      !fields ||
      !/^\d{1,5},\d{1,3},(-1|\d{1,5})$/.test(fields)
    )
      return null
    const [motionMs, drops, focus] = fields.split(',').map(Number)
    const expectedDrops = impaired ? 4 : 0
    return {
      impaired,
      motionMs,
      drops,
      expectedDrops,
      focusMs: focus === -1 ? null : focus,
      verdict:
        drops === expectedDrops &&
        focus === (device === 'PHONE' ? -1 : 32) &&
        motionMs === (device === 'PHONE' ? 380 : 412)
          ? 'passed'
          : 'failed',
    }
  })
  return {
    device,
    build: 'unit-test',
    source: 'synthetic-callbacks',
    controls,
    verdict: controls.includes(null)
      ? 'inconclusive'
      : controls.every((row) => row?.verdict === 'passed')
        ? 'passed'
        : 'failed',
  }
}

function policyControls() {
  const trial: PlaybackTrial = {
    client: 'finder',
    build: 1,
    device: 1,
    environment: 1,
    cache: 'cold',
    selection: 'control',
    mode: 'switched',
    verifiedFile: 'synthetic-only',
    positionMs: 800,
    qualityHeight: 96,
    boundary: 'intent-to-motion-with-audio',
    start: 'started',
    startupMs: 8000,
    windows: [{ observedMs: 600000, gapMs: 0, waitingMs: 5999 }],
    interventions: 1,
    observedHeight: 96,
    cpuPercent: 10,
    peakMemoryMiB: 100,
    temperatureC: 40,
  }
  const other = { ...trial, client: 'stremio-web' as const }
  return pairedPlaybackReport([
    [trial, other],
    [other, { ...trial, observedHeight: 72 }],
    [
      {
        ...trial,
        startupMs: 8001,
        windows: [{ observedMs: 600000, gapMs: 0, waitingMs: 6000 }],
      },
      other,
    ],
  ])
}

function comparisons() {
  // No verified Windows run. Keep both missing slots in each planned order.
  const pairs: [PlaybackTrial, PlaybackTrial][] = []
  for (const cache of ['cold', 'warm'] as const) {
    const finder: PlaybackTrial = {
      client: 'finder',
      build: null,
      device: 1,
      environment: 1,
      cache,
      selection: 'control',
      mode: 'direct',
      verifiedFile: null,
      positionMs: 0,
      qualityHeight: 96,
      boundary: 'unsupported',
      start: 'missing',
      startupMs: null,
      windows: [],
      interventions: null,
      observedHeight: null,
      cpuPercent: null,
      peakMemoryMiB: null,
      temperatureC: null,
    }
    for (const client of ['stremio-web', 'stremio-desktop'] as const) {
      const other = { ...finder, client }
      pairs.push([finder, other], [other, finder])
    }
  }
  return pairedPlaybackReport(pairs)
}

export function playbackLab(rows = '') {
  const clean = controlReport('clean')
  const impaired = controlReport('impaired')
  const interrupted = controlReport('interrupted')
  const detectors = [
    clean.cadence,
    clean.sync,
    clean.quality,
    clean.motion,
    clean.capture,
  ]
  const clients = [
    ['phone', 'android-permission', 'devq-redmi'],
    ['pc', 'no-capture', 'reserved-windows'],
    ['web', 'no-finder-capture', 'isolated-tab'],
    ['android-tv', 'android-permission', 'tcl-cancelled'],
    ['fire-tv', 'android-permission', '5688'],
    ['tv-browser', 'no-capture', 'receiver-trace'],
    ['cast', 'receiver-unavailable', 'receiver-trace'],
    ['stremio-desktop', 'no-capture', 'reserved-windows'],
    ['stremio-web', 'no-capture', 'reserved-windows'],
  ].map(([client, reason, followUp]) => ({
    client,
    reason,
    followUp,
    build: null,
    physical: 'unsupported',
    digital:
      reason === 'android-permission' || reason === 'receiver-unavailable'
        ? 'unsupported'
        : 'inconclusive',
    coverageMs: 0,
    overhead: 'inconclusive',
    fixedQuality: 'inconclusive',
  }))
  return {
    version: 1,
    build: 'fixture-25-v1',
    origin: 'play-intent',
    clock: 'monotonic-ms',
    clients,
    callbacks: {
      android: devices.map((device) => android(rows, device)),
      web: (['desktop', 'mobile', 'tv-web', 'chromecast'] as const).map(replay),
    },
    calibration: {
      source: 'synthetic',
      policy: policyControls(),
      inspection: inspectionControls(),
      fps: 25,
      durationMs: 2000,
      checks: detectors.length,
      falseAlarms: detectors.filter((d) => d.verdict === 'failed').length,
      clean,
      impaired,
      interrupted,
    },
    comparisons: comparisons(),
  }
}

if (import.meta.main) {
  const path = process.argv[2]
  let rows = ''
  if (path) {
    try {
      rows = readFileSync(path, 'utf8')
    } catch (error) {
      console.error(
        JSON.stringify({
          reason: 'android-input',
          code:
            error instanceof Error && 'code' in error ? error.code : 'unknown',
        }),
      )
      process.exitCode = 1
    }
  }
  console.log(JSON.stringify(playbackLab(rows), null, 2))
}
