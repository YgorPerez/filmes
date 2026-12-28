import type {
  NumberBase,
  ServiceChange,
  ServiceRead,
  ServiceTitle,
} from '../sources/connected-service.ts'
import type { ServiceId } from '../sources/service-ids.ts'
import type { Agreement, Observation } from './service-agreement.ts'
import { without } from './service-list.ts'
import { changeOf } from './service-titles.ts'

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
}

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
  { due, rows, more, sure, noted, listed, unstated }: Entry,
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
  const put = (going: Going, lists: boolean) =>
    lists && unstated && !state
      ? [going, givenState(unstated, service, going)]
      : [going]
  return due.flatMap((one): readonly Going[] => {
    const { field, value, kind } = one.row
    if (field === 'rated') {
      // One that is in no list would come back as watched.
      if (film && value !== null && !watched && !listed) return []
      const going = asIs(one)
      if (value === null || kind === 'episode' || listed) return [going]
      // A film comes with its watch, which she may have undone there.
      return watch && !due.includes(watch)
        ? [asIs(watch), ...put(going, true)]
        : put(going, true)
    }
    if (field === 'watched' && value === 'watched') {
      const going = asIs(one)
      if (state === undefined) return put(going, true)
      if (!isAway(has) || (dueState && !film)) return [going]
      const { value: agreed } = state.row
      if (!film && (agreed === 'paused' || agreed === 'left'))
        return [going, instead(state, agreed)]
      // It moves by itself. Known here, it is no news of hers in a read.
      const told = { value: film ? 'completed' : 'watching', at: one.row.at }
      return [going, { ...state, told: told as Told, change: going.change }]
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
  a: Pick<ServiceTitle, 'ids'>,
  b: Pick<ServiceTitle, 'ids'>,
) => {
  const bases = Object.keys(a.ids) as (keyof ServiceTitle['ids'])[]
  const shared = bases.find((base) => b.ids[base] !== undefined)
  return shared !== undefined && a.ids[shared] === b.ids[shared]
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
  read.complete
    ? read.complete.some((other) => shares(other, title)) ||
      (read.whole && !read.changes.some((other) => shares(other.title, title)))
    : read.whole

/** Some services put a title in a list by themselves when a watch comes. */
export const byItself = (change: ServiceChange) =>
  change.change === 'state' &&
  (change.state === 'watching' || change.state === 'completed')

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

/** Something of a title that is meant to leave. */
export interface Taken {
  readonly field: Observation['field']
  readonly title: ServiceTitle
}

/** What the service may call one title of the Finder: as it goes there, and as
 * each entry of her list there that was placed on it. */
export type Names = readonly ServiceTitle[]

const isOne = (title: ServiceTitle, names: Names) =>
  names.some((name) => shares(title, name))

/** What stays of a title on the service once `taken` leaves, as it told all of
 * the title in this run; null when it did not, or does not have it. */
export function leftThere(
  read: ServiceRead | null,
  names: Names,
  taken: readonly Taken[],
) {
  if (read === null || !names.every((name) => toldAll(read, name))) return null
  const has = read.changes.filter((change) => isOne(change.title, names))
  if (has.length === 0) return null
  // By another number it is the same title, but an entry of an anime site
  // counts its episodes in its own way.
  const same = (one: ServiceTitle, there: ServiceTitle) =>
    isSame(one, there) ||
    (one.anime === there.anime && isOne(one, names) && samePlace(one, there))
  const left = new Set(
    has
      .filter(
        (change) =>
          !byItself(change) &&
          !taken.some(
            (one) =>
              one.field === FIELD[change.change] &&
              same(one.title, change.title),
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
    read.changes.flatMap(({ title }) =>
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
