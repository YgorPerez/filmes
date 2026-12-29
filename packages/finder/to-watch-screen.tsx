// Para ver [to watch] (#3684) in the app: its page, over the phone's Você and in the TV's menu, and its row in Você.
import { memo, useCallback, useMemo } from 'react'
import { actionFailed } from './app-failure-report'
import { accountOf, client, device, pages } from './app-device'
import {
  nextVisit,
  type Menu,
  type ShelfScreen,
  type ToWatchScreen,
} from './app-screens'
import { removeContinue, toWatchPress, trackedShelves } from './app-viewing'
import { useRead, useVisit } from './social-parts'
import type { ReadToWatch } from './to-watch-list'
import { ToWatchArea } from './to-watch-area'
import { ToWatchRow } from './to-watch-row'
import { type Pages } from './use-app'
import { useFreshToWatch } from './use-fresh-to-watch'

/** Whether the Casa answers for the whole group: on the TV, and on a phone in a
 * group with a child, whose limit her own Conta does not know (#1957). */
const byCasa = ({ viewers }: ShelfScreen) =>
  device.television ||
  (viewers.length > 1 && viewers.some(({ child }) => child))

/** The titles of whoever chooses: by the Casa, with who watches too (`byCasa`);
 * else in all her Casas, by her own Conta when it is on this phone and by the
 * Casa for anyone else's profile. */
function readsOf(
  shelf: ShelfScreen,
  verified: string | undefined,
): ReadToWatch {
  const { chooser, viewers } = shelf
  const { person } = chooser
  if (!byCasa(shelf)) return accountOf(person, verified).toWatch
  const attendees =
    viewers.length > 1 ? viewers.map((viewer) => viewer.person) : undefined
  return (fields, cursor) => client.toWatch(person, fields, cursor, attendees)
}

export const ToWatchPage = memo(function ToWatchPage({
  back,
  goTo,
  household,
  marks,
  playback,
  posterSize,
  screen,
  setScreen,
  toWatch,
  verifiedPerson,
  watch,
  width,
}: Pages['toWatch'] & { screen: ToWatchScreen }) {
  const shell = screen.back
  const { chooser, viewers } = shell
  const read = useMemo(
    () => readsOf(shell, verifiedPerson),
    [shell, verifiedPerson],
  )
  useFreshToWatch(
    pages.listen,
    useCallback(() => void toWatch.renew(), [toWatch]),
  )
  const actions = useMemo(() => {
    const { press, ...sheet } = toWatchPress(
      { household, playback, setScreen, watch },
      screen.back,
      screen,
    )
    const remove = (film: { id: string }) =>
      void removeContinue({ setScreen }, screen.back, film.id).then((done) => {
        if (done) toWatch.removed(film.id)
      })
    const { person } = screen.back.chooser
    const tracking = accountOf(
      person,
      byCasa(screen.back) ? undefined : verifiedPerson,
    ).tracking(person)
    async function saved(show: string) {
      void trackedShelves(screen.back, setScreen)
      try {
        await Promise.all([
          pages.forgetTitle(person, show),
          pages.forgetToWatch(person),
        ])
      } catch (error) {
        // The server already saved it. Still refresh the list, never resend the mark.
        actionFailed('forget_episode_progress', error, [person])
      }
    }
    return { press, tracking, saved, sheet: { ...sheet, remove } }
  }, [household, playback, screen, setScreen, toWatch, verifiedPerson, watch])
  return (
    <ToWatchArea
      list={toWatch}
      owner={JSON.stringify([
        shell.household,
        chooser.person,
        verifiedPerson,
        byCasa(shell) && viewers.map((viewer) => viewer.person),
      ])}
      read={read}
      visit={screen.visit}
      marks={marks}
      television={device.television}
      width={width}
      posterSize={posterSize}
      actions={actions}
      explore={() => goTo(shell, 'explore')}
      back={device.television ? undefined : back}
      from={screen.menu ? 'Você' : 'Início'}
    />
  )
})

/** Its row in the Você of `shelf`. */
export const YouToWatch = memo(function YouToWatch({
  household,
  playback,
  screen,
  setScreen,
  shelf,
  verifiedPerson,
  watch,
}: Pick<
  Pages['you'],
  'household' | 'playback' | 'setScreen' | 'verifiedPerson' | 'watch'
> & { screen: Menu; shelf: ShelfScreen }) {
  const read = useCallback(
    () => readsOf(shelf, verifiedPerson)({}),
    [shelf, verifiedPerson],
  )
  const { value, revisit } = useRead(read)
  useVisit(screen.visit, revisit)
  useFreshToWatch(pages.listen, revisit)
  return (
    <ToWatchRow
      view={value === 'missing' ? 'failed' : value}
      all={() =>
        setScreen({
          kind: 'toWatch',
          back: shelf,
          menu: screen,
          visit: nextVisit(),
        })
      }
      press={
        toWatchPress({ household, playback, setScreen, watch }, shelf, screen)
          .press
      }
    />
  )
})
