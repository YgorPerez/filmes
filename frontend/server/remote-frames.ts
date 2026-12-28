import {
  RECEIVER_ACCEPTS,
  type RemoteInput,
  type RemoteKey,
  type TitleAnswer,
  type TvAccepts,
  type TvScreen,
} from '@filmes/finder/live'

// What the remote for all of Finder says to the TV and hears back (#3036).
// Both come from a device, so only the known fields go through. A text can be
// a PIN: nothing here may log a frame or put one in an error.

type Frame = Record<string, unknown>

const KEYS: Record<RemoteKey, true> = {
  up: true,
  down: true,
  left: true,
  right: true,
  ok: true,
  back: true,
  home: true,
}
const isKey = (key: unknown): key is RemoteKey =>
  typeof key === 'string' && Object.hasOwn(KEYS, key)
/** What a field of the TV takes at most. */
const TEXT_LIMIT = 500
/** The words of a name beside a choice. */
const OFFER_LIMIT = 60

function keyInput({ key, action }: Frame): RemoteInput | undefined {
  if (isKey(key) && (action === 'down' || action === 'up'))
    return { type: 'key', key, action }
}
function volumeInput({ do: change }: Frame): RemoteInput | undefined {
  if (change === 'up' || change === 'down' || change === 'mute')
    return { type: 'volume', do: change }
}
function textInput({ value }: Frame): RemoteInput | undefined {
  if (typeof value === 'string' && value.length <= TEXT_LIMIT)
    return { type: 'text', value }
}
function chooseInput({ value }: Frame): RemoteInput | undefined {
  if (typeof value === 'string' && value.length <= OFFER_LIMIT)
    return { type: 'choose', value }
}
const inputs = new Map<unknown, (m: Frame) => RemoteInput | undefined>([
  ['key', keyInput],
  ['volume', volumeInput],
  ['text', textInput],
  ['submit', () => ({ type: 'submit' })],
  ['choose', chooseInput],
])

export const isInput = (m: Frame) => inputs.has(m.type)
/** The frame as the TV gets it; none when it says nothing the remote does. */
export const remoteInput = (m: Frame) => inputs.get(m.type)?.(m)

const ANSWERS: Record<TitleAnswer, true> = {
  opening: true,
  asking: true,
  waiting: true,
  nobody: true,
  busy: true,
  declined: true,
}
export const isTitleAnswer = (answer: unknown): answer is TitleAnswer =>
  typeof answer === 'string' && Object.hasOwn(ANSWERS, answer)

/** What a TV says it takes beyond the first remote; none from one before it. */
export function tvAccepts(value: unknown): TvAccepts[] | undefined {
  if (Array.isArray(value))
    return RECEIVER_ACCEPTS.filter((a) => value.includes(a))
}

/** The marks of where a TV is on its network (#4924), never an address. */
export function tvMarks(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return
  const marks = value.filter(
    (mark): mark is string =>
      typeof mark === 'string' && /^[0-9a-f]{16}$/.test(mark),
  )
  return marks.length ? marks.slice(0, 8) : undefined
}

const record = (value: unknown) =>
  typeof value === 'object' && value !== null ? (value as Frame) : undefined
const level = (value: unknown) =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0

function field(value: unknown): TvScreen['field'] {
  const f = record(value)
  if (typeof f?.label !== 'string') return
  return {
    secret: f.secret === true,
    numeric: f.numeric === true,
    label: f.label.slice(0, 80),
  }
}
function volume(value: unknown): TvScreen['volume'] {
  const v = record(value)
  if (!v || !level(v.level) || !level(v.max)) return
  return {
    fixed: v.fixed === true,
    level: Number(v.level),
    max: Number(v.max),
    muted: v.muted === true,
    ...(v.unconfirmed === true && { unconfirmed: true }),
  }
}
/** Where the TV says it is, without anything else it says. */
export function tvScreen(m: Frame): TvScreen | undefined {
  if (m.at !== 'app' && m.at !== 'player') return
  return {
    type: 'screen',
    at: m.at,
    field: field(m.field),
    volume: volume(m.volume),
  }
}

/** The names beside a list of choices, when every one is a name. */
export const choiceNames = (value: unknown) =>
  Array.isArray(value) && value.every((name) => typeof name === 'string')
    ? value.slice(0, 64).map((name) => name.slice(0, OFFER_LIMIT))
    : undefined
