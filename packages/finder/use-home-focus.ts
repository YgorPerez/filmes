// Where the TV's focus lands on Início (#3327): as the page opens, and again
// when what she has just watched changes the rows under her (#3422).
import { useEffect, useLayoutEffect, useState } from 'react'
import { DeviceEventEmitter } from 'react-native'
import { openAnnouncement } from './announce'
import { cardMoved, type HomeRow } from './home'
import type { HomePlace } from './home-place'
import type { Film } from './screens'

/** `lastCard`: the one she left, or was on when the rows changed; none before
 * she has been on one. `aim`: another number each time the focus has to land.
 * `takesFocus`: whether it does now, or stays where it is. */
export function useHomeFocus(
  tv: boolean,
  place: HomePlace,
  rows: readonly HomeRow<Film>[],
) {
  const [focus, setFocus] = useState(() => ({
    lastCard: place.last(),
    aim: 0,
    takesFocus: true,
  }))
  // The focus follows its card, or goes to the one in its place.
  const [rowsBefore, setRowsBefore] = useState(rows)
  if (rowsBefore !== rows) {
    setRowsBefore(rows)
    const lastCard = tv ? place.last() : undefined
    if (lastCard)
      setFocus({
        lastCard,
        aim: focus.aim + 1,
        takesFocus:
          cardMoved(rowsBefore, rows, lastCard) &&
          !place.inMenu() &&
          // Desfazer has it, and gives it back as it closes (#4230).
          !openAnnouncement()?.action,
      })
  }
  useEffect(() => {
    if (!tv) return
    const heard = DeviceEventEmitter.addListener('FinderFocus', (key: string) =>
      place.toMenu(key.startsWith('menu/')),
    )
    return () => heard.remove()
  }, [tv, place])
  useEffect(() => {
    if (!tv) return
    return place.onLand(() =>
      setFocus(({ aim }) => ({
        lastCard: place.last(),
        aim: aim + 1,
        takesFocus: true,
      })),
    )
  }, [tv, place])
  // As she leaves, before the remote can land on the Início that comes next.
  useLayoutEffect(() => () => place.left(), [place])
  return focus
}
