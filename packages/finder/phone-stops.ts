// Why a comparison on the phone stopped, whose fault it is and what to do next
// (#6348). phone-latency-run.ts writes a reason at the start of its error,
// phone-compare-record.ts keeps it, and the verdict and the queue's request
// read it here. Only the reason and a code leave the machine: the text of an
// error can have a path or a title in it.
import type { Arm } from './phone-compare.ts'

/** What each reason says. `ofBuild`: the build did it, so in B it is a result
 * and not a reason to run again. */
const REASONS = {
  'page-not-open': { says: 'a page did not open', ofBuild: true },
  'wrong-page': { says: 'the route ended on another page', ofBuild: true },
  'app-died': {
    says: 'the app stopped in the middle of its route and did not answer a command',
    ofBuild: true,
  },
  'error-page': { says: 'the server did not give a page', ofBuild: false },
  'app-behind': {
    says: 'another app or window was in front, or not the page to begin from',
    ofBuild: false,
  },
  'screen-unread': { says: 'the screen could not be read', ofBuild: false },
  'recording-cut': {
    says: 'the recording did not reach the end of the route',
    ofBuild: false,
  },
  'server-down': {
    says: 'the lab server stopped answering',
    ofBuild: false,
  },
  'video-unreadable': { says: 'the video could not be read', ofBuild: false },
  'video-short': {
    says: 'the video does not have every command',
    ofBuild: false,
  },
  interrupted: { says: 'someone stopped the run', ofBuild: false },
  other: { says: 'a step ended with an error', ofBuild: false },
} as const
export type Reason = keyof typeof REASONS

export type Stop = {
  at: string
  recording: string
  arm: Arm
  reason: Reason
  /** The command whose page it was, when there is one. */
  kind?: string | undefined
  /** A status, a signal or an error's code. */
  code?: string | undefined
  /** The error's own text: it stays on this machine. */
  why: string
  next: string
}

/** What the keeper does after a stop, as `run` prints it and the request
 * explains it. */
export const NEXT = {
  failed: 'Build B failed: do not run again. `finish` gives the verdict.',
  unreadable:
    'Its video could not be read twice: do not run again. Return the request.',
  again:
    'Fix the cause and give the same `run` again: it goes on from this recording. If it stops twice for the same cause, `finish` and return the request.',
}

/** An error that says its reason, also through the output of a tool. */
export const stopError = (
  reason: Reason,
  detail: string,
  kind?: string,
  cause?: unknown,
) =>
  new Error(
    `${reason}${kind ? ` ${kind}` : ''}: ${detail}`,
    cause ? { cause } : {},
  )

/** The reason an error's text begins with. */
export function readReason(text: string): { reason: Reason; kind?: string } {
  const [, reason = '', kind] = /^([a-z-]+)(?: ([a-z-]+))?: /.exec(text) ?? []
  if (!Object.hasOwn(REASONS, reason)) return { reason: 'other' }
  return { reason: reason as Reason, ...(kind ? { kind } : {}) }
}

/** What failed, as a code alone: of a process, of Node or of a request. */
export function codeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined
  const { code, signal, status, name, cause } = error as Record<string, unknown>
  if (typeof code === 'string' && /^[\w ]{1,40}$/.test(code)) return code
  if (typeof signal === 'string') return signal
  if (typeof status === 'number') return `exit ${status}`
  return codeOf(cause) ?? (name === 'TimeoutError' ? 'timeout' : undefined)
}

/** The code of an error for a log, or its type when it has none. */
export const causeOf = (error: unknown) =>
  codeOf(error) ?? (error instanceof Error ? error.name : typeof error)

const ERROR_PAGE = 'Esta página não abriu'
export const isErrorPage = (dump: string) => dump.includes(ERROR_PAGE)

/** Why a dump is not the page looked for. Without `app` in front, the app may
 * have died or another one may have come over it: `died` tells. */
export function missed(
  dump: string | undefined,
  app: string,
  died: () => boolean,
  page: 'page-not-open' | 'wrong-page',
): Reason {
  if (!dump) return 'screen-unread'
  if (isErrorPage(dump)) return 'error-page'
  if (died()) return 'app-died'
  return dump.includes(`package="${app}"`) ? page : 'app-behind'
}

/** Whether B failed by a stop. The rehearsal walks every page: one outside
 * the plan decides nothing. */
export const againstB = (stop: Stop, kinds: string[]) =>
  stop.arm === 'b' &&
  REASONS[stop.reason].ofBuild &&
  (stop.kind === undefined || kinds.includes(stop.kind))

const ofVideo = ({ reason }: Stop) =>
  reason === 'video-unreadable' || reason === 'video-short'

/** The stop after which nothing is recorded, if there is one: B failed, or
 * one recording could not be read twice. */
export const lastWord = (stops: Stop[], kinds: string[]) =>
  stops.find((each) => againstB(each, kinds)) ??
  stops.find(
    (each, at) =>
      ofVideo(each) &&
      stops
        .slice(0, at)
        .some((old) => ofVideo(old) && old.recording === each.recording),
  )

/** A stop with what to do after it, given those before it. */
export function withNext(
  stop: Omit<Stop, 'next'>,
  before: Stop[],
  kinds: string[],
): Stop {
  const last = lastWord([...before, { ...stop, next: '' }], kinds)
  const next = !last
    ? NEXT.again
    : againstB(last, kinds)
      ? NEXT.failed
      : NEXT.unreadable
  return { ...stop, next }
}

/** A stop in words that may leave the machine. */
export const stopText = ({ recording, reason, kind, code }: Stop) =>
  `${recording}${kind ? ` ${kind}` : ''}: ${REASONS[reason].says}${code ? ` (${code})` : ''}`

/** What leaves the machine of a stop. */
export const sentStop = ({ at, recording, arm, reason, kind, code }: Stop) => ({
  at,
  recording,
  arm,
  reason,
  kind,
  code,
})
