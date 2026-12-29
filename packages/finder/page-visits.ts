// Which pages the TV's shell draws (#3958): the one she is on, with what is on
// its way over it, and the one she left while it dissolves over the new one.
// The one she left stays, unseen, until she leaves another: Back finds it whole,
// where drawing it again took the Fire TV over three seconds (#4877).

export type Shown<S> = {
  /** None for a page on its way, or one that failed: it covers the page she
   * is on. */
  path: string | undefined
  screen: S
  /** The page starts beside the closed menu; Início runs under it. The open
   * menu lies over both (#3552). */
  beside: boolean
}

export type Visit<S> = {
  /** A new one each time she comes to a page, but for the kept one Back finds:
   * one she is back on is never the one still dissolving. */
  id: number
  page?: Shown<S>
  onItsWay?: Shown<S>
  waits?: boolean
  /** She pressed Back on it, and what comes next is what she goes back to. */
  back?: boolean
}

export type Visits<S> = {
  current?: Visit<S>
  leaving?: Visit<S>
  /** The page she left for this one, for Back. While it dissolves it is
   * `leaving` too. */
  kept?: Visit<S>
  /** The last number given to a visit. */
  count?: number
  whose?: string
  /** Her Backs already heard. A number, so that no screen is held for it. */
  backs?: number
}

export const NO_VISITS: Visits<never> = {}

const same = <S>(one: Shown<S> | undefined, other: Shown<S>) =>
  !!one &&
  one.path === other.path &&
  one.screen === other.screen &&
  one.beside === other.beside

/** The visits once `now` is what she asked for; the very same ones when
 * nothing changed. */
export function nextVisits<S>(
  before: Visits<S>,
  now: Shown<S>,
  {
    cut,
    nobody,
    whose,
    backs,
  }: {
    /** Nothing dissolves. */
    cut: boolean
    /** Whoever was in has left: nothing of theirs stays (#3671). */
    nobody: boolean
    /** Who watches. Another one takes nothing of the last one's, even when
     * their page comes with no wait before it, as with no connection. */
    whose?: string
    /** How many times she has pressed Back. */
    backs?: number
  },
): Visits<S> {
  const visits = heard(before, now, whose, backs)
  const { current } = visits
  const back = backs !== before.backs || !!current?.back
  const leaving = cut ? undefined : visits.leaving
  const id = (visits.count ?? 0) + 1
  if (now.path === undefined) {
    const page = nobody ? undefined : current?.page
    const waits = !!page && !cut
    if (
      current &&
      same(current.onItsWay, now) &&
      page === current.page &&
      waits === current.waits &&
      back === !!current.back &&
      !(nobody && (leaving || visits.kept)) &&
      leaving === visits.leaving
    )
      return visits
    return {
      ...visits,
      count: current ? visits.count : id,
      current: { id: current?.id ?? id, page, onItsWay: now, waits, back },
      leaving: nobody ? undefined : leaving,
      kept: nobody ? undefined : visits.kept,
    }
  }
  if (current?.page?.path === now.path) {
    const still = !current.onItsWay && same(current.page, now)
    // A Back that brought her nowhere else is over.
    const waiting = still && back
    if (still && waiting === !!current.back && leaving === visits.leaving)
      return visits
    return {
      ...visits,
      current: { id: current.id, page: now, back: waiting },
      leaving,
    }
  }
  const left = cut ? undefined : current
  const { kept } = visits
  if (
    back &&
    current?.page &&
    kept?.page?.path === now.path &&
    kept.id !== visits.leaving?.id
  )
    return {
      ...visits,
      current: { id: kept.id, page: now },
      leaving: left,
      kept: undefined,
    }
  return {
    ...visits,
    count: id,
    current: { id, page: now },
    leaving: left,
    kept: current?.page && !nobody ? whole(current) : undefined,
  }
}

/** The visits with who watches and her Backs noted, and nothing of whoever
 * was in before (#3671). A wait keeps its place, with no page under it. */
function heard<S>(
  visits: Visits<S>,
  now: Shown<S>,
  whose: string | undefined,
  backs: number | undefined,
): Visits<S> {
  if (visits.whose === whose)
    return visits.backs === backs ? visits : { ...visits, backs }
  if (visits.whose === undefined) return { ...visits, whose, backs }
  const { count, current } = visits
  return {
    count,
    whose,
    backs,
    current: current && now.path === undefined ? { id: current.id } : undefined,
  }
}

/** The visit without what was on its way over its page. */
const whole = <S>(visit: Visit<S>): Visit<S> =>
  visit.onItsWay || visit.back ? { id: visit.id, page: visit.page } : visit

/** The visits once the one with this id has dissolved. */
export const gone = <S>(visits: Visits<S>, id: number): Visits<S> =>
  visits.leaving?.id === id ? { ...visits, leaving: undefined } : visits
