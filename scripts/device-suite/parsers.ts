// API 25-compatible parsers for Android shell, dumpsys, and logcat outputs
// used by the Fire Stick device suite runner (#5894). Plain `node` runs files
// that import this, so only erasable TypeScript syntax is used.

export type ParsedDeviceProps = {
  readonly model: string
  readonly os: string
  readonly apiLevel: number
}

export type ScreenState = 'on' | 'off' | 'dozing' | 'unknown'

export type HdmiCecState = {
  readonly configuredOff: boolean | null
  readonly liveOff: boolean | null
  readonly off: boolean
}

export type ParsedGfxInfo = {
  readonly totalFrames: number | null
  readonly lateFrames: number | null
  readonly lateFrameRate: number | null
  /** The frames of the CSV, oldest first. The device keeps the last 120. */
  readonly frames: readonly ParsedFrame[]
}

export type ParsedFrame = {
  readonly intendedNs: number
  readonly late: boolean
  /** From the input to the drawn frame, or null if the frame took no input. */
  readonly responseMs: number | null
}

export type ParseGfxInfoOptions = {
  readonly refreshRateHz?: number
}

export type ParsedPlaybackLogs = {
  readonly playToPictureMs: number | null
  /** When the opening began: the `play_start` mark, or `step source` if the
   * player had already opened by then. */
  readonly triggerMonotonicMs: number | null
  readonly stalls: number
  readonly stallTimeMs: number
  readonly droppedFrames: number | null
  readonly seekTimesMs: readonly number[]
  /** From the `switch_start` mark to `step file_change`. Without the mark, the
   * logged duration, which counts from the picture of the file left behind. */
  readonly switchTimesMs: readonly number[]
  readonly keyResponsesMs: readonly number[]
  readonly touchResponsesMs: readonly number[]
}

export type ParsedMediaMetrics = {
  readonly playToPictureMs: number | null
  readonly renderedFrames: number | null
  readonly droppedFrames: number | null
  readonly freezeCount: number | null
  readonly freezeDurationMs: number | null
}

export type ParseMediaMetricsOptions = {
  readonly pkg?: string
  readonly triggerMonotonicMs?: number | null
}

const FRAME_BUDGET_MS = 1000 / 60

function round2(value: number): number {
  return Math.round(value * 100) / 100
}

/** Parse key=value property probe output into privacy-safe device info. */
export function parseDeviceProps(output: string): ParsedDeviceProps | null {
  const props = new Map<string, string>()
  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim()
    const eq = line.indexOf('=')
    if (eq <= 0) continue
    props.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim())
  }
  const model = props.get('model') || ''
  const release = props.get('release') || ''
  const fireos = props.get('fireos') || ''
  const sdkText = props.get('sdk') || ''
  const apiLevel = Number.parseInt(sdkText, 10)
  if (!model || !Number.isInteger(apiLevel) || apiLevel <= 0) return null
  const os = fireos
    ? `Fire OS ${fireos} (API ${apiLevel})`
    : release
      ? `Android ${release} (API ${apiLevel})`
      : `Android (API ${apiLevel})`
  return { model, os, apiLevel }
}

/** Parse screen power / wakefulness from API 25+ `dumpsys power`. */
export function parseScreenState(dumpsysPower: string): ScreenState {
  const display = /Display Power:\s*state=([A-Z_]+)/i.exec(dumpsysPower)?.[1]
  if (display) {
    const upper = display.toUpperCase()
    if (upper === 'ON') return 'on'
    if (upper === 'OFF') return 'off'
    if (upper === 'DOZE' || upper === 'DOZE_SUSPEND') return 'dozing'
  }
  const wake = /mWakefulness=([A-Za-z]+)/i.exec(dumpsysPower)?.[1]
  if (wake) {
    const lower = wake.toLowerCase()
    if (lower === 'awake') return 'on'
    if (lower === 'asleep') return 'off'
    if (lower === 'dozing' || lower === 'dreaming') return 'dozing'
  }
  return 'unknown'
}

/** Parse HDMI-CEC isolation state from `settings get global hdmi_control_enabled`
 * and optional `dumpsys hdmi_control`. Both configured and live must be off
 * when live evidence is present. */
export function parseHdmiCecState(
  settingOutput: string,
  dumpsysHdmi = '',
): HdmiCecState {
  const trimmed = settingOutput.trim()
  const configuredOff = trimmed === '0' ? true : trimmed === '1' ? false : null
  const liveMatch = /mHdmiControlEnabled\s*:\s*(true|false)/i.exec(dumpsysHdmi)
  const liveOff = liveMatch ? liveMatch[1]!.toLowerCase() === 'false' : null
  const off = configuredOff === true && liveOff !== false
  return { configuredOff, liveOff, off }
}

function parseHumanSizeMiB(token: string): number | null {
  const match = /^(\d+(?:\.\d+)?)([KMGT])?$/i.exec(token.trim())
  if (!match) return null
  const value = Number.parseFloat(match[1]!)
  if (!Number.isFinite(value) || value < 0) return null
  const unit = (match[2] ?? '').toUpperCase()
  if (unit === 'T') return round2(value * 1024 * 1024)
  if (unit === 'G') return round2(value * 1024)
  if (unit === 'M') return round2(value)
  if (unit === 'K') return round2(value / 1024)
  return round2(value / (1024 * 1024))
}

/** Parse free MiB on `/data` from either API 25 human-readable `df /data`
 * (`Size Used Free Blksize`) or POSIX 1K-block `df` output. */
export function parseStorageFreeMiB(dfOutput: string): number | null {
  const lines = dfOutput
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  if (lines.length < 2) return null
  const header = lines[0]!
  const dataLine =
    lines.slice(1).find((line) => line.includes('/data')) ?? lines[1]!
  const cols = dataLine.split(/\s+/)
  if (/1K-blocks/i.test(header) || /Available/i.test(header)) {
    const availKb = Number.parseInt(cols[3] ?? '', 10)
    if (!Number.isFinite(availKb) || availKb < 0) return null
    return round2(availKb / 1024)
  }
  if (/Free/i.test(header) && cols.length >= 4) {
    return parseHumanSizeMiB(cols[3]!)
  }
  return null
}

/** No device at work in a room is this cold. `firestick2`, which has no
 * battery, answers 2.5 (#5895). */
const COLDEST_C = 10

/** Parse Celsius temperature from thermal zone sysfs output or `dumpsys battery`.
 * Returns `null` rather than faking `0` when no valid sensor reading exists. */
export function parseTemperatureC(
  thermalOutput: string,
  batteryOutput = '',
): number | null {
  for (const line of thermalOutput.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!/^-?\d+$/.test(trimmed)) continue
    const raw = Number.parseInt(trimmed, 10)
    if (raw === 0) continue
    const celsius = Math.abs(raw) >= 1000 ? raw / 1000 : raw
    if (celsius >= COLDEST_C && celsius <= 150) return round2(celsius)
  }
  const battery = /temperature:\s*(-?\d+)/i.exec(batteryOutput)?.[1]
  if (battery) {
    const tenths = Number.parseInt(battery, 10)
    const celsius = tenths / 10
    if (celsius >= COLDEST_C && celsius <= 150) return round2(celsius)
  }
  return null
}

/** Parse launch duration in ms from `am start -W` output. */
export function parseLaunchTimeMs(amStartOutput: string): number | null {
  const total = /^\s*TotalTime:\s*(\d+)/m.exec(amStartOutput)?.[1]
  if (total) return Number.parseInt(total, 10)
  const wait = /^\s*WaitTime:\s*(\d+)/m.exec(amStartOutput)?.[1]
  if (wait) return Number.parseInt(wait, 10)
  return null
}

/** A frame with no input has 0 in `NewestInputEvent`, or in the `InputEventId`
 * that replaced it in Android 12. That id is negative for the events of `input`.
 * `HandleInputStart` tells nothing: every frame has it. */
function tookInput(readNs: (name: string) => number): boolean {
  return ['InputEventId', 'NewestInputEvent'].some((name) => {
    const value = readNs(name)
    return Number.isFinite(value) && value !== 0
  })
}

/** Totals over `frames`, which may come from several reads. */
export function countFrames(frames: readonly ParsedFrame[]) {
  const lateFrames = frames.filter((frame) => frame.late).length
  return {
    totalFrames: frames.length,
    lateFrames,
    lateFrameRate: round2((lateFrames / frames.length) * 100),
  }
}

/** Parse `dumpsys gfxinfo <pkg> framestats` (API 23+ / API 25 compatible),
 * falling back to summary totals if CSV frame rows are absent. */
export function parseGfxInfo(
  output: string,
  options: ParseGfxInfoOptions = {},
): ParsedGfxInfo {
  const frameBudgetMs =
    options.refreshRateHz && options.refreshRateHz > 0
      ? 1000 / options.refreshRateHz
      : FRAME_BUDGET_MS
  let columns: string[] | undefined
  const frames: ParsedFrame[] = []

  for (const raw of output.split(/\r?\n/)) {
    const line = raw.trim()
    if (line.startsWith('Flags,')) {
      columns = line.split(',')
      continue
    }
    if (line.startsWith('---PROFILEDATA---')) {
      columns = undefined
      continue
    }
    if (!columns || !/^\d+,/.test(line)) continue
    const values = line.split(',')
    const readNs = (name: string) => {
      const idx = columns!.indexOf(name)
      if (idx < 0) return NaN
      return Number(values[idx] ?? NaN)
    }
    const flags = readNs('Flags')
    const intended = readNs('IntendedVsync')
    const completed = readNs('FrameCompleted')
    const syncStart = readNs('SyncStart')
    // Since Android 12 a frame has its own deadline, more than one refresh
    // after it began: over one refresh, 98% of the phone's were late (#5895).
    const deadline = readNs('FrameDeadline')
    if (
      !Number.isFinite(flags) ||
      !Number.isFinite(intended) ||
      !Number.isFinite(completed) ||
      completed < intended ||
      (Number.isFinite(syncStart) && completed < syncStart)
    ) {
      continue
    }
    if (flags !== 0) continue
    frames.push({
      intendedNs: intended,
      late:
        deadline > intended
          ? completed > deadline
          : (completed - intended) / 1e6 > frameBudgetMs,
      responseMs: tookInput(readNs)
        ? round2((completed - intended) / 1e6)
        : null,
    })
  }

  if (frames.length > 0) return { ...countFrames(frames), frames }

  const totalMatch = /Total frames rendered:\s*(\d+)/i.exec(output)?.[1]
  const jankyMatch = /Janky frames:\s*(\d+)\s*\(([\d.]+)%\)/i.exec(output)
  const totalFrames = totalMatch ? Number.parseInt(totalMatch, 10) : null
  const lateFrames = jankyMatch?.[1] ? Number.parseInt(jankyMatch[1], 10) : null
  const lateFrameRate = jankyMatch?.[2]
    ? round2(Number.parseFloat(jankyMatch[2]))
    : totalFrames && totalFrames > 0 && lateFrames !== null
      ? round2((lateFrames / totalFrames) * 100)
      : null
  return {
    totalFrames,
    lateFrames,
    lateFrameRate,
    frames: [],
  }
}

/** Parse TOTAL PSS in MiB from `dumpsys meminfo <pkg>` (API 25+ formats). */
export function parseMemInfoMiB(dumpsysMeminfo: string): number | null {
  const summaryTotal = /^\s*TOTAL:\s*(\d+)/m.exec(dumpsysMeminfo)?.[1]
  if (summaryTotal) {
    return round2(Number.parseInt(summaryTotal, 10) / 1024)
  }
  const tableTotal = /^\s*TOTAL\s+(\d+)\b/m.exec(dumpsysMeminfo)?.[1]
  if (tableTotal) {
    return round2(Number.parseInt(tableTotal, 10) / 1024)
  }
  return null
}

function parseThreadtimeMs(line: string): number | null {
  const match = /^\d{2}-\d{2}\s+(\d{2}):(\d{2}):(\d{2})\.(\d{3})\b/.exec(line)
  if (!match) return null
  const hours = Number.parseInt(match[1]!, 10)
  const minutes = Number.parseInt(match[2]!, 10)
  const seconds = Number.parseInt(match[3]!, 10)
  const millis = Number.parseInt(match[4]!, 10)
  return ((hours * 60 + minutes) * 60 + seconds) * 1000 + millis
}

function parseMonotonicMs(line: string): number | null {
  const match = /^\s*(\d+)\.(\d{3,6})\s+\d+\s+\d+\s+[VDIWEFS]\b/.exec(line)
  if (!match) return null
  const seconds = Number.parseInt(match[1]!, 10)
  const fracMs = Number.parseFloat(`0.${match[2]!}`) * 1000
  return round2(seconds * 1000 + fracMs)
}

function readMetricInt(line: string, pattern: RegExp): number | null {
  const match = pattern.exec(line)
  if (!match?.[1]) return null
  const value = Number.parseInt(match[1], 10)
  return Number.isFinite(value) && value >= 0 ? value : null
}

/** Parse `dumpsys media.metrics` video codec records for first-frame render
 * time (aligned to `logcat -v monotonic` via `triggerMonotonicMs`), frame
 * counts, and freeze/stall stats. */
export function parseMediaMetrics(
  output: string,
  options: ParseMediaMetricsOptions = {},
): ParsedMediaMetrics {
  const rawLines = output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const pkg = options.pkg?.trim()
  const lines =
    pkg && rawLines.some((line) => line.includes(pkg))
      ? rawLines.filter((line) => line.includes(pkg))
      : rawLines

  let best: ParsedMediaMetrics = {
    playToPictureMs: null,
    renderedFrames: null,
    droppedFrames: null,
    freezeCount: null,
    freezeDurationMs: null,
  }

  for (const line of lines) {
    const firstRenderUs = readMetricInt(
      line,
      /(?:^|[\s[,;])(?:[a-z0-9_.-]*?)first-render-time-us\s*[:=]\s*(\d+)/i,
    )
    if (
      firstRenderUs === null &&
      /(?:^|[\s[,;])(?:[a-z0-9_.-]*?)(?:mode\s*[:=]\s*audio|mime\s*[:=]\s*audio\/)/i.test(
        line,
      )
    ) {
      continue
    }

    const renderedFrames = readMetricInt(
      line,
      /(?:^|[\s[,;])(?:[a-z0-9_.-]*?)(?:frames?-(?:rendered|released)|video-render-frame-count|(?:rendered|released)-frames?)\s*[:=]\s*(\d+)/i,
    )
    const droppedFrames = readMetricInt(
      line,
      /(?:^|[\s[,;])(?:[a-z0-9_.-]*?)(?:frames?-dropped|video-drop-frame-count|dropped?-frame-count|dropped-frames?)\s*[:=]\s*(\d+)/i,
    )
    const freezeCount = readMetricInt(
      line,
      /(?:^|[\s[,;])(?:[a-z0-9_.-]*?)(?:video-)?freeze[.-]?count\s*[:=]\s*(\d+)/i,
    )
    const freezeTotalMs = readMetricInt(
      line,
      /(?:^|[\s[,;])(?:[a-z0-9_.-]*?)(?:video-)?freeze[.-]?total[.-]?duration[.-]?ms\s*[:=]\s*(\d+)/i,
    )
    const freezeMaxMs = readMetricInt(
      line,
      /(?:^|[\s[,;])(?:[a-z0-9_.-]*?)(?:video-)?freeze[.-]?(?:max[.-]?)?duration[.-]?ms\s*[:=]\s*(\d+)/i,
    )
    const freezeDurationMs = freezeTotalMs ?? freezeMaxMs

    if (
      firstRenderUs === null &&
      renderedFrames === null &&
      droppedFrames === null &&
      freezeCount === null &&
      freezeDurationMs === null
    ) {
      continue
    }

    let playToPictureMs: number | null = null
    if (
      firstRenderUs !== null &&
      firstRenderUs > 0 &&
      typeof options.triggerMonotonicMs === 'number'
    ) {
      const deltaMs = round2(firstRenderUs / 1000 - options.triggerMonotonicMs)
      if (deltaMs < 0) continue
      playToPictureMs = deltaMs
    }

    best = {
      playToPictureMs,
      renderedFrames,
      droppedFrames,
      freezeCount,
      freezeDurationMs,
    }
  }

  return best
}

/** Parse Finder logcat lines (`FinderOpening`, `SUITE_MARK`, `RingTiming`,
 * `TouchTiming`, Media3/ExoPlayer dropped frames) in either `threadtime` or
 * `monotonic` format into flow metrics. */
export function parsePlaybackLogs(
  logcatOutput: string,
  extraDumpsys = '',
): ParsedPlaybackLogs {
  let playStartAt: number | null = null
  let sourceStartAt: number | null = null
  let sourceMonotonicMs: number | null = null
  let openedBeforeMark = false
  let switchMarked = false
  let switchStartAt: number | null = null
  let triggerMonotonicMs: number | null = null
  let playToPictureMs: number | null = null
  let stalls = 0
  let stallStartAt: number | null = null
  let stallTimeMs = 0
  let droppedFrames: number | null = null
  const seekTimesMs: number[] = []
  const switchTimesMs: number[] = []
  const ringKeyDown = new Map<number, number>()
  const keyResponsesMs: number[] = []
  const touchDown = new Map<number, number>()
  const touchResponsesMs: number[] = []

  const combined = extraDumpsys
    ? `${logcatOutput}\n${extraDumpsys}`
    : logcatOutput

  for (const raw of combined.split(/\r?\n/)) {
    const line = raw.trim()
    if (!line) continue
    const monotonicTs = parseMonotonicMs(line)
    const ts = monotonicTs ?? parseThreadtimeMs(line)

    const ringKey = /RingTiming:\s*key\s+(\d+)\s+(\d+)\s+\d+/.exec(line)
    if (ringKey) {
      ringKeyDown.set(Number(ringKey[1]), Number(ringKey[2]))
      continue
    }
    const ringDraw = /RingTiming:\s*draw\s+(\d+)\s+(\d+)\s+\d+/.exec(line)
    if (ringDraw) {
      const id = Number(ringDraw[1])
      const downNs = ringKeyDown.get(id)
      const drawNs = Number(ringDraw[2])
      if (downNs !== undefined && drawNs >= downNs) {
        keyResponsesMs.push(round2((drawNs - downNs) / 1e6))
      }
      continue
    }

    const touchDownMatch = /TouchTiming:\s*down\s+(\d+)\s+(\d+)\b/.exec(line)
    if (touchDownMatch) {
      touchDown.set(Number(touchDownMatch[1]), Number(touchDownMatch[2]))
      continue
    }
    const touchDrawMatch = /TouchTiming:\s*draw\s+(\d+)\s+(\d+)\b/.exec(line)
    if (touchDrawMatch) {
      const id = Number(touchDrawMatch[1])
      const downNs = touchDown.get(id)
      const drawNs = Number(touchDrawMatch[2])
      if (downNs !== undefined && drawNs >= downNs) {
        touchResponsesMs.push(round2((drawNs - downNs) / 1e6))
      }
      continue
    }

    if (/SUITE_MARK:\s*play_start\b/i.test(line)) {
      if (sourceStartAt !== null) {
        // The player opened on the key before the mark, as it does for a film
        // with watch progress: the opening began at `step source`.
        playStartAt = sourceStartAt
        triggerMonotonicMs = sourceMonotonicMs
        openedBeforeMark = playToPictureMs !== null
        continue
      }
      if (monotonicTs !== null) triggerMonotonicMs = monotonicTs
      if (ts !== null) playStartAt = ts
      continue
    }

    if (/SUITE_MARK:\s*switch_start\b/i.test(line)) {
      switchMarked = true
      switchStartAt = ts
      switchTimesMs.length = 0
      continue
    }

    if (/FinderOpening:.*step\s+play,\s*started/i.test(line)) {
      if (ts !== null && playStartAt === null) playStartAt = ts
      continue
    }

    if (/FinderOpening:.*step\s+source\b/i.test(line)) {
      if (ts !== null && sourceStartAt === null) {
        sourceStartAt = ts
        sourceMonotonicMs = monotonicTs
      }
      continue
    }

    const openedWithDuration =
      /FinderOpening:.*step\s+link,\s*opened(?:.*duration\s+(\d+))?/i.exec(line)
    if (openedWithDuration) {
      if (openedBeforeMark) continue
      if (openedWithDuration[1]) {
        playToPictureMs = Number.parseInt(openedWithDuration[1], 10)
      } else if (ts !== null) {
        const startAt = playStartAt ?? sourceStartAt
        if (startAt !== null && ts >= startAt) {
          playToPictureMs = round2(ts - startAt)
        }
      }
      continue
    }

    if (
      /FinderOpening:.*step\s+media,\s*stalled/i.test(line) ||
      /\bmedia_stalled\b/i.test(line)
    ) {
      stalls++
      if (ts !== null && stallStartAt === null) stallStartAt = ts
      continue
    }
    if (/FinderOpening:.*step\s+recovery,\s*playing/i.test(line)) {
      if (ts !== null && stallStartAt !== null && ts >= stallStartAt) {
        stallTimeMs += ts - stallStartAt
      }
      stallStartAt = null
      continue
    }

    const seekLanded =
      /FinderOpening:.*step\s+seek,\s*landed.*duration\s+(\d+)/i.exec(line)
    if (seekLanded?.[1]) {
      seekTimesMs.push(Number.parseInt(seekLanded[1], 10))
      continue
    }

    const fileChange =
      /FinderOpening:.*step\s+file_change,(?:.*duration\s+(\d+))?/i.exec(line)
    if (fileChange) {
      if (switchMarked) {
        // Only the first change after the mark is the switch that was asked for.
        if (switchStartAt !== null && ts !== null && ts >= switchStartAt) {
          switchTimesMs.push(round2(ts - switchStartAt))
          switchStartAt = null
        }
      } else if (fileChange[1]) {
        switchTimesMs.push(Number.parseInt(fileChange[1], 10))
      }
      continue
    }

    const dropped =
      /(?:droppedFrames\s*=\s*|Dropped(?:\s+video)?\s+frames\s*:\s*)(\d+)/i.exec(
        line,
      )
    if (dropped?.[1]) {
      const count = Number.parseInt(dropped[1], 10)
      droppedFrames = (droppedFrames ?? 0) + count
    }
  }

  return {
    playToPictureMs,
    triggerMonotonicMs,
    stalls,
    stallTimeMs,
    droppedFrames,
    seekTimesMs,
    switchTimesMs,
    keyResponsesMs,
    touchResponsesMs,
  }
}

// The shell mark bounds the slot. Only elapsedRealtime readings inside the
// app contribute to the interval, even when logcat delivers callbacks late.
export function watchTimes(log: string) {
  const slots = log.split(/SUITE_MARK\s*:\s*play_start\b/)
  const lines = slots.length === 2 ? (slots[1] ?? '') : ''
  const intents = new Set(
    Array.from(
      lines.matchAll(/FinderLab\s*:\s*watch (\d+)\s*$/gm),
      (match) => match[1],
    ),
  )
  const watch = intents.size === 1 ? [...intents][0] : undefined
  const samples = new Map<string, number | null>()
  for (const [, event, id, value] of lines.matchAll(
    /FinderLab\s*:\s*(ready|moving|frame) (\d+) (\d+)\s*$/gm,
  )) {
    if (!watch || id !== watch || !event) continue
    const duration = Number(value)
    const previous = samples.get(event)
    // Identical repeats are harmless. Conflicting first callbacks cannot
    // be resolved from the order of delivery.
    samples.set(
      event,
      Number.isSafeInteger(duration) &&
        (previous === undefined || previous === duration)
        ? duration
        : null,
    )
  }
  return {
    frame: samples.get('frame') ?? null,
    ready: samples.get('ready') ?? null,
    moving: samples.get('moving') ?? null,
  }
}
