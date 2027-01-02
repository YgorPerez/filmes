// The same closed vocabulary at the disk and network boundaries.
import {
  PLAYBACK_MODES,
  PLAY_ROUTES,
  PLAY_SIGNALS,
  START_FAILURES,
  START_SAMPLES,
  START_STAGES,
  START_TRIGGERS,
  type CastStart,
  type StartEvent,
  type StartReport,
} from './playback-start.ts'

export const MOST_TOLD = 400
export const FURTHEST = 1e15

type Fields = Record<string, unknown>
type Check = (value: unknown) => boolean

const isFields = (value: unknown): value is Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isTime: Check = (value) =>
  typeof value === 'number' && Math.abs(value) <= FURTHEST
const isFlag: Check = (value) => typeof value === 'boolean'
const oneOf =
  (list: readonly string[]): Check =>
  (value) =>
    typeof value === 'string' && list.includes(value)

/** Whether `value` has all of `checks`, maybe some of `optional`, and nothing
 * else. */
const has = (
  value: unknown,
  checks: Readonly<Record<string, Check>>,
  optional: Readonly<Record<string, Check>> = {},
): value is Fields =>
  isFields(value) &&
  Object.entries(checks).every(([name, check]) => check(value[name])) &&
  Object.entries(value).every(([name, said]) =>
    Object.prototype.hasOwnProperty.call(checks, name)
      ? true
      : Object.prototype.hasOwnProperty.call(optional, name) &&
        optional[name]!(said),
  )

const listOf =
  (check: Check): Check =>
  (value) =>
    Array.isArray(value) && value.length <= MOST_TOLD && value.every(check)

/** What each event says besides its type and when. */
const EVENTS: Readonly<
  Record<StartEvent['type'], Readonly<Record<string, Check>>>
> = {
  started: { trigger: oneOf(START_TRIGGERS) },
  stage: { stage: oneOf(START_STAGES), from: isTime },
  firstByte: {},
  decoderReady: {},
  retry: {},
  picture: { moving: isFlag },
  sound: { state: oneOf(['playing', 'stopped', 'none', 'unknown']) },
  pause: {},
  seek: {},
  change: {},
  left: {},
  ended: {},
  failed: { why: oneOf(START_FAILURES) },
  lost: {},
  seen: {},
}
const isType = oneOf(Object.keys(EVENTS))
const isEvent: Check = (value) =>
  isFields(value) &&
  isType(value.type) &&
  has(value, {
    type: isType,
    at: isTime,
    ...EVENTS[value.type as StartEvent['type']],
  })

const events = listOf(isEvent)
const got = listOf((value) => has(value, { sent: isTime, received: isTime }))
const doubtMs: Check = (value) =>
  value === null || (isTime(value) && (value as number) >= 0)
const HALVES: Readonly<Record<keyof CastStart, Check>> = {
  sender: (value) => has(value, { events }, { got, doubtMs }),
  receiver: (value) => has(value, { events }, { got }),
}

const integer =
  (min: number, max: number): Check =>
  (value) =>
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= min &&
    value <= max
const elapsed = integer(0, 7 * 86400000)
const localFile = integer(1, 65535)
const nullable =
  (check: Check): Check =>
  (value) =>
    value === null || check(value)
const conditions = {
  type: oneOf(['conditions']),
  at: elapsed,
  bytesPerSecond: nullable(integer(0, 10_000_000_000)),
  reserveMs: nullable(elapsed),
  audioAdvancing: nullable(isFlag),
  videoAdvancing: nullable(isFlag),
  subtitles: nullable(isFlag),
}
const isDay: Check = (value) =>
  typeof value === 'string' &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString().slice(0, 10) === value
const isTimeline: Check = (value) =>
  has(value, {
    day: isDay,
    entries: (entries) => {
      if (!Array.isArray(entries) || !entries.length || entries.length > 180)
        return false
      let previous = 0
      for (const entry of entries) {
        if (!isFields(entry)) return false
        const { order, ...event } = entry
        if (
          typeof order !== 'number' ||
          !integer(1, 10000000)(order) ||
          order <= previous ||
          (order !== previous + 1 && event.type !== 'gap') ||
          !elapsed(event.at)
        )
          return false
        previous = order
        if (isEvent(event)) {
          if (
            event.type === 'stage' &&
            (!elapsed(event.from) || Number(event.from) > Number(event.at))
          )
            return false
        } else if (
          !has(event, conditions) &&
          !has(event, { type: oneOf(PLAY_SIGNALS), at: elapsed }) &&
          !has(event, {
            type: oneOf(['requested', 'effective', 'candidate']),
            file: localFile,
            route: oneOf(PLAY_ROUTES),
            at: elapsed,
          })
        )
          return false
      }
      return true
    },
  })

const HEAD = {
  id: (value: unknown) =>
    typeof value === 'string' && /^[\w-]{16,64}$/.test(value),
  sample: oneOf(START_SAMPLES),
}
/** The largest `versionCode` Android takes. */
export const isVersion = integer(1, 2_100_000_000)
const OPTIONAL = { timeline: isTimeline, version: isVersion }
const isSide = oneOf(Object.keys(HALVES))
const isWhole: Check = (value) =>
  has(
    value,
    {
      ...HEAD,
      mode: (mode) => mode !== 'cast' && oneOf(PLAYBACK_MODES)(mode),
      events,
    },
    OPTIONAL,
  )
const isHalf: Check = (value) =>
  isFields(value) &&
  isSide(value.from) &&
  has(
    value,
    {
      ...HEAD,
      mode: (mode) => mode === 'cast',
      from: isSide,
      half: HALVES[value.from as keyof CastStart],
    },
    OPTIONAL,
  )
export const isPlaybackCode = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^(?:[a-f0-9]{32}|[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12})$/.test(value)

/** A report with every field it should have and no other: none could say who,
 * what or where. */
export const isReport = (value: unknown): value is StartReport =>
  (isWhole(value) || isHalf(value)) &&
  isFields(value) &&
  (!value.timeline || isPlaybackCode(value.id))

export const isStartBody = (body: unknown): body is { start: StartReport } =>
  has(body, { start: isReport })

/** The app's next opening says that the play `id` was cut off (#6308). Apart from
 * the reports, so that a server that does not know it refuses none of them. */
export const isCutBody = (body: unknown): body is { cut: { id: string } } =>
  has(body, { cut: (cut) => has(cut, { id: isPlaybackCode }) })
