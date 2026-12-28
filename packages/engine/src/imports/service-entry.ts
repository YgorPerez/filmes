import type {
  AgreedEntry,
  NumberBase,
  ServiceChange,
  ServiceRead,
  ServiceTitle,
} from '../sources/connected-service.ts'
import type { ServiceId } from '../sources/service-ids.ts'
import {
  isHeld,
  isNumbered,
  redated,
  type Agreement,
  type Observation,
} from './service-agreement.ts'
import { without, type ServiceEntry } from './service-list.ts'
import { changesNear, completeNear, isWithheld } from './service-near.ts'
import { changeOf, lastWatched } from './service-titles.ts'

// What may be written to a service where a title is one entry (`oneEntry`, #4232). By Simkl's documentation of 2026-12-27:
//
// - Taking a title out takes everything of it: every watch, its Nota and its state. Only an episode goes alone.
// - A film is watched when its state is `completed`, and in no other one. `watching` makes it `completed`.
// - A show put in `completed` has every episode watched.
// - A watch moves the title to `watching` or `completed`, and a Nota puts there a title that was not.
//
// So a change of the agreement goes as it is only when it does no more than it says. Otherwise the state that is true goes in
// its place, or nothing does, and the service keeps more than the Finder has. It never loses what nobody took out.

type Told = Pick<Observation, 'value' | 'at'>

/** A value of the agreement that is to go out. */
export interface Due {
  readonly place: string
  readonly row: Agreement
  readonly title: ServiceTitle
}

/** What the service has at a place once `change` gets there. Several places may
 * come from one change: the state a watch moves goes with the watch. */
export interface Going extends Due {
  readonly told: Told
  readonly change: ServiceChange
}

export const asIs = (due: Due): Going => ({
  ...due,
  told: due.row,
  change: changeOf(due.row, due.title),
})

/** A state on a service with a list for each one: it leaves only the list
 * where the Finder knows it is, and Larguei takes nothing out, since the
 * entry on the watchlist may be hers. */
export const moved = (going: Going, service: ServiceId): Going => {
  const { row, change } = going
  if (row.field !== 'state') return going
  const had = [
    row.observed[service],
    ...(row.sent?.[service]?.tries ?? []).map(({ value }) => value),
  ]
  return { ...going, change: leaving(change, had) }
}

/** The change with the lists it takes the title out of, of the ones that it
 * `had` there. */
export const leaving = (
  change: ServiceChange,
  had: readonly unknown[],
): ServiceChange => {
  const lists = (['planned', 'left'] as const).filter((state) =>
    had.includes(state),
  )
  if (change.change === 'unlisted') return { ...change, leaves: lists }
  if (change.change !== 'state') return change
  if (change.state !== 'left')
    return { ...change, leaves: lists.filter((state) => state === 'left') }
  // The service dates it: with an older date than the entry that stays on the
  // watchlist, it would read as Quero ver again.
  return lists.includes('planned') ? { ...change, at: null } : change
}

const instead = (due: Due, value: 'watching' | 'paused' | 'left'): Going => {
  const told = { value, at: due.row.at }
  return {
    ...due,
    told,
    change: changeOf({ field: 'state', ...told }, due.title),
  }
}

/** A title with something due, and all that is known of it. */
export interface Entry {
  readonly due: readonly Due[]
  /** Its rows of the agreement, the ones with nothing due too. */
  readonly rows: readonly Due[]
  /** The account has a watch of it with no place in the agreement, or may
   * have. */
  readonly more: boolean
  /** It has one for sure. */
  readonly sure: boolean
  /** The same of a Nota. */
  readonly noted: boolean
  /** It is in her list there. */
  readonly listed: boolean
  /** Where its state would be, for one the agreement has no state of. */
  readonly unstated?: Pick<Agreement, 'id' | 'kind'> | undefined
  /** The service only counts (`LiveService`). */
  readonly counts?: boolean | undefined
}

/** What the service has of the state of a title once `going` is there. */
const givenBy = (
  { row, change }: Going,
  film: boolean,
): Pick<Going, 'told' | 'change'> => ({
  told: { value: film ? 'completed' : 'watching', at: row.at },
  change,
})

/** The state a title gets with what puts it there. */
const givenState = (
  { id, kind }: Pick<Agreement, 'id' | 'kind'>,
  service: ServiceId,
  { row, title, change }: Going,
): Going => {
  const { at, instant } = row
  const value = kind === 'film' ? 'completed' : 'watching'
  return {
    place: `state ${id}`,
    title: { ...without(title, 'season', 'number'), kind },
    told: { value, at },
    change,
    row: {
      id,
      kind,
      field: 'state',
      value,
      at,
      origin: service,
      instant,
      observed: {},
      byItself: true,
    },
  }
}

const isAway = (state: unknown) =>
  state === 'planned' || state === 'paused' || state === 'left'

/** What goes to `service` of one title, and nothing wider than what is due. */
export function fitted(
  service: ServiceId,
  { due, rows, more, sure, noted, listed, unstated, counts }: Entry,
): readonly Going[] {
  const film = rows.some(({ row }) => row.kind === 'film')
  const known =
    sure ||
    rows.some(({ row }) => row.field === 'watched' && row.value === 'watched')
  const watched = more || known
  const rated =
    noted ||
    rows.some(
      ({ row }) =>
        row.field === 'rated' && row.kind !== 'episode' && row.value !== null,
    )
  const watch = film
    ? rows.find(({ row }) => row.value === 'watched')
    : undefined
  const state = rows.find(({ row }) => row.field === 'state')
  const has = state?.row.observed[service] ?? null
  const dueState = due.find(({ row }) => row.field === 'state')
  const put = (going: Going): readonly Going[] => {
    if (!state)
      return unstated ? [going, givenState(unstated, service, going)] : [going]
    // Hers goes too.
    if (dueState) return [going]
    // The one it gets there by itself is no news of hers either: she has
    // another, or none, as after an undo.
    return [
      going,
      {
        ...state,
        ...givenBy(going, film),
        row: { ...state.row, byItself: true },
      },
    ]
  }
  return due.flatMap((one): readonly Going[] => {
    const { field, value, kind } = one.row
    if (field === 'rated') {
      // One that is in no list would come back as watched.
      if (film && value !== null && !watched && !listed) return []
      const going = asIs(one)
      if (value === null || kind === 'episode' || listed) return [going]
      // A film comes with its watch, which she may have undone there.
      return watch && !due.includes(watch)
        ? [asIs(watch), ...put(going)]
        : put(going)
    }
    if (field === 'watched' && value === 'watched') {
      const going = asIs(one)
      if (state === undefined) return put(going)
      // There without the state she undid, it gets one by itself.
      if (has === null && isHeld(state.row, service)) return put(going)
      if (!isAway(has) || (dueState && !film)) return [going]
      const { value: agreed } = state.row
      if (!film && (agreed === 'paused' || agreed === 'left'))
        return [going, instead(state, agreed)]
      // It moves by itself. Known here, it is no news of hers in a read.
      return [going, { ...state, ...givenBy(going, film) }]
    }
    if (field === 'watched') {
      if (kind === 'episode' || !rated) return [asIs(one)]
      // Its Nota stays. Out of `completed` it is watched no more.
      const moves = dueState && isAway(dueState.row.value) && asIs(dueState)
      return moves ? [{ ...one, told: one.row, change: moves.change }] : []
    }
    if (film) {
      if (watched) return []
      if (value === null) return rated ? [] : [asIs(one)]
      return value === 'planned' || value === 'left' ? [asIs(one)] : []
    }
    if (value === 'paused' || value === 'left') return [asIs(one)]
    if (value === 'watching') return has === 'completed' ? [] : [asIs(one)]
    // What may have no watch at all is not moved to where it would have one.
    if (watched) return known && isAway(has) ? [instead(one, 'watching')] : []
    if (value === 'planned') return [asIs(one)]
    // With its last episode out here, an entry that says she is watching it
    // stays there with none.
    if (counts && value === null && !isAway(has)) return []
    return value === null && !rated ? [asIs(one)] : []
  })
}

// The gate. What is above goes by the agreement, which does not have all: an episode with no place of its own in the
// Finder, or what she undid, looks there like nothing. So a write that takes more than its change says goes only by what
// the service itself told in this run.

export const FIELD = {
  watched: 'watched',
  unwatched: 'watched',
  rated: 'rated',
  unrated: 'rated',
  state: 'state',
  unlisted: 'state',
} as const

export const shares = (
  a: Pick<ServiceTitle, 'kind' | 'ids'>,
  b: Pick<ServiceTitle, 'kind' | 'ids'>,
) => {
  const bases = Object.keys(a.ids) as (keyof ServiceTitle['ids'])[]
  const shared = bases.find((base) => b.ids[base] !== undefined)
  return shared !== undefined && isNumbered(shared, a, b)
}

/** The season of an Episódio: an entry of an anime site may leave out its
 * only one. */
const seasonOf = ({ season, number }: ServiceTitle) =>
  number === undefined ? undefined : (season ?? 1)

/** A service with no number for an episode tells it as its show's. */
const kindOf = ({ kind, number }: ServiceTitle) =>
  number === undefined ? kind : 'episode'

/** The same film, show or episode of the title that holds it. */
const samePlace = (a: ServiceTitle, b: ServiceTitle) =>
  kindOf(a) === kindOf(b) &&
  a.number === b.number &&
  seasonOf(a) === seasonOf(b)

/** Whether both are the same film, show or episode. */
export const isSame = (a: ServiceTitle, b: ServiceTitle) =>
  samePlace(a, b) && shares(a, b)

/** Whether the read says all there is of the title, or that it is not there. */
export const toldAll = (read: ServiceRead, title: ServiceTitle) =>
  !isWithheld(read, title) &&
  (read.complete
    ? completeNear(read, title).some((other) => shares(other, title)) ||
      (read.whole &&
        !changesNear(read, title).some((other) => shares(other.title, title)))
    : read.whole)

/** Some services put a title in a list by themselves when a watch comes. */
export const byItself = (change: ServiceChange) =>
  change.change === 'state' &&
  (change.state === 'watching' || change.state === 'completed')

/** What a service that `counts` has of a title, by a list of its changes. */
export const agreedOf = (
  changes: readonly ServiceChange[],
): AgreedEntry | null => {
  if (changes.length === 0) return null
  const rated = changes.find((one) => one.change === 'rated')
  const stated = changes.find((one) => one.change === 'state')
  return {
    seen: Math.max(
      0,
      ...changes.flatMap(({ change, title }) =>
        change === 'watched' ? [title.number ?? 1] : [],
      ),
    ),
    rating: rated?.rating ?? null,
    ...(rated?.exact !== undefined && { exact: rated.exact }),
    state: stated?.state ?? null,
  }
}

/** Whether the change takes all there is of the title. */
const isBare = ({ change, title }: ServiceChange) =>
  change === 'unlisted' ||
  (change === 'unwatched' && kindOf(title) !== 'episode')

/** Whether the change may take what it does not say: all of the title, or the
 * watch of a film that leaves `completed`. */
export const isWide = (change: ServiceChange) =>
  isBare(change) ||
  (change.change === 'state' &&
    change.title.kind === 'film' &&
    isAway(change.state))

/** What the service has where a change says so. */
export const toldBy = (change: ServiceChange) => ({
  value:
    change.change === 'rated'
      ? change.rating
      : change.change === 'state'
        ? change.state
        : change.change === 'watched'
          ? ('watched' as const)
          : null,
  at: 'at' in change ? change.at : null,
})

/** Something of a title that is meant to leave. */
export interface Taken {
  readonly field: Observation['field']
  readonly title: ServiceTitle
  /** What the agreement last saw there. Anything else came since, and is not
   * what is meant to leave. Absent: whoever asks has looked at the values. */
  readonly seen?: {
    readonly value: Observation['value']
    readonly at?: string | null | undefined
  }
}

/** Whether the service still has what was seen there. */
const isStill = ({ seen }: Taken, change: ServiceChange) => {
  if (seen === undefined) return true
  const { value, at } = toldBy(change)
  return value === seen.value && !redated(seen.at, at)
}

/** What the service may call one title of the Finder: as it goes there, and as
 * each entry of her list there that was placed on it. */
export type Names = readonly ServiceTitle[]

export const isOne = (title: ServiceTitle, names: Names) =>
  names.some((name) => shares(title, name))

/** Whether the read has anything of the title. */
export const has = (read: ServiceRead, names: Names) =>
  changesNear(read, ...names).some(({ title }) => isOne(title, names))

/** Whether a list of changes may say something of the title: any of its things,
 * or that it left. Without the number the service lists it by, it may. */
export const touches = (read: ServiceRead, names: Names, base: NumberBase) =>
  has(read, names) ||
  names.some((name) => isWithheld(read, name)) ||
  names.some((name) =>
    completeNear(read, name).some((title) => shares(title, name)),
  ) ||
  (read.listed !== undefined &&
    !names.some(({ ids }) => {
      const id = ids[base]
      return id !== undefined && read.listed!.includes(id)
    }))

/** Whether the change is of the thing that is meant to leave. By another
 * number it is the same title, but an entry of an anime site counts its
 * episodes in its own way. */
const isOf = (one: Taken, { change, title }: ServiceChange, names: Names) =>
  one.field === FIELD[change] &&
  (isSame(one.title, title) ||
    (one.title.anime === title.anime &&
      isOne(one.title, names) &&
      samePlace(one.title, title)))

/** Whether both are of one entry there: no number they both have differs. */
const ofOneEntry = (a: ServiceTitle, b: ServiceTitle) => {
  const both = (Object.keys(a.ids) as NumberBase[]).filter(
    (base) => b.ids[base] !== undefined,
  )
  return both.length > 0 && both.every((base) => a.ids[base] === b.ids[base])
}

/** What a read leaves of the title, its changes taken in order. One that says
 * that something left takes only that thing of that entry. */
const standing = (read: ServiceRead, names: Names) => {
  let left: ServiceChange[] = []
  for (const change of changesNear(read, ...names)) {
    if (!isOne(change.title, names)) continue
    if (toldBy(change).value !== null) left.push(change)
    else
      left = left.filter(
        (one) =>
          FIELD[one.change] !== FIELD[change.change] ||
          !samePlace(one.title, change.title) ||
          !ofOneEntry(one.title, change.title),
      )
  }
  return left
}

/** Whether she has put something else there since the agreement saw it. */
export const isNew = (one: Taken, read: ServiceRead, names: Names) =>
  standing(read, names).some(
    (change) => isOf(one, change, names) && !isStill(one, change),
  )

/** Whether a later read of the same run has something that the entries of the
 * first one (`had`) did not: nothing of ours went there between the two, so she
 * put it there. Each entry is compared with itself. */
const isHers = (
  change: ServiceChange,
  had: readonly ServiceEntry[],
  base: NumberBase,
  since: number,
) =>
  // Part of an entry may wait in the list of what nobody could place.
  had
    .filter(({ ids }) => ids[base] === change.title.ids[base])
    .every((entry) => isNewIn(entry, change, since))

const isNewIn = (entry: ServiceEntry, change: ServiceChange, since: number) => {
  const { title } = change
  const { value, at } = toldBy(change)
  if (change.change === 'rated')
    return entry.rating !== value || redated(entry.ratedAt ?? null, at)
  const watch =
    title.number === undefined
      ? entry.watched[0]
      : entry.watched.find(
          (one) =>
            one.number === title.number &&
            (one.season ?? 1) === (title.season ?? 1),
        )
  if (!watch) return true
  const known = lastWatched(watch)
  // Episodes marked in one go get their dates as soon as another one has its own.
  return title.number !== undefined && known === null
    ? at !== null && Date.parse(at) > since
    : redated(known, at)
}

/** Whether a read of the run already had it, just so. */
export const tells = (read: ServiceRead, change: ServiceChange) => {
  const { value, at } = toldBy(change)
  return changesNear(read, change.title).some(
    (one) =>
      one.change === change.change &&
      isSame(one.title, change.title) &&
      toldBy(one).value === value &&
      !redated(toldBy(one).at, at),
  )
}

/** What she put there again, between two reads of one run, of a thing that is
 * meant to leave. */
export const givenAgain = (
  { field, title }: Pick<Taken, 'field' | 'title'>,
  read: ServiceRead,
  names: Names,
  had: readonly ServiceEntry[],
  base: NumberBase,
  since: number,
) =>
  field === 'state'
    ? undefined
    : standing(read, names).findLast(
        (change) =>
          isOf({ field, title }, change, names) &&
          isHers(change, had, base, since),
      )

/** What stays of a title on the service once `taken` leaves, as it told all of
 * the title in this run; null when it did not, or does not have it. */
export function leftThere(
  read: ServiceRead | null,
  names: Names,
  taken: readonly Taken[],
) {
  if (read === null || !names.every((name) => toldAll(read, name))) return null
  const has = standing(read, names)
  if (has.length === 0) return null
  const left = new Set(
    has
      .filter(
        (change) =>
          !byItself(change) &&
          !taken.some(
            (one) => isOf(one, change, names) && isStill(one, change),
          ),
      )
      .map(({ change }) => FIELD[change]),
  )
  return {
    watched: left.has('watched'),
    rated: left.has('rated'),
    state: left.has('state'),
  }
}

export type Left = NonNullable<ReturnType<typeof leftThere>>

/** The change under the number of the one entry that the service told of, so
 * that it takes what was looked at. With several, it goes as it is. */
export function onlyThat(
  change: ServiceChange,
  read: ServiceRead,
  names: Names,
  base: NumberBase,
): ServiceChange {
  const ids = new Set(
    changesNear(read, ...names).flatMap(({ title }) =>
      isOne(title, names) ? [title.ids[base]] : [],
    ),
  )
  const [id] = ids
  return ids.size !== 1 || id === undefined
    ? change
    : {
        ...change,
        title: { ...change.title, ids: { ...change.title.ids, [base]: id } },
      }
}
