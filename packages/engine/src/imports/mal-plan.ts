import type { ServiceState } from '../sources/connected-service.ts'
import type { MalEntry, MalField, MalFields } from './mal-record.ts'

// What goes to one entry of her MyAnimeList (#4199), by what the Finder knows of it: what her last file said, and what it sent
// since. Nothing can be read there, so what it does not know, it does not touch:
//
// - The progress goes up by the next episode only: a later one would count the ones between as seen.
// - It goes down only over what the Finder itself wrote, by the last episodes she took out here, and never under her file's.
// - What goes is the Nota and the state the Finder shows, whoever they came from, and never a Nota it only calculated from her
//   episodes: it would come back in her next file as one she gave. With none given, 0 goes over the one there.
// - What came by a file and left with it is taken out there too, where the Finder wrote it (`absent`).
// - A Nota or a state of hers that was already another one in the Finder when the file came stays as it is there. A count that
//   goes up beside a state of hers goes alone.
// - An entry with a rewatch keeps its progress and its state: the count there is of this time around.
// - An entry leaves only when the Finder created it and nothing of the title is left here.
// - A title her last file does not have waits for her word (`asks`): the file may be older than the day she brought it, and she
//   may have added the title there since.
// - What left the Finder because she disconnected a service is not a removal (`lost`), not even of a write still open: that one
//   goes again and stays.

/** The Finder's side of an entry. `undefined`: it has nothing to say; `null`:
 * there was one, and it was taken out. */
export interface Here {
  readonly seen: (episode: number) => 'seen' | 'removed' | 'none'
  /** How many episodes it has; null while that may still grow. */
  readonly length: number | null
  readonly score: number | null | undefined
  readonly state: 'planned' | 'paused' | 'left' | null | undefined
  /** What the Finder has none of, and nobody is known to have taken out. */
  readonly absent: readonly MalField[]
}

export type Plan =
  | { readonly do: 'nothing'; readonly entry: MalEntry }
  /** She has to say whether she has it there. */
  | { readonly do: 'ask'; readonly entry: MalEntry }
  /** `entry` is as it is once the write gets there. */
  | {
      readonly do: 'put'
      readonly entry: MalEntry
      readonly fields: readonly MalField[]
    }
  | { readonly do: 'remove'; readonly entry: MalEntry }

const FIELDS = ['status', 'progress', 'score'] as const

/** How far she got, from `from` on, with none missing. */
const reached = ({ seen }: Here, from: number) => {
  let progress = from
  while (seen(progress + 1) === 'seen') progress++
  return progress
}

const progressOf = (here: Here, entry: MalEntry, up: number) => {
  const { known, held, before, sent } = entry
  const progress = known?.progress ?? 0
  if (up > progress)
    return held !== undefined && up <= held.progress ? progress : up
  if (!sent?.includes('progress')) return progress
  const floor = before?.progress ?? 0
  let down = progress
  while (down > floor && here.seen(down) === 'removed') down--
  return down
}

const scoreOf = (
  { score }: Here,
  { known, held, was, sent }: MalEntry,
): number => {
  const there = known?.score ?? 0
  if (score === undefined) return there
  const now = score ?? 0
  if (held?.score === now) return there
  const older =
    there > 0 && !sent?.includes('score') && now === (was?.score ?? 0)
  return older ? there : now
}

const isHalted = ({ state }: Here) => state === 'paused' || state === 'left'

const statusOf = (
  here: Here,
  { known, held, was, before, sent }: MalEntry,
  progress: number,
): ServiceState | null => {
  const { state } = here
  const there = known?.status ?? null
  const own = sent?.includes('status') === true
  const full = here.length !== null && progress >= here.length
  const hasChanged =
    state !== undefined &&
    (held === undefined || held.state !== state) &&
    (known === null || state !== (was?.state ?? null))
  const from = known?.progress ?? 0
  const begun = full ? 'completed' : 'watching'
  if (hasChanged && isHalted(here)) return state
  const stopped = there === 'paused' || there === 'left'
  if (isHalted(here) && progress !== from) {
    if (before && progress === before.progress) return before.status
    // Neither one's state changed: hers stands, but one that says nothing of
    // episodes, or that she saw them all.
    return there === null ||
      there === 'planned' ||
      (there === 'completed' && progress < from)
      ? state!
      : there
  }
  if (progress > from) return there === 'completed' ? there : begun
  if (progress < from)
    return before && progress === before.progress
      ? before.status
      : progress > 0
        ? begun
        : state === 'planned'
          ? 'planned'
          : 'watching'
  if (known === null)
    return hasChanged && state === 'planned' ? 'planned' : null
  if (hasChanged && stopped && state !== there)
    return progress > 0 ? begun : 'planned'
  // The Catálogo may learn later that it was the last episode.
  return own && there === 'watching' && progress > 0 ? begun : there
}

/** With what the Finder wrote there and has no more as taken out. */
const withLeft = (here: Here, { sent, lost }: MalEntry): Here => {
  const left = here.absent.filter(
    (field) => sent?.includes(field) && !lost?.includes(field),
  )
  if (left.length === 0) return here
  return {
    ...here,
    ...(left.includes('score') && { score: null }),
    ...(left.includes('status') && { state: null }),
    ...(left.includes('progress') && { seen: () => 'removed' as const }),
  }
}

/** Whether the Finder has something to say of the field, even that it was
 * taken out. */
const isBack = (here: Here, field: MalField) =>
  field === 'progress'
    ? !here.absent.includes(field)
    : here[field === 'score' ? 'score' : 'state'] !== undefined

const isSame = (a: MalFields, b: MalFields) =>
  FIELDS.every((field) => a[field] === b[field])

/** `isSure`: she said, not long ago, that it is not there. */
export function planOf(all: Here, old: MalEntry, isSure: boolean): Plan {
  const { known } = old
  const here = withLeft(all, old)
  const up = reached(here, known?.progress ?? 0)
  // An undone episode that she takes out and marks again is a new one.
  const held =
    old.held && up < old.held.progress
      ? { ...old.held, progress: up }
      : old.held
  const now = { score: here.score ?? 0, state: here.state ?? null }
  const was = known !== null && old.was === undefined ? now : old.was
  const { lost: gone, ...asBefore } = old
  const lost = gone?.filter((field) => !isBack(all, field))
  const entry: MalEntry = {
    ...asBefore,
    ...(lost?.length && { lost }),
    ...(held && { held }),
    ...(was && { was }),
  }
  if (entry.out === 'refused') return { do: 'nothing', entry }
  const progress = entry.rewatching
    ? known!.progress
    : progressOf(here, entry, up)
  const status = entry.rewatching
    ? known!.status
    : statusOf(here, entry, progress)
  const score = scoreOf(here, entry)
  const open = entry.open !== undefined

  if (known === null) {
    // Nothing goes there with only a Nota: she would be said to watch it.
    if (status === null)
      return open ? { do: 'remove', entry } : { do: 'nothing', entry }
    if (!open && !isSure)
      return { do: entry.out === 'left' ? 'nothing' : 'ask', entry }
    const { out: _out, sure: _sure, ...rest } = entry
    // With no Nota here, it says nothing of one she may have there.
    const fields = FIELDS.filter(
      (field) =>
        field !== 'score' || score > 0 || entry.open?.includes('score'),
    )
    return {
      do: 'put',
      fields,
      entry: {
        ...rest,
        was: now,
        known: { status, progress, score },
        before: entry.before ?? null,
        sent: fields,
        touched: fields,
        open: fields,
      },
    }
  }

  const next: MalFields = { status: status ?? known.status, progress, score }
  const changes = !isSame(next, known)
  const created = entry.before === null
  if (
    created &&
    (changes || here.state === null) &&
    progress === 0 &&
    score === 0 &&
    !here.state &&
    here.seen(1) !== 'seen'
  )
    return {
      do: 'remove',
      entry: {
        ...entry,
        known: null,
        open: [],
        sent: [],
      },
    }
  if (!changes && !open) return { do: 'nothing', entry }
  const fields = FIELDS.filter(
    (field) =>
      next[field] !== known[field] ||
      entry.open?.includes(field) ||
      // MyAnimeList may choose a state by itself for a count. One of hers that
      // the Finder does not have is not sent, not even as it is known.
      (field === 'status' &&
        next.progress !== known.progress &&
        !(isHalted(here) && next.status !== here.state)),
  )
  const joined = (more: readonly MalField[] | undefined) =>
    FIELDS.filter((field) => fields.includes(field) || more?.includes(field))
  return {
    do: 'put',
    fields,
    entry: {
      ...entry,
      was: now,
      known: next,
      before: entry.before === undefined ? known : entry.before,
      sent: joined(entry.sent),
      touched: joined(entry.touched),
      open: fields,
    },
  }
}

/** What an undo makes of an entry the Finder wrote to, and what goes. */
export function undoOfEntry(entry: MalEntry): Plan {
  const { before, touched, known, open } = entry
  if (!touched?.length || before === undefined) {
    // One of the undo itself nobody answered.
    if (open === undefined) return { do: 'nothing', entry }
    return known === null
      ? { do: 'remove', entry }
      : { do: 'put', fields: open, entry }
  }
  const {
    sent: _sent,
    touched: _touched,
    before: _before,
    out: _out,
    lost: _lost,
    ...rest
  } = entry
  if (before === null)
    return { do: 'remove', entry: { ...rest, known: null, open: [] } }
  if (known === null) return { do: 'nothing', entry: rest }
  return {
    do: 'put',
    fields: touched,
    entry: {
      ...rest,
      known: {
        status: touched.includes('status') ? before.status : known.status,
        progress: touched.includes('progress')
          ? before.progress
          : known.progress,
        score: touched.includes('score') ? before.score : known.score,
      },
      open: touched,
    },
  }
}

/** An entry as a new file leaves it, `file` being null when the file does not
 * have it. `now`: the Finder's Nota and state of the title as the file came. */
export function withFile(
  old: MalEntry | undefined,
  file: MalFields | null,
  now: NonNullable<MalEntry['was']> | undefined,
): MalEntry | null {
  if (old === undefined)
    return file && { known: file, ...(now && { was: now }) }
  const { known, before, open, held, title, sure } = old
  const kept = { ...(title && { title }), ...(held && { held }) }
  if (file === null) {
    // What she said of it stands, and so does the one the Finder is creating.
    if (known === null && old.out === 'left') return old
    if (known !== null && open !== undefined && before === null) return old
    // Not even an undo takes it out from here on: one there now is hers.
    return held || (known === null && sure !== undefined)
      ? { ...kept, known: null, ...(sure !== undefined && { sure }) }
      : null
  }
  const unsure = open !== undefined && known !== null
  if (known === null || before === null) {
    if (known && isSame(known, file)) {
      const { open: _open, out: _out, ...settled } = old
      return settled
    }
    // One nobody answered is not there yet, or came otherwise: hers stands.
    return { ...kept, known: file, ...(now && { was: now }) }
  }
  /** The fields where the file has news. */
  const news = FIELDS.filter((field) => file[field] !== known[field])
  /** Our own, still on the way: the file is from before it. */
  const late = news.filter(
    (field) =>
      unsure &&
      open.includes(field) &&
      // With no `before`, it is an undo she asked for.
      (before === undefined || file[field] === before[field]),
  )
  const own = news.filter((field) => !late.includes(field))
  // A state goes with its count: hers there says where she is in both.
  const hers = FIELDS.filter(
    (field) =>
      own.includes(field) || (field === 'status' && own.includes('progress')),
  )
  const waits = late.filter((field) => !hers.includes(field))
  const at = <F extends MalField>(field: F): MalFields[F] =>
    waits.includes(field) ? known[field] : file[field]
  const without = (fields: readonly MalField[] | undefined) =>
    fields?.filter((field) => !hers.includes(field))
  // Back to what it was before the Finder: an older export, or hers. An undo
  // writes the same value either way.
  const touched = old.touched?.filter(
    (field) => !hers.includes(field) || file[field] === before?.[field],
  )
  const was = old.was && {
    score: hers.includes('score') ? (now?.score ?? 0) : old.was.score,
    state: hers.includes('status') ? (now?.state ?? null) : old.was.state,
  }
  const sent = without(old.sent)
  const lost = without(old.lost)
  return {
    ...kept,
    known: {
      status: at('status'),
      progress: at('progress'),
      score: at('score'),
    },
    ...(before && {
      before: {
        status: hers.includes('status') ? file.status : before.status,
        progress: hers.includes('progress') ? file.progress : before.progress,
        score: hers.includes('score') ? file.score : before.score,
      },
    }),
    ...(sent && { sent }),
    ...(lost?.length && { lost }),
    ...(touched && { touched }),
    ...(waits.length > 0 && { open: waits }),
    ...((was ?? now) && { was: was ?? now! }),
  }
}
