// Why an automatic resume on a TV kept its first file or went to another copy
// (#4962), for the server's anonymous counts (`playback-stages.ts`). `sources.ts`
// says how each file stands; nothing here moves one. Only words of fixed lists
// leave this file: never a title, a file, a link or who watches.
import { object } from '#/platform/is-object'
import { keepResume } from './playback-stages'
import { sameSize } from './equivalent-files'
import { observedOf, PACE, type Seen } from './sources'

/** How a file stands beside the others of its list. */
export type Copy = {
  file: string
  /** Why it could not play in place of another, whatever that one is: the
   * debrid does not have it ready, the device does not open it as it is, it
   * was filmed in a cinema, or its name and its tracks leave something open. */
  unfit?: 'not-ready' | 'not-direct' | 'camera' | 'unsettled'
  /** Shared with the files that may play in its place. */
  group?: number
  /** What its name says a viewer would notice. */
  named: string
  /** In bytes, when the addon says. */
  size?: number
  /** The languages it is known, or said, to have. */
  languages: readonly string[]
  /** Where the rules above the seeds put it, but for what its tracks prove. */
  place: string
  /** The server has read its tracks. */
  read: boolean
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

/** By what the addon says of the two, and no language that `first` has not. */
function looksLike(copy: Copy, first: Copy) {
  const languages = new Set(first.languages)
  return (
    copy.named === first.named &&
    sameSize(copy.size, first.size) &&
    copy.languages.every((language) => languages.has(language))
  )
}

/** How `copy` stands beside the file the list puts first: by how it opened, when
 * it may play in its place, and else by why it may not. */
function statusOf(copy: Copy, first: Copy, seen: Seen): Status {
  if (copy.group !== undefined && copy.group === first.group) return seen
  if (copy.unfit) return copy.unfit
  if (!looksLike(copy, first)) return 'different'
  return first.read && !copy.read && copy.place === first.place
    ? 'tracks-unread'
    : 'ranked-apart'
}

/** Why the first file stayed, by the best of its equivalents. */
const STAYED: Record<Seen, string> = {
  prompt: 'already-prompt',
  unseen: 'no-timing',
  slow: 'slow-copies',
  failed: 'failed-copies',
}

/** Why the first file changed or stayed. With no equivalent, the timing would
 * change nothing: these come apart from having none. */
function reasonOf(first: Copy, seen: Seen, statuses: ReadonlySet<Status>) {
  const best = PACE.find((pace) => statuses.has(pace))
  if (best && PACE.indexOf(best) < PACE.indexOf(seen)) return `${best}-copy`
  if (seen === 'prompt') return STAYED.prompt
  if (best) return STAYED[best]
  if (!statuses.size) return 'only-file'
  if (first.unfit) return 'first-unfit'
  return statuses.has('tracks-unread') ? 'tracks-unread' : 'no-equivalent'
}

/** One request of an automatic resume, until it is counted. */
export function resumeCount(body: Record<string, unknown>) {
  const { from, manual, askOnly, refresh, list, resumed, capabilities } = body
  if (resumed !== true || manual === true || askOnly === true) return undefined
  if (refresh === true || list === true) return undefined
  const observed = observedOf(body.observed)
  const seen = (file = '') => observed?.get(file)?.opened ?? 'unseen'
  let copies: (() => Copy[]) | undefined
  let why: { first: Seen; reason: string; statuses: Set<Status> } | undefined
  let opened: string | undefined
  return {
    /** The list as it ranks without how the files opened: the last one stands,
     * as a request ranks again while addons answer. */
    ranked: (list: () => Copy[]) => void (copies = list),
    /** Before one of `files`, which this request may open, does: the server may
     * read its tracks then. */
    weigh(files: ReadonlySet<string>) {
      const [first, ...others] =
        copies?.().filter(({ file }) => files.has(file)) ?? []
      if (!first) return
      const statuses = new Set(
        others.map((copy) => statusOf(copy, first, seen(copy.file))),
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
        next ? [] : [...why.statuses].sort(),
      )
    },
  }
}
export type ResumeCount = NonNullable<ReturnType<typeof resumeCount>>
