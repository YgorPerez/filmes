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
}

export type Visits<S> = {
  current?: Visit<S>
  leaving?: Visit<S>
  /** The page she left for this one, for Back. While it dissolves it is
   * `leaving` too. */
  kept?: Visit<S>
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
  visits: Visits<S>,
  now: Shown<S>,
  {
    cut,
    nobody,
    leftByBack,
  }: {
    /** Nothing dissolves. */
    cut: boolean
    /** Whoever was in has left: nothing of theirs stays (#3671). */
    nobody: boolean
    /** The screen she last pressed Back on. */
    leftByBack?: S
  },
): Visits<S> {
  const { current } = visits
  const leaving = cut ? undefined : visits.leaving
  // The kept page Back finds has an older number than the one she left.
  const id =
    Math.max(current?.id ?? 0, visits.leaving?.id ?? 0, visits.kept?.id ?? 0) +
    1
  if (now.path === undefined) {
    const kept = nobody ? undefined : current?.page
    const waits = !!kept && !cut
    if (
      current &&
      same(current.onItsWay, now) &&
      kept === current.page &&
      waits === current.waits &&
      !(nobody && (leaving || visits.kept)) &&
      leaving === visits.leaving
    )
      return visits
    return {
      current: { id: current?.id ?? id, page: kept, onItsWay: now, waits },
      leaving: nobody ? undefined : leaving,
      kept: nobody ? undefined : visits.kept,
    }
  }
  if (current?.page?.path === now.path) {
    if (
      !current.onItsWay &&
      same(current.page, now) &&
      leaving === visits.leaving
    )
      return visits
    return {
      current: { id: current.id, page: now },
      leaving,
      kept: visits.kept,
    }
  }
  const left = cut ? undefined : current
  const { kept } = visits
  if (
    kept?.page?.path === now.path &&
    kept.id !== visits.leaving?.id &&
    current?.page &&
    current.page.screen === leftByBack
  )
    return { current: { id: kept.id, page: now }, leaving: left }
  return {
    current: { id, page: now },
    leaving: left,
    kept: current?.page && !nobody ? whole(current) : undefined,
  }
}

/** The visit without what was on its way over its page. */
const whole = <S>(visit: Visit<S>): Visit<S> =>
  visit.onItsWay ? { id: visit.id, page: visit.page } : visit

/** The visits once the one with this id has dissolved. */
export const gone = <S>(visits: Visits<S>, id: number): Visits<S> =>
  visits.leaving?.id === id
    ? { current: visits.current, kept: visits.kept }
    : visits
