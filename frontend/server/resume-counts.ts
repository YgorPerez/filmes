// Why an automatic resume on a TV kept its first file or went to another copy
// (#4962), for the server's anonymous counts (`playback-stages.ts`). `sources.ts`
// says how each file stands; nothing here moves one. Only words of fixed lists
// leave this file: never a title, a file, a link or who watches.
import { object } from '#/platform/is-object'
import { keepResume } from './playback-stages'
import { observedOf, type Observation } from './sources'

/** How a file stands beside the others of its list. */
export type Copy = {
  file: string
  /** Why it could not play in place of another, whatever that one is: the
   * debrid does not have it ready, the device does not open it as it is, it
   * was filmed in a cinema, or its name and its tracks leave something open. */
  unfit?: 'not-ready' | 'not-direct' | 'camera' | 'unsettled'
  /** Shared with the files that may play in its place. */
  group?: string
  /** What its name says a viewer would notice. */
  named: string
  /** The languages it is known, or said, to have. */
  languages: readonly string[]
  /** Where the rules above the seeds put it, but for what its tracks prove. */
  place: string
  /** The server has read its tracks. */
  read: boolean
}

/** How a file opened on the TV lately: `unseen` is no timing, or neither. */
type Seen = 'prompt' | 'unseen' | 'slow'
const PACE: Seen[] = ['prompt', 'unseen', 'slow']

const seenOf = (about?: Observation): Seen => {
  const slow = about?.slowDirect === true
  if (slow === (about?.promptDirect === true)) return 'unseen'
  return slow ? 'slow' : 'prompt'
}

type Status =
  | Seen
  | NonNullable<Copy['unfit']>
  /** The same to watch as the first, whose tracks were read, and its own were
   * not: what would make it equivalent is missing (#4965). */
  | 'tracks-unread'
  /** The same by its name, and a rule or its tracks tell it apart. */
  | 'ranked-apart'
  | 'different'

/** How `copy` stands beside the file the list puts first: by how it opened, when
 * it may play in its place, and else by why it may not. */
function statusOf(copy: Copy, first: Copy, seen: Seen): Status {
  if (copy.group !== undefined && copy.group === first.group) return seen
  if (copy.unfit) return copy.unfit
  const others = copy.languages.some((l) => !first.languages.includes(l))
  if (others || copy.named !== first.named) return 'different'
  return first.read && !copy.read && copy.place === first.place
    ? 'tracks-unread'
    : 'ranked-apart'
}

const isSeen = (status: Status): status is Seen =>
  (PACE as Status[]).includes(status)

/** Why the first file changed or stayed. With no equivalent, the timing would
 * change nothing: these come apart from having none. */
function reasonOf(first: Copy, seen: Seen, statuses: readonly Status[]) {
  const same = statuses.filter(isSeen)
  const best = PACE.find((pace) => same.includes(pace))
  if (best && PACE.indexOf(best) < PACE.indexOf(seen)) return `${best}-copy`
  if (seen === 'prompt') return 'already-prompt'
  if (best) return best === 'slow' ? 'slow-copies' : 'no-timing'
  if (!statuses.length) return 'only-file'
  if (first.unfit) return 'first-unfit'
  return statuses.includes('tracks-unread') ? 'tracks-unread' : 'no-equivalent'
}

/** One request of an automatic resume, until it is counted. */
export function resumeCount(body: Record<string, unknown>) {
  const { from, manual, askOnly, refresh, list, resumed, capabilities } = body
  if (resumed !== true || manual === true || askOnly === true) return undefined
  if (refresh === true || list === true) return undefined
  const observed = observedOf(body.observed)
  const seen = (file?: string) => seenOf(file ? observed?.get(file) : undefined)
  let copies: (() => Copy[]) | undefined
  let why: { first: Seen; reason: string; statuses: Status[] } | undefined
  let opened: string | undefined
  return {
    /** The list as it ranks without how the files opened: the last one stands,
     * as a request ranks again while addons answer. */
    ranked: (list: () => Copy[]) => void (copies = list),
    /** Before a file opens: the server may read its tracks then. */
    weigh() {
      const [first, ...others] = copies?.() ?? []
      if (!first) return
      const statuses = others.map((copy) =>
        statusOf(copy, first, seen(copy.file)),
      )
      const usual = seen(first.file)
      why = { first: usual, reason: reasonOf(first, usual, statuses), statuses }
    },
    opened: (file?: string) => void (opened = file),
    /** `answered`: with a file to play. */
    keep(answered: boolean) {
      if (!why) return
      const next = typeof from === 'number' && from > 0
      const cast = object(capabilities) && capabilities.cast === true
      keepResume(
        {
          mode: cast ? 'cast' : 'browser',
          first: why.first,
          // One more file of the same play: the one before failed, or it is
          // tried beside a conversion.
          reason: next ? 'next-file' : why.reason,
          opened: answered ? seen(opened) : 'none',
        },
        next ? [] : [...new Set(why.statuses)].sort(),
      )
    },
  }
}
export type ResumeCount = NonNullable<ReturnType<typeof resumeCount>>
