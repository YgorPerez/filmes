// Para ver [to watch] (#3684) in the app: its page, over the phone's Você and in the TV's menu, and its row in Você.
import { memo, useCallback, useEffect, useMemo } from 'react'
import { accountOf, client, device, pages } from './app-device'
import {
  nextVisit,
  type Menu,
  type ShelfScreen,
  type ToWatchScreen,
} from './app-screens'
import { removeContinue, toWatchPress } from './app-viewing'
import { toWatchKey } from './page-cache'
import { useRead, useVisit } from './social-parts'
import type { ReadToWatch } from './to-watch-list'
import { ToWatchArea } from './to-watch-area'
import { ToWatchRow } from './to-watch-row'
import { type Pages } from './use-app'

/** The titles of whoever chooses: on the TV in its Casa, with who watches too;
 * on the phone in all her Casas, by her own Conta when it is on this phone and
 * by the Casa for anyone else's profile. */
function readsOf(
  { chooser: { person }, viewers }: ShelfScreen,
  verified: string | undefined,
): ReadToWatch {
  if (!device.television) return accountOf(person, verified).toWatch
  const attendees =
    viewers.length > 1 ? viewers.map((viewer) => viewer.person) : undefined
  return (fields, cursor) => client.toWatch(person, fields, cursor, attendees)
}

/** Runs `again` when the server has a newer copy than the kept one she sees. */
function useFresh(again: () => void) {
  useEffect(
    () =>
      pages.listen((event) => {
        if (event.kind === 'fresh' && toWatchKey(event.key)) again()
      }),
    [again],
  )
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
  useFresh(useCallback(() => void toWatch.renew(), [toWatch]))
  const actions = useMemo(
    () => ({
      ...toWatchPress(
        { household, playback, setScreen, watch },
        screen.back,
        screen,
      ),
      remove: (film: { id: string }) =>
        void removeContinue({ setScreen }, screen.back, film.id).then(
          (done) => {
            if (done) toWatch.removed(film.id)
          },
        ),
    }),
    [household, playback, screen, setScreen, toWatch, watch],
  )
  return (
    <ToWatchArea
      list={toWatch}
      owner={JSON.stringify([
        shell.household,
        chooser.person,
        verifiedPerson,
        device.television && viewers.map((viewer) => viewer.person),
      ])}
      read={read}
      visit={screen.visit}
      marks={marks}
      television={device.television}
      width={width}
      posterSize={posterSize}
      actions={actions}
      explore={() => goTo(shell, 'explore')}
      back={screen.menu && back}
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
  const { person } = shelf.chooser
  const read = useCallback(
    () => accountOf(person, verifiedPerson).toWatch({}),
    [person, verifiedPerson],
  )
  const { value, revisit } = useRead(read)
  useVisit(screen.visit, revisit)
  useFresh(revisit)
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
