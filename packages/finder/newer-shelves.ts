// The TV's Prateleiras renew themselves (#3422): Início shows the ones it has
// and reads newer ones behind them, which wait here until the next time she
// comes to it. The phone takes them in place (`reread`, use-screen.ts).
import { actionFailed } from './app-failure-report.ts'
import type { Screen, ShelfScreen } from './app-screens.ts'
import type {
  finderClient,
  PhonePlayback,
  Profile,
  ShelfData,
} from './client.ts'
import { homeTimeZone, shelfRequest } from './home-sessions.ts'
import { isOnline } from './connection.ts'
import { pageKey, type PageEvent } from './page-cache.ts'
import type { Wait } from './page-read.ts'
import type { Film } from './screens'

/** The client's reads (`finderClient`). */
type Reads = {
  shelf(
    person: string,
    attendees?: readonly string[],
    wait?: Wait,
  ): Promise<ShelfData | null>
  group(attendees: string[], fields: { chooser: string }): Promise<ShelfData>
}
/** A request to the server: it ends with what went wrong, or with nothing. */
type Refresh = Promise<unknown> | undefined
type Home = Pick<ShelfScreen, 'household' | 'viewers' | 'chooser'>
/** What a group has together, from the Sessão the server opened for it. */
type Group = Pick<ShelfData, 'title' | 'films' | 'session'>

const NOTHING: ShelfData = { title: 'Sem títulos nas Prateleiras', films: [] }

const people = (viewers: readonly Profile[]) => viewers.map((v) => v.person)

const ownerOf = ({ household, viewers, chooser }: Home) =>
  JSON.stringify([household, people(viewers), chooser.person, homeTimeZone()])

/** A group's home (#1953): its recommendation is Para você, and the other
 * rows and the progress are the chooser's, within the youngest child's
 * limit (#1957). */
export function together(
  { title, films, session }: Group,
  own: ShelfData,
): ShelfData {
  return {
    ...own,
    title,
    films,
    ...(session && { session }),
    home: { shelves: own.home?.shelves ?? [], group: films },
  }
}

/** Início itself, with no title, search or load over it. */
const atHome = (screen: Screen): screen is ShelfScreen =>
  screen.kind === 'shelf' && !screen.film && !screen.search && !screen.pending

/** `shelf` with the Continuar assistindo of a newer one, and every other row
 * where it was; the same object when nothing changed. */
export const withContinuing = (
  shelf: ShelfData,
  { unfinished = [] }: ShelfData,
): ShelfData =>
  JSON.stringify(unfinished) === JSON.stringify(shelf.unfinished ?? [])
    ? shelf
    : { ...shelf, unfinished }

/** From here on an episode counts as seen, as in the player. */
const EPISODE_END = 0.9

/** `shelf` once the player says where the title stopped, before the server is
 * asked; the same object when it says nothing new. `page`: the film whose page
 * is open, which the shelves do not have the first time she plays it. */
export function withStop(
  shelf: ShelfData,
  { film, episodeId, position, completed }: PhonePlayback,
  page?: Film,
): ShelfData {
  const { unfinished = [] } = shelf
  if (completed)
    return { ...shelf, unfinished: unfinished.filter(({ id }) => id !== film) }
  if (position <= 0) return shelf
  const point = unfinished.find(({ id }) => id === film)
  if (!point)
    return page?.id === film && !episodeId
      ? {
          ...shelf,
          unfinished: [
            { ...page, episode: undefined, position },
            ...unfinished,
          ],
        }
      : shelf
  // Only the server knows the name of another episode, and which one is next.
  if (
    point.episode?.episode !== episodeId ||
    (episodeId && point.lengthMs && position >= point.lengthMs * EPISODE_END)
  )
    return shelf
  return {
    ...shelf,
    unfinished: unfinished.map((each) =>
      each === point ? { ...point, position, dismissed: undefined } : each,
    ),
  }
}

/** The app itself gave the answer up, as the profiles were read again or she
 * left hers (`authorizedPages`): nothing failed. */
const givenUp = (error: unknown) =>
  error instanceof Error && error.message === 'Profile changed'

const timedOut = (error: unknown) =>
  error instanceof Object && 'code' in error && error.code === 'timeout'

/** `kept` answers with the device's copy and asks the server behind; `live`
 * waits for the server. `behind`: what `kept` asks the server under the copy it
 * gave, while it asks. `locked`: whether the PIN of any of these people is
 * due, as it is once Você has read the profiles. */
export function newerShelves({
  kept,
  live,
  behind = () => undefined,
  locked = () => false,
}: {
  kept: Reads
  live: Reads & Pick<ReturnType<typeof finderClient>, 'session'>
  behind?: (action: string, body: Record<string, unknown>) => Refresh
  locked?: (people: readonly string[]) => boolean
}) {
  let held: { owner: string; own?: ShelfData; group?: Group } | undefined
  // An answer of an earlier turn is of before she picked who watches, or of
  // before what she has just watched or taken out.
  let turn = 0
  let asking: number | undefined
  /** The renewal the server still works on, and when it is over. */
  let running: { owner: string; over: Promise<unknown> } | undefined
  /** The refreshes whose failure is told: each only once. */
  const heardOf = new WeakSet<Promise<unknown>>()
  const used = new Set<string>()
  /** The last play, until the server says something newer than `before`: where
   * its title was on the shelves until then. */
  let last: { play: PhonePlayback; before: readonly number[] } | undefined

  const placeOf = (shelf: ShelfData | undefined, { film }: PhonePlayback) =>
    shelf?.unfinished?.find(({ id }) => id === film)?.position

  /** An answer read before the server had the last play, with that play. */
  function caughtUp(own: ShelfData, { chooser }: Home): ShelfData {
    if (last?.play.person !== chooser.person) return own
    const place = placeOf(own, last.play)
    if (place !== undefined && last.before.includes(place))
      return withStop(own, last.play)
    last = undefined
    return own
  }

  const hold = (owner: string, more: { own?: ShelfData; group?: Group }) => {
    held = { ...(held?.owner === owner && held), owner, ...more }
  }

  const ownOf = (reads: Reads, { viewers, chooser }: Home) =>
    reads.shelf(
      chooser.person,
      viewers.length > 1 ? people(viewers) : undefined,
      'behind',
    )

  /** What the server is asked behind the kept copy of `home`. */
  const refreshOf = ({ viewers, chooser }: Home) =>
    behind(
      'prateleiras',
      shelfRequest(
        chooser.person,
        viewers.length > 1 ? people(viewers) : undefined,
      ),
    )
  /** What the server is still asked for `home`, by a renewal or behind the
   * kept copy. */
  const under = (home: Home): Refresh =>
    running?.owner === ownerOf(home) ? running.over : refreshOf(home)

  /** What she sees stays, and the page itself says when there is no
   * connection or the Casa no longer lets her in (`PageEvent`). What else went
   * wrong would only show as rows that stay old. */
  function failed(error: unknown, home: Home, mine: number) {
    if (mine === turn && isOnline() && !givenUp(error))
      actionFailed('renew_shelves', error, people(home.viewers))
  }

  /** Tells why the refresh behind the kept copy failed, once for each. */
  function hears(home: Home, mine: number, told: boolean) {
    const refresh = refreshOf(home)
    if (!refresh || heardOf.has(refresh)) return
    heardOf.add(refresh)
    void refresh.then((error) => {
      if (error !== undefined && !told) failed(error, home, mine)
    })
  }

  /** Reads her rows, or the chooser's in a group, for the next time she comes
   * to Início. `now`: she has just changed them, so the server says how they
   * are. It waits as long as the device does, and never asks twice at once
   * (falha 16). `told`: why it asks again was told already. Nothing when no
   * answer came. */
  async function renew(
    home: Home,
    now = false,
    told = false,
  ): Promise<ShelfData | undefined> {
    const owner = ownerOf(home)
    // The answer on its way is newer than the kept copy.
    if (!now && asking !== undefined) return undefined
    if (now) {
      turn++
      asking = undefined
      if (held) held = { ...held, own: undefined }
    }
    const mine = turn
    if (now) asking = mine
    try {
      if (!now) hears(home, mine, told)
      // Its answer may be of before what she has just changed.
      for (let last = under(home); last; last = under(home)) {
        const wrong = await last
        // Whoever asked tells why. Nobody asks the same again by itself.
        if (wrong !== undefined && !now && !told) return undefined
      }
      // The server would refuse it: what she sees stays, and coming to Início
      // with the PIN given asks again.
      if (mine !== turn || locked(people(home.viewers))) return undefined
      const read = ownOf(now ? live : kept, home)
      const over = read.then(
        () => undefined,
        (error: unknown) => error,
      )
      const last = { owner, over }
      running = last
      void over.then(() => {
        if (running === last) running = undefined
      })
      const answer = (await read) ?? NOTHING
      if (!now) hears(home, mine, told)
      if (mine !== turn) return undefined
      const own = caughtUp(answer, home)
      hold(owner, { own })
      return own
    } catch (error) {
      if (!told) failed(error, home, mine)
      // One nobody answered in all that time is not asked again by itself.
      if (!now || mine !== turn || timedOut(error)) return undefined
      asking = undefined
      await renew(home, false, true)
      return undefined
    } finally {
      if (asking === mine) asking = undefined
    }
  }

  return {
    /** The shelves of who she picked, as the device or the server has them.
     * `asked`: only the server's, which also says whether they open for her
     * (#3671). Hers alone may come after the limit of the page that waits for
     * it, which then opens with it (falha 102). */
    async read(
      viewers: Profile[],
      chooser: Profile,
      asked = false,
    ): Promise<ShelfData> {
      if (viewers.length === 1)
        return (
          (await (asked ? live : kept).shelf(
            viewers[0].person,
            undefined,
            'entering',
          )) ?? NOTHING
        )
      const [group, own] = await Promise.all([
        kept.group(people(viewers), { chooser: chooser.person }),
        // The group still has what it was recommended.
        kept.shelf(chooser.person, people(viewers)).catch(() => null),
      ])
      return own
        ? together(group, own)
        : { ...group, home: { shelves: [], group: group.films } }
    },
    /** She picks who watches: what was held is of before. */
    pick() {
      turn++
      asking = undefined
      held = undefined
      last = undefined
    },
    renew,
    /** A change of title preferences applies to the same Sessão. Asking for
     * the group's recommendation again would open a different one. */
    async renamed(home: ShelfScreen) {
      const own = await renew(home, true)
      if (!own || home.viewers.length === 1) return own
      const { shelf, chooser } = home
      if (!shelf.session) return together(shelf, own)
      const mine = turn
      try {
        const view = await live.session(
          shelf.session,
          undefined,
          chooser.person,
        )
        if (mine !== turn) return undefined
        const names = new Map(view?.cards.map((card) => [card.id, card]))
        const films = shelf.films.map((film) => {
          const name = names.get(film.id)
          if (!name) return film
          const { secondTitle: _old, ...rest } = film
          return {
            ...rest,
            title: name.title,
            ...(name.secondTitle && { secondTitle: name.secondTitle }),
          }
        })
        const group = { ...shelf, films }
        hold(ownerOf(home), { group })
        return together(group, own)
      } catch (error) {
        if (mine !== turn) return undefined
        if (isOnline())
          actionFailed('renew_shelves', error, people(home.viewers))
        return together(shelf, own)
      }
    },
    /** The player says where the title stopped. `shell` has the shelves of
     * before it. */
    stopped(play: PhonePlayback, shell: ShelfScreen | undefined) {
      const again =
        last?.play.film === play.film && last.play.person === play.person
      const place = placeOf(shell?.shelf, play)
      last = {
        play,
        before: [
          ...(again && last ? last.before : []),
          ...(place === undefined ? [] : [place]),
        ],
      }
    },
    /** The player closed: Continuar assistindo at once, and the other rows the
     * next time she comes to Início. `shell` has her shelves on every page:
     * a phone may have started the play from Sessões or Você. */
    async played(
      screen: Screen,
      shell: ShelfScreen | undefined,
      setScreen: (update: (current: Screen) => Screen) => void,
    ) {
      const home = screen.kind === 'shelf' ? screen : shell
      if (!home || home.pending) return
      const own = await renew(home, true)
      if (!own) return
      setScreen((current) =>
        current.kind === 'shelf' && current.viewers === home.viewers
          ? { ...current, shelf: withContinuing(current.shelf, own) }
          : current,
      )
    },
    /** A newer copy came for `home`. Each read of a group's recommendation
     * opens a Sessão, so it is only taken here, as it comes, and never asked
     * for again. */
    heard(event: PageEvent, home: Home) {
      if (event.kind !== 'fresh') return
      const attendees = people(home.viewers)
      const { person } = home.chooser
      if (attendees.length === 1)
        return void (
          event.key === pageKey('prateleiras', shelfRequest(person)) &&
          renew(home)
        )
      if (event.key === pageKey('prateleiras', shelfRequest(person, attendees)))
        return void renew(home)
      if (event.key !== pageKey('sessao', { chooser: person, attendees }))
        return
      const mine = turn
      void kept.group(attendees, { chooser: person }).then(
        (group) => {
          if (mine === turn) hold(ownerOf(home), { group })
        },
        // The one she has stays, as when no newer one came.
        () => undefined,
      )
    },
    /** She went into that Sessão: Início keeps the way back to it. */
    opened: (session: string) => void used.add(session),
    /** `next`, with the newer shelves when she is coming to Início. */
    enter(before: Screen, next: Screen): Screen {
      if (!held || !atHome(next) || held.owner !== ownerOf(next)) return next
      if (atHome(before) && ownerOf(before) === held.owner) return next
      const { shelf } = next
      if (next.viewers.length === 1)
        return held.own ? { ...next, shelf: held.own } : next
      const group =
        shelf.session && used.has(shelf.session) ? undefined : held.group
      return { ...next, shelf: together(group ?? shelf, held.own ?? shelf) }
    },
  }
}
