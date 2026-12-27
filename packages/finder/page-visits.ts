// Which pages the TV's shell draws (#3958): the one she is on, with what is on
// its way over it, and the one she left while it dissolves over the new one.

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
  /** A new one each time she comes to a page: one she is back on is never the
   * one still dissolving. */
  id: number
  page?: Shown<S>
  onItsWay?: Shown<S>
  waits?: boolean
}

export type Visits<S> = { current?: Visit<S>; leaving?: Visit<S> }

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
  }: {
    /** Nothing dissolves. */
    cut: boolean
    /** Whoever was in has left: nothing of theirs stays (#3671). */
    nobody: boolean
  },
): Visits<S> {
  const { current } = visits
  const leaving = cut ? undefined : visits.leaving
  const id = (current?.id ?? 0) + 1
  if (now.path === undefined) {
    const kept = nobody ? undefined : current?.page
    const waits = !!kept && !cut
    if (
      current &&
      same(current.onItsWay, now) &&
      kept === current.page &&
      waits === current.waits &&
      !(nobody && leaving) &&
      leaving === visits.leaving
    )
      return visits
    return {
      current: { id: current?.id ?? id, page: kept, onItsWay: now, waits },
      leaving: nobody ? undefined : leaving,
    }
  }
  if (current?.page?.path === now.path) {
    if (
      !current.onItsWay &&
      same(current.page, now) &&
      leaving === visits.leaving
    )
      return visits
    return { current: { id: current.id, page: now }, leaving }
  }
  return { current: { id, page: now }, leaving: cut ? undefined : current }
}

/** The visits once the one with this id has dissolved. */
export const gone = <S>(visits: Visits<S>, id: number): Visits<S> =>
  visits.leaving?.id === id ? { current: visits.current } : visits
