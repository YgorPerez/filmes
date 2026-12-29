// Why a browser left a file before its picture (#5013), of the words of `LEFT_FILE_WORDS` (`packages/engine/src/failures/
// words.ts`), when it was the server's converter or the Finder's own proxy that gave nothing of it (#5287): then the
// player hears a file that broke, with no `MediaError` to say why.

import type { FailureStep } from './failure-report'

/** It hides a link's status, and whether bytes came: those reasons are only of
 * a converter or a proxy, which say them. */
export type LeftFile =
  | 'no_answer'
  | 'refused'
  | 'data_stopped'
  | 'unplayable'
  | 'late'
  | 'closed'
  | 'unknown'

export type ReaderFailure = {
  reason: LeftFile
  /** `converter/silent`, `proxy/refused`. */
  origin: string
  status?: number
}

/** What a reader answered, or how its film stopped (`ConversionFailure`,
 * `SwitchFailure` and `Unread` of the page's readers). */
const BY_ANSWER: Partial<Record<string, LeftFile>> = {
  silent: 'late',
  slow: 'late',
  unreachable: 'no_answer',
  connection: 'no_answer',
  refused: 'refused',
  empty: 'data_stopped',
  decode: 'unplayable',
  format: 'unplayable',
}

/** Who read the file, by the `format` of its step. */
const READERS: Partial<Record<string, string>> = {
  server: 'converter',
  proxy: 'proxy',
}

type Step = Omit<FailureStep, 'ago'>

/** Whether `step` says how a reader of the file is doing: one that reads it
 * takes back what an earlier one said. */
export const isOfReader = ({ step, reason = '' }: Step) =>
  step === 'link'
    ? reason === 'read' || reason === 'unread'
    : step === 'conversion' && /^(?:started$|failed)/.test(reason)

/** The failure `step` tells, when it is of the converter or the proxy. */
export function readerFailure({
  reason,
  format = '',
  origin = '',
  status,
}: Step): ReaderFailure | undefined {
  if (reason === 'read' || reason === 'started') return undefined
  // Only the converter says what it answered beside how the film stopped.
  const [stopped = '', answer] = origin.split('/')
  const reader = answer ? 'converter' : READERS[format]
  const said = answer ?? stopped
  const why = BY_ANSWER[said]
  return reader && why
    ? { reason: why, origin: `${reader}/${said}`, ...(status && { status }) }
    : undefined
}
